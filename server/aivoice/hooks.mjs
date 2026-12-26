// Requests from telephony providers, lead sources and the job scheduler. None of them carry a CRM
// session, so each one is authenticated here before anything is read or changed.
import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { graph, phone as normal } from "../meta.mjs";
import { callBlock } from "./gates.mjs";
import { missedCall, sourceTrigger } from "./auto.mjs";
import { jobKey, jobStatement, runJobs } from "../jobs.mjs";
import { attributionOf, noteEnquiry, receiveLead } from "../leads/intake.mjs";
import { LANGUAGES, MAIN_WORKSPACE, activeStatuses } from "../../app/voice-config.mjs";
import { adapters, fingerprint } from "./telephony.mjs";
import { complete, connection, context, importRecording, leadPhone, providerSpent, spending, tick, windowFor, workspaceBlocks } from "./calls.mjs";
import { DEFAULT_ZONE, isOpen, startOfLocalDay } from "./time.mjs";
import { digest, token, uid } from "./store.mjs";

const same = (a, b) => {
  const x = Buffer.from(digest(a || "")), y = Buffer.from(digest(b || ""));
  return !!a && timingSafeEqual(x, y);
};
const reply = (code, body = {}, type) => ({ code, body, type });
const UNAVAILABLE = "Thank you for calling. We cannot take your call right now. Our team will get back to you.";

export async function handleHook(env, { method, path, url, headers, raw, source }) {
  const [, , , area, first, second, third] = path.split("/");
  const ctx = context(env);
  if (area === "run") {
    if (!env.JOB_SECRET || env.JOB_SECRET.length < 32 || !same(headers.authorization, "Bearer " + env.JOB_SECRET)) return reply(403, { error: "Not allowed." });
    return reply(200, { processed: await tick(env) });
  }
  if (env.RATE_LIMIT && !(await env.RATE_LIMIT("hook:" + area + ":" + (first || "") + ":" + source, 600, 60000))) return reply(429, { error: "Too many requests." });
  if (area === "lead" && method === "POST") return leadHook(ctx, first, headers, raw);
  if (area === "lead" && method === "GET") return metaHello(ctx, first, new URL(url).searchParams);
  if (area === "voice" && first && second) return voiceHook(ctx, { id: first, key: second, action: third || "", method, url, headers, raw });
  return reply(404, { error: "Not found." });
}
const parameters = (method, headers, raw, url) => {
  const type = headers["content-type"] || "";
  if (method === "GET") return new URL(url).searchParams;
  if (type.startsWith("application/json")) {
    const o = JSON.parse(raw.toString("utf8") || "{}");
    return new URLSearchParams(Object.entries(o).filter(([, v]) => v !== null && typeof v !== "object").map(([k, v]) => [k, String(v)]));
  }
  if (type.startsWith("multipart/form-data")) {
    // Exotel's default callback encoding: simple text parts only.
    const p = new URLSearchParams();
    for (const m of raw.toString("utf8").matchAll(/name="([^"]{1,80})"\r?\n(?:[^\r\n]+\r?\n)*\r?\n([\s\S]*?)\r?\n--/g)) p.append(m[1], m[2]);
    return p;
  }
  return new URLSearchParams(raw.toString("utf8"));
};
export async function hookProvider(ctx, id, key) {
  const p = await ctx.s.one("SELECT * FROM voice_providers WHERE id=? AND hook_hash=?", id, digest(key));
  return p && p.secret && adapters[p.type] ? { row: p, adapter: adapters[p.type], config: p.config, secret: await ctx.secrets(p) } : null;
}

async function voiceHook(ctx, { id, key, action, method, url, headers, raw }) {
  const { env } = ctx;
  const p = await hookProvider(ctx, id, key);
  if (!p) return reply(404, { error: "Not found." });
  let params;
  try {
    params = parameters(method, headers, raw, url);
  } catch {
    return reply(400, { error: "Unreadable request." });
  }
  const signed = method === "GET" ? new URLSearchParams() : params;
  if (!p.adapter.verify({ ...p, method, url, params: signed, headers })) return reply(403, { error: "Signature check failed." });
  const query = new URL(url).searchParams;
  const event = p.adapter.parse(Object.fromEntries(params));
  const xml = (options) => reply(200, p.adapter.answer(options), p.adapter.answerType || "text/xml; charset=utf-8");
  const call = await findCall(ctx, p, query.get("call") || event.reference, event);
  if (action === "transfer") {
    // A dial plan asks after every conversation, so it is told a number only when this call is really being passed on.
    const to = call && (!p.adapter.asksAfter || call.handoff_status === "transferred") && (await transferTarget(ctx, call));
    const trunk = to && (await ctx.provider(call.provider_id, call.workspace_id))?.config.trunk;
    return p.adapter.answer && p.adapter.transfer ? xml(to ? { dial: to.phone, from: to.from, config: p.config, trunk } : { message: UNAVAILABLE }) : reply(404, {});
  }
  if (action === "answer") {
    if (!p.adapter.answer) return reply(404, { error: "Not used by this provider." });
    if (call && call.direction === "outbound") {
      const media = query.get("media") || "";
      if (!call.media_hash || digest(media) !== call.media_hash) return xml({ message: UNAVAILABLE });
      return xml({ mediaUrl: mediaUrl(env, call.id, media) });
    }
    const r = await inbound(ctx, p, event);
    return xml(r.media ? { mediaUrl: mediaUrl(env, r.call.id, r.media) } : { message: r.message });
  }
  if (!call) return reply(200, { ok: true });
  return applyEvent(ctx, p, call, event, raw);
}
export const mediaUrl = (env, call, media) => env.PUBLIC_ORIGIN.replace(/^http/, "ws") + "/api/media/voice/" + call + "/" + media;

async function findCall(ctx, p, reference, event) {
  const { s } = ctx;
  const call =
    (reference && (await s.one("SELECT * FROM voice_calls WHERE id=? AND workspace_id=?", String(reference).slice(0, 100), p.row.workspace_id))) ||
    (event.id && (await s.one("SELECT * FROM voice_calls WHERE provider_call_id=? AND workspace_id=? AND mode='live'", String(event.id).slice(0, 200), p.row.workspace_id)));
  if (!call || call.mode !== "live") return null;
  // One provider's address cannot report on another provider's calls.
  const control = await connection(ctx, call).catch(() => null);
  if (control?.row.id !== p.row.id) return null;
  if (call.provider_call_id && event.id && event.id !== call.provider_call_id && event.alternate !== call.provider_call_id) return null;
  return call;
}
async function applyEvent(ctx, p, call, event, raw) {
  const { s } = ctx, now = Date.now();
  const fresh = await ctx.event(call, "status", event.key || fingerprint(raw), { status: event.status || "" }, now);
  if (!fresh) return reply(200, { ok: true });
  if (event.id) await s.run("UPDATE voice_calls SET provider_call_id=? WHERE id=? AND (provider_call_id IS NULL OR provider_call_id=?)", event.id, call.id, event.alternate || "");
  let state = event;
  if (p.adapter.confirm && event.final) {
    // The callback itself is not signed, so the provider's API decides.
    state = await p.adapter.lookup({ ...p, id: event.id || call.provider_call_id }).catch(() => null);
    if (!state?.final) {
      await s.run("UPDATE voice_calls SET updated_at=0 WHERE id=?", call.id); // Picked up by the next reconciliation.
      return reply(200, { ok: true });
    }
  }
  if (state.final) await complete(ctx, call.id, state, now);
  else if (state.status === "in_progress") await s.run("UPDATE voice_calls SET status='in_progress',answered_at=coalesce(answered_at,?),updated_at=? WHERE id=? AND status IN ('placing','ringing','unknown')", now, now, call.id);
  else if (state.status === "ringing") await s.run("UPDATE voice_calls SET status='ringing',updated_at=? WHERE id=? AND status IN ('placing','unknown')", now, call.id);
  if (state.recordingUrl) await importRecording(ctx, call, state.recordingUrl, now).catch((e) => ctx.event(call, "recording_failed", "recording_failed", { message: e.safe ? e.message : "Download failed" }));
  return reply(200, { ok: true });
}
export async function transferTarget(ctx, call) {
  const agent = await ctx.agent(call.agent_id, call.workspace_id, call.agent_version);
  const phone = normal(agent?.config.transfer?.phone);
  if (!/^\d{8,15}$/.test(phone)) return null;
  const number = await ctx.s.one("SELECT number FROM voice_phone_numbers WHERE provider_id=? AND workspace_id=? AND authorised ORDER BY outbound DESC,created_at LIMIT 1", call.provider_id, call.workspace_id);
  return number ? { phone, from: number.number } : null;
}

/** Decides who answers a caller: the number's agent, the last campaign that called them, then the default. */
export async function route(ctx, w, { number, phone, at }) {
  const { s } = ctx;
  const last = phone && (await s.one("SELECT c.campaign_id,c.agent_id,p.name FROM voice_calls c JOIN voice_campaigns p ON p.id=c.campaign_id WHERE c.workspace_id=? AND c.phone=? AND c.direction='outbound' ORDER BY c.started_at DESC LIMIT 1", w.id, phone));
  const options = [[number?.inbound_agent_id, "Agent set on this number"], [last?.agent_id, last && "Last campaign: " + last.name], [w.settings.inbound.defaultAgent, "Workspace default"]];
  for (const [id, why] of options) {
    if (!id) continue;
    const agent = await ctx.agent(id, w.id);
    if (agent?.status !== "published" || !agent.active) continue;
    return isOpen(at, windowFor(w, agent, null, false), agent.config.timezone || DEFAULT_ZONE) ? { agent, why } : { agent, why, closed: true };
  }
  return { why: "No published agent is set to answer." };
}
/** Answers a caller. When nobody can, a known customer may be called back if the owner allows it. */
export async function inbound(ctx, p, event) {
  const r = await takeCall(ctx, p, event);
  if (r.missed) {
    const lead = await ctx.crm.byPhone(p.row.workspace_id, normal(event.from));
    if (lead && (await ctx.studio(p.row.workspace_id)).modules.aivoice.enabled) await missedCall(ctx.env, lead.id, "ring:" + event.id, "caller").catch((e) => console.error("Missed call was not queued", e.message));
  }
  return r;
}
async function takeCall(ctx, p, event) {
  const { s, crm } = ctx, now = Date.now();
  const no = { message: UNAVAILABLE };
  const from = normal(event.from), to = normal(event.to), w = await ctx.workspace(p.row.workspace_id);
  if (!event.id || !/^\d{8,15}$/.test(from) || workspaceBlocks(ctx, w).length || !w.settings.callTypes.inbound || !p.row.enabled || !p.row.approved_at || !(await ctx.typeAllowed(p.row.type, w))) return no;
  const numbers = await s.all("SELECT n.* FROM voice_phone_numbers n JOIN voice_providers v ON v.id=n.provider_id WHERE n.workspace_id=? AND n.inbound AND n.authorised AND (v.id=? OR (v.type='sip' AND v.enabled AND v.config->>'via'=?))", w.id, p.row.id, p.row.id);
  const number = numbers.find((n) => normal(n.number) === to);
  if (!number) return no;
  no.missed = true;
  const payer = await ctx.provider(number.provider_id, w.id);
  if (!payer.enabled || !payer.approved_at || !(await ctx.typeAllowed(payer.type, w))) return no;
  const r = await route(ctx, w, { number, phone: from, at: now });
  if (!r.agent || r.closed) return no;
  const language = r.agent.config.defaultLanguage;
  if (!w.settings.languages[language]?.tested || (await callBlock(s, w, { language, phone: from, single: true }))) return no;
  const media = token();
  return s.tx(async () => {
    await s.lock(w.id);
    const again = await s.one("SELECT * FROM voice_calls WHERE provider_id=? AND provider_call_id=?", number.provider_id, event.id);
    if (again) {
      if (!activeStatuses.includes(again.status)) return no;
      await s.run("UPDATE voice_calls SET media_hash=? WHERE id=?", digest(media), again.id);
      return { call: again, media };
    }
    const count = async (sql, ...a) => (await s.one("SELECT count(*) AS c_n FROM voice_calls WHERE mode='live' AND " + sql, ...a)).c_n;
    const busy = "status IN ('placing','ringing','in_progress','unknown')", limits = w.settings.limits;
    // The number's own connection pays, which for a trunk is not the PBX that reports the call.
    const estimate = r.agent.config.limits.minutes * payer.cost_per_minute_minor;
    if ((await count("provider_id=? AND " + busy, payer.id)) >= payer.max_concurrent || (await count("workspace_id=? AND started_at>=?", w.id, startOfLocalDay(now))) >= limits.dailyCalls) return no;
    if (adapters[payer.type].paid && (!estimate || (await providerSpent(s, payer.id, now)) + estimate > payer.spend_limit_minor)) return no;
    if ((await count("workspace_id=? AND " + busy, w.id)) >= w.settings.limits.concurrentCalls || (estimate && (await spending(s, w.id, now)).month + estimate > w.settings.limits.monthlySpendMinor)) return no;
    let lead = await crm.byPhone(w.id, from);
    if (!lead) {
      const studio = await ctx.studio(w.id);
      lead = { id: uid("l"), kind: "lead", name: "Caller " + from.slice(-4), phone: "+" + from, normalized: from, company: "", email: "", city: "", service: "General enquiry", channel: "Other", stage: studio.pipelines[0].stages[0].name, value: 0, owner: w.settings.crm.assignTo || "me", permission: "Unknown", archived: false, tags: "Inbound call", created: now, ...(w.id === MAIN_WORKSPACE ? {} : { workspace: w.id }) };
      await crm.insert(lead, now);
      await noteEnquiry(s, { business: w.id, lead: lead.id, source: "call", sourceId: number.id, externalId: event.id, status: "created", now });
    }
    const call = { id: uid("vc"), workspace_id: w.id, lead_id: lead.id, agent_id: r.agent.id, agent_version: r.agent.version, mode: "live", direction: "inbound", provider_id: number.provider_id, provider_type: payer.type, provider_call_id: event.id, phone: from, status: "in_progress", language, media_hash: digest(media), started_at: now, answered_at: now, reserved_minor: estimate, created_by: "caller", updated_at: now };
    await s.insert("voice_calls", call);
    return { call, media };
  });
}

/* ------------------------------------------------------------ Lead sources */
const incoming = z.object({
  id: z.string().trim().min(1).max(120),
  name: z.string().trim().min(1).max(150),
  phone: z.string().trim().max(30),
  email: z.union([z.literal(""), z.string().trim().email().max(200)]).default(""),
  city: z.string().trim().max(120).default(""),
  company: z.string().trim().max(150).default(""),
  service: z.string().trim().max(120).default(""),
  language: z.enum(LANGUAGES).optional(),
  callConsent: z.object({ text: z.string().trim().min(5).max(500), at: z.number().int().positive() }).optional(),
});
export const leadSignature = (secret, at, raw) => createHmac("sha256", secret).update(at + ".").update(raw).digest("hex");
const leadSource = (ctx, key) => ctx.s.one("SELECT * FROM voice_lead_sources WHERE hook_hash=? AND enabled", digest(key || ""));
/** Meta checks a new address once, with the word the owner copied into the Meta app. */
async function metaHello(ctx, key, q) {
  const src = await leadSource(ctx, key);
  if (src?.kind !== "meta" || q.get("hub.mode") !== "subscribe" || !same(q.get("hub.verify_token"), (await ctx.secrets(src)).secret)) return reply(403, { error: "Not allowed." });
  return reply(200, String(q.get("hub.challenge") || "").replace(/[^\w-]/g, "").slice(0, 200), "text/plain; charset=utf-8");
}
/** One Meta lead form entry in the shape every source uses. Null without a usable phone number. */
export function metaLead(entry, config) {
  const get = (...names) => String((entry.field_data || []).find((f) => names.includes(String(f.name).toLowerCase()))?.values?.[0] ?? "").trim();
  const ticked = (entry.custom_disclaimer_responses || []).some((r) => r.checkbox_key === config.consentKey && ["1", "true"].includes(String(r.is_checked)));
  const at = Date.parse(entry.created_time) || Date.now();
  const d = incoming.safeParse({
    id: String(entry.id), phone: get("phone_number", "phone", "work_phone_number", "whatsapp_number"), email: get("email", "work_email"), city: get("city"), company: get("company_name"),
    name: get("full_name") || [get("first_name"), get("last_name")].filter(Boolean).join(" ") || "Meta lead",
    // Only the box the owner named counts as consent to be called. Sending the form does not.
    ...(config.consentKey && ticked ? { callConsent: { text: "Ticked on the Meta form: " + config.consentText, at } } : {}),
  });
  return d.success && /^\d{8,15}$/.test(normal(d.data.phone)) ? d.data : null;
}
async function metaHook(ctx, src, headers, raw) {
  const { s, env } = ctx, secret = await ctx.secrets(src);
  const sum = "sha256=" + createHmac("sha256", secret.appSecret).update(raw).digest("hex");
  if (!same(headers["x-hub-signature-256"], sum)) return reply(403, { error: "Signature check failed." });
  const w = await ctx.workspace(src.workspace_id);
  if (w.status !== "active") return reply(403, { error: "Workspace suspended." });
  // Meta repeats an unanswered notice for hours, so nothing is lost while outside services are off.
  if (!env.EXTERNAL) return reply(503, { error: "External services are switched off." });
  const found = new Map();
  try {
    for (const c of (JSON.parse(raw.toString("utf8")).entry || []).flatMap((e) => e.changes || [])) {
      const v = c.value || {}, id = String(v.leadgen_id);
      if (c.field === "leadgen" && /^\d{5,32}$/.test(id) && found.size < 100) found.set(id, attributionOf({ adId: v.ad_id, adsetId: v.adgroup_id, formId: v.form_id, page: v.page_id }));
    }
  } catch {
    return reply(400, { error: "Unreadable request." });
  }
  // Written down first. What Meta cannot hand over now is fetched again later, by us or by Meta's next notice.
  const keys = [];
  for (const [id, attribution] of found) {
    const key = jobKey("meta_lead", src.id, id), now = Date.now();
    keys.push(key);
    await jobStatement((q, ...v) => env.DB.prepare(q).bind(...v), { business: w.id, kind: "meta_lead", key, payload: { source: src.id, id, attribution }, max: 12, now }).run();
    await s.run("UPDATE jobs SET run_at=? WHERE dedupe_key=? AND state='queued'", now, key);
  }
  const done = await runJobs(env, { keys, limit: 100 });
  return done.some((r) => !r.ok) ? reply(503, { error: "Try again later." }) : reply(200, { ok: true });
}
async function leadHook(ctx, key, headers, raw) {
  const now = Date.now(), src = await leadSource(ctx, key);
  if (!src) return reply(404, { error: "Not found." });
  if (src.kind === "meta") return metaHook(ctx, src, headers, raw);
  const w = await ctx.workspace(src.workspace_id);
  const { secret } = await ctx.secrets(src);
  const at = Number(headers["x-priority-timestamp"]);
  if (!Number.isFinite(at) || Math.abs(now - at) > 300000 || !same(String(headers["x-priority-signature"] || ""), leadSignature(secret, at, raw))) return reply(403, { error: "Signature check failed." });
  if (w.status !== "active") return reply(403, { error: "Workspace suspended." });
  let d;
  try {
    d = incoming.parse(JSON.parse(raw.toString("utf8")));
  } catch {
    return reply(400, { error: "Send id, name and phone." });
  }
  const phone = normal(d.phone);
  if (!/^\d{8,15}$/.test(phone)) return reply(400, { error: "Send a valid phone number." });
  if (d.callConsent?.at > now + 300000) return reply(400, { error: "The consent time is in the future." });
  return acceptLead(ctx, src, w, d);
}
/** Stores one lead from an authenticated source, once, then lets campaigns and automatic calling see it. */
async function acceptLead(ctx, src, w, d) {
  const { s, env } = ctx, now = Date.now(), phone = normal(d.phone);
  const r = await receiveLead(ctx, {
    business: w.id, source: src.kind === "meta" ? "meta" : src.kind === "website" ? "website" : "other", sourceId: src.id, sourceName: src.name, externalId: d.id, attribution: d.attribution,
    person: { ...d, service: d.service || src.service }, channel: src.kind === "meta" ? "Facebook" : "Other", owner: src.owner, event: sourceTrigger(src.kind), by: "source:" + src.id, now,
    // Receipts from before the intake history existed still stop a repeated delivery.
    seen: async () => !!(await s.run("INSERT INTO voice_lead_receipts(source_id,external_id,at) VALUES(?,?,?) ON CONFLICT DO NOTHING", src.id, d.id, now)),
    afterLead: async (lead) => {
      // Dated when it was given, so a late form cannot undo a later withdrawal.
      if (d.callConsent && lead.permission !== "Opted out" && !(await s.one("SELECT 1 AS x FROM voice_suppression_list WHERE workspace_id=? AND phone=?", w.id, phone)))
        await s.insert("voice_consents", { id: uid("vn"), workspace_id: w.id, lead_id: lead.id, phone: leadPhone(lead), kind: "call", status: "granted", source: src.name, evidence: d.callConsent.text + " (" + new Date(d.callConsent.at).toISOString() + ", ref " + d.id + ")", recorded_by: "source:" + src.id, recorded_at: Math.min(now, d.callConsent.at) });
      await s.run("UPDATE voice_lead_receipts SET lead_id=? WHERE source_id=? AND external_id=?", lead.id, src.id, d.id);
      await s.run("UPDATE voice_lead_sources SET received=received+1,last_at=? WHERE id=?", now, src.id);
    },
  });
  if (r.duplicate) return reply(200, { ok: true, duplicate: true });
  await runJobs(env, { keys: r.jobs });
  return reply(200, { ok: true, created: r.created });
}
/** Reads one lead form entry from Meta and stores it. Throws when Meta cannot be reached, so that the job is repeated. */
export async function fetchMetaLead(ctx, sourceId, id, attribution = {}) {
  const { s } = ctx, src = await s.one("SELECT * FROM voice_lead_sources WHERE id=? AND enabled", sourceId);
  if (!src || (await s.one("SELECT 1 AS x FROM voice_lead_receipts WHERE source_id=? AND external_id=?", src.id, id))) return;
  if (!ctx.env.EXTERNAL) throw Error("External services are switched off.");
  const w = await ctx.workspace(src.workspace_id), secret = await ctx.secrets(src);
  const entry = await graph(secret.pageToken, id, { fields: "id,created_time,form_id,field_data,custom_disclaimer_responses" });
  const d = String(entry.id) === id && metaLead(entry, src.config);
  if (d) await acceptLead(ctx, src, w, { ...d, attribution: { platform: "Meta", formId: entry.form_id, ...attribution } });
  else if (await s.run("INSERT INTO voice_lead_receipts(source_id,external_id,at) VALUES(?,?,?) ON CONFLICT DO NOTHING", src.id, id, Date.now())) {
    await noteEnquiry(s, { business: w.id, source: "meta", sourceId: src.id, externalId: id, status: "failed", detail: "The form has no usable phone number. Open it in Meta’s Leads Centre.", attribution });
    await ctx.notify(src.owner, "A Meta lead has no usable phone number", "Open it in Meta’s Leads Centre. Lead " + id + " from " + src.name + ".", "", "", Date.now(), w.id);
  }
}
