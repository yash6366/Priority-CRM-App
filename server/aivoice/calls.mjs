// Call lifecycle: eligibility, durable queue, provider selection, completion and CRM updates.
import { check, phone as normal } from "../meta.mjs";
import { businessConfig } from "../businesses.mjs";
import { jobKey, jobStatement, runJobs, tidyJobs } from "../jobs.mjs";
import { openHandover } from "../leads/handover.mjs";
import { refreshLeads } from "../leads/lifecycle.mjs";
import { MAIN_WORKSPACE, OUTCOMES, activeStatuses, defaultWorkspaceSettings, workspaceOf } from "../../app/voice-config.mjs";
import { vault } from "../vault.mjs";
import { audioInfo } from "../agent.mjs";
import { runAutomations } from "../automations.mjs";
import { adapters, downloadRecording } from "./telephony.mjs";
import { aiAdapters } from "./ai.mjs";
import { FIELDS, agreedTurn, examine, provable } from "./evidence.mjs";
import * as engine from "./engine.mjs";
import { DEFAULT_ZONE, LEGAL_HOURS, intersect, nextAllowed, nextOpen, period, startOfLocalDay } from "./time.mjs";
import { digest, records, store, token, uid } from "./store.mjs";
import { aiBlock } from "./usage.mjs";
import { tidySessions } from "./sessions.mjs";
import { autoHold, finishTask, scanDue } from "./auto.mjs";
import { callBlock } from "./gates.mjs";
import { alive } from "./worker.mjs";

const ACTIVE = activeStatuses.map((s) => `'${s}'`).join(",");
const LEASE = 120000;
const MAX_REQUEUES = 3;

const merge = (base, extra) => {
  const out = { ...base };
  for (const [k, v] of Object.entries(extra || {})) out[k] = v && typeof v === "object" && !Array.isArray(v) && base[k] && typeof base[k] === "object" ? merge(base[k], v) : v;
  return out;
};
export function context(env) {
  const s = store(env), crm = records(env, s);
  const ctx = {
    env, s, crm,
    /** The CRM settings that apply in one business. */
    config: (business) => businessConfig(crm.find, business),
    studio: async (business) => (await businessConfig(crm.find, business)).config,
    async workspace(id) {
      const w = await s.one("SELECT * FROM voice_workspaces WHERE id=?", id);
      return w ? { ...w, settings: merge(defaultWorkspaceSettings(), w.settings) } : null;
    },
    async provider(id, workspace) {
      return id ? s.one("SELECT * FROM voice_providers WHERE id=? AND workspace_id=?", id, workspace) : null;
    },
    secrets: async (p) => (p.secret ? vault(env, "voice:" + p.id, p.secret, true) : {}),
    seal: (id, value) => vault(env, "voice:" + id, value),
    async typeAllowed(type, workspace) {
      const row = await s.one("SELECT enabled FROM voice_provider_policies WHERE type=?", type);
      if (row && !row.enabled) return false;
      return !Array.isArray(workspace.settings.allowedTypes) || workspace.settings.allowedTypes.includes(type);
    },
    async agent(id, workspace, version) {
      const a = await s.one("SELECT * FROM voice_agents WHERE id=? AND workspace_id=?", id, workspace);
      if (!a) return null;
      const v = await s.one("SELECT * FROM voice_agent_versions WHERE agent_id=? AND version=?", id, version || a.published_version || a.latest_version);
      return { ...a, version: v.version, config: { timezone: DEFAULT_ZONE, ...v.config } };
    },
    passages: async (agentId) =>
      (await s.all("SELECT c.document_id,c.body,d.title FROM voice_agent_knowledge k JOIN voice_knowledge_documents d ON d.id=k.document_id AND d.workspace_id=k.workspace_id JOIN voice_knowledge_chunks c ON c.document_id=d.id WHERE k.agent_id=? ORDER BY c.document_id,c.position LIMIT 3000", agentId)).map((r) => ({ id: r.document_id, title: r.title, body: r.body })),
    consent: (workspace, leadId, phone, kind, now) => currentConsent(s, workspace, leadId, phone, kind, now),
    event: (call, type, key, detail = {}, at = Date.now()) =>
      s.run("INSERT INTO voice_call_events(id,workspace_id,call_id,type,event_key,detail,at) VALUES(?,?,?,?,?,?,?) ON CONFLICT (call_id,event_key) DO NOTHING", uid("ve"), call.workspace_id, call.id, type, String(key).slice(0, 200), JSON.stringify(detail), at),
    /** The business of a message follows its recipient or the customer it is about, unless it is given. */
    notify: (recipient, title, body, linkKind, linkId, now, business = "") =>
      crm.insert({ id: uid("notif"), kind: "notification", recipient: recipient || "me", title, body: body.slice(0, 400), linkKind, linkId, read: false, created: now, ...(business && business !== MAIN_WORKSPACE ? { workspace: business } : {}) }, now),
    model: async (agent, workspace) => {
      const setting = await s.one("SELECT llm_provider_id FROM voice_agent_settings WHERE agent_id=?", agent.id);
      const p = await aiProvider(ctx, "llm", setting?.llm_provider_id || workspace.settings.providers.llm, workspace);
      return p && ((messages) => p.adapter.chat(p, messages));
    },
  };
  return ctx;
}
/** The newest record decides, and consent given for one number does not carry over to another. */
async function currentConsent(s, workspace, leadId, phone, kind, now) {
  const c = await s.one("SELECT * FROM voice_consents WHERE workspace_id=? AND lead_id=? AND kind=? ORDER BY recorded_at DESC, id DESC LIMIT 1", workspace, leadId, kind);
  return c && c.status === "granted" && c.phone === phone && (!c.expires_at || c.expires_at > now) ? c : null;
}
/** A usable speech or language connection, or null. External ones need the installation switch and approval. */
export async function aiProvider(ctx, kind, id, workspace) {
  const p = await ctx.provider(id, workspace.id);
  const adapter = p && p.kind === kind && aiAdapters[kind]?.[p.type];
  if (!adapter || !p.enabled || !(await ctx.typeAllowed(kind + ":" + p.type, workspace))) return null;
  if (adapter.paid && (!ctx.env.EXTERNAL || !p.approved_at)) return null;
  if (adapter.ready?.(ctx.env)) return null;
  return { env: ctx.env, row: p, adapter, config: p.config, secret: await ctx.secrets(p) };
}
export const KINDS = ["stt", "llm", "tts"];
/** Finds approved connections for an agent. `choice` holds connection ids picked for this conversation. */
export async function aiFor(ctx, w, agent, choice = {}) {
  const setting = (await ctx.s.one("SELECT * FROM voice_agent_settings WHERE agent_id=?", agent.id)) || {}, out = {}, missing = [];
  const find = async (kind) => {
    const id = choice[kind] || setting[kind + "_provider_id"] || w.settings.providers[kind];
    const p = await aiProvider(ctx, kind, id, w);
    if (p?.adapter.live) return p;
    // A second connection is used only when the owner named one for this purpose.
    const spare = choice[kind] ? null : await aiProvider(ctx, kind, w.settings.aiFallbacks?.[kind], w);
    return spare?.adapter.live ? { ...spare, fallback: true } : null;
  };
  for (const kind of KINDS) {
    const p = await find(kind);
    if (p) out[kind] = p;
    else missing.push(kind);
  }
  return { ready: out, missing };
}
/** How a live call will be spoken: with the voice engine when it is set up for this agent, otherwise with the built-in one. */
export async function speechFor(ctx, w, agent) {
  if (ctx.env.VOICE_ENGINE) {
    const { ready, missing } = await aiFor(ctx, w, agent);
    if (!missing.length) return { engine: true, ready };
  }
  const setting = (await ctx.s.one("SELECT * FROM voice_agent_settings WHERE agent_id=?", agent.id)) || {}, ready = {};
  for (const kind of ["stt", "tts"]) {
    const p = await aiProvider(ctx, kind, setting[kind + "_provider_id"] || w.settings.providers[kind], w);
    if (!p || !(p.adapter.transcribe || p.adapter.speak)) return { reason: (kind === "stt" ? "Speech recognition" : "Speech output") + " is not configured." };
    ready[kind] = p;
  }
  return { ready };
}
export const leadPhone = (lead) => (lead.demo ? "demo:" + lead.id : normal(lead.phone));

/** Reasons a person must not be called, whatever the mode. */
export async function personBlock(ctx, workspace, lead, now) {
  if (!lead || lead.kind !== "lead" || workspaceOf(lead) !== workspace.id) return { reason: "Lead not found in this workspace." };
  if (lead.archived) return { reason: "Lead is archived." };
  if (lead.permission === "Opted out") return { reason: "Customer opted out." };
  const phone = leadPhone(lead);
  if (!lead.demo && !/^\d{8,15}$/.test(phone)) return { reason: "Lead has no valid phone number." };
  if (await ctx.s.one("SELECT id FROM voice_suppression_list WHERE workspace_id=? AND phone=?", workspace.id, phone)) return { reason: "Number is on the do-not-call list." };
  const consent = await ctx.consent(workspace.id, lead.id, phone, "call", now);
  if (!consent) return { reason: "No recorded consent to call." };
  return { consent, phone };
}
export function windowFor(workspace, agent, campaign, live) {
  const list = [workspace.settings.hours, agent.config.hours];
  if (campaign?.config.hours) list.push(campaign.config.hours);
  if (live) list.push(LEGAL_HOURS);
  return intersect(...list);
}
/** Setup problems that stop every live call in a workspace. Shown in the Studio as a checklist. */
export function workspaceBlocks(ctx, w) {
  const l = w.settings.live, out = [];
  if (!ctx.env.EXTERNAL) out.push("External services are switched off for this installation.");
  if (!ctx.env.MEDIA_AVAILABLE) out.push("Live AI calls need the dedicated CRM server; this address runs on serverless hosting.");
  if (!ctx.env.PUBLIC_ORIGIN) out.push("Providers need a public HTTPS address for this CRM.");
  if (w.status !== "active" || !w.settings.enabled) out.push("AI Voice is switched off for this workspace.");
  if (!l.enabled || !l.approvedAt) out.push("The business owner has not approved real calls.");
  if (Object.values(l.compliance).some((v) => !v)) out.push("The calling-rules checklist is not complete.");
  return out;
}
export async function spending(s, workspace, now, campaignId) {
  const month = await s.one("SELECT coalesce(sum(cost_minor),0) AS t_minor FROM voice_usage WHERE workspace_id=? AND period=? AND mode='live'", workspace, period(now));
  const held = await s.one(`SELECT coalesce(sum(reserved_minor),0) AS t_minor FROM voice_calls WHERE workspace_id=? AND mode='live' AND status IN (${ACTIVE})`, workspace);
  const out = { month: month.t_minor + held.t_minor };
  if (campaignId) {
    const c = await s.one(`SELECT (SELECT coalesce(sum(cost_minor),0) FROM voice_usage WHERE campaign_id=?) + (SELECT coalesce(sum(reserved_minor),0) FROM voice_calls WHERE campaign_id=? AND status IN (${ACTIVE})) AS t_minor`, campaignId, campaignId);
    out.campaign = c.t_minor;
  }
  return out;
}

/** Used and reserved this month through one connection. */
export async function providerSpent(s, id, now) {
  const r = await s.one(`SELECT (SELECT coalesce(sum(cost_minor),0) FROM voice_usage WHERE provider_id=? AND period=? AND mode='live') + (SELECT coalesce(sum(reserved_minor),0) FROM voice_calls WHERE provider_id=? AND status IN (${ACTIVE})) AS t_minor`, id, period(now), id);
  return r.t_minor;
}
/** Providers for one call, best first. Fallbacks are only ever ones the owner listed. */
export async function candidates(ctx, workspace, agent, campaign) {
  const setting = await ctx.s.one("SELECT * FROM voice_agent_settings WHERE agent_id=?", agent.id);
  const first = campaign?.provider_id || setting?.telephony_provider_id || workspace.settings.providers.telephony;
  const number = campaign?.provider_id ? campaign.number_id : setting?.telephony_provider_id ? setting.number_id : null;
  return [...new Set([first, ...workspace.settings.fallbacks].filter(Boolean))].map((id) => ({ id, number: id === first ? number : null }));
}
/** Checks one provider for a live conversational call; returns {reason} or a ready connection. */
export async function readyProvider(ctx, workspace, choice, now) {
  const p = await ctx.provider(choice.id, workspace.id);
  if (!p || p.kind !== "telephony") return { reason: "No calling provider is selected." };
  const no = (reason) => ({ reason: p.name + ": " + reason, provider: p });
  let adapter = adapters[p.type];
  if (!adapter || p.type === "simulation" || adapter.device) return no("cannot place AI calls.");
  if (!(await ctx.typeAllowed(p.type, workspace))) return no("switched off by the Super Admin.");
  if (!p.enabled) return no("provider is disabled.");
  if (!p.approved_at) return no("the owner has not approved this provider and its spending limit.");
  if (p.health !== "ok") return no(p.health === "failing" ? "provider is failing. " + p.health_note : "run the connection test first.");
  if (!adapter.capabilities.outbound || !adapter.capabilities.conversation) return no("does not support AI conversations.");
  const blocked = adapter.ready?.(p.config);
  if (blocked) return no(blocked);
  let row = p, trunk;
  if (adapter.via) {
    trunk = p.config.trunk;
    row = await ctx.provider(p.config.via, workspace.id);
    if (!row || !row.enabled || row.health !== "ok" || !(await ctx.typeAllowed(row.type, workspace))) return no("its PBX connection is not ready.");
    adapter = adapters[row.type];
  }
  const number = await ctx.s.one(
    `SELECT * FROM voice_phone_numbers WHERE provider_id=? AND workspace_id=? AND outbound AND authorised ${choice.number ? "AND id=?" : ""} ORDER BY created_at LIMIT 1`,
    ...[p.id, workspace.id, ...(choice.number ? [choice.number] : [])],
  );
  if (!number) return no("no authorised caller number.");
  const busy = await ctx.s.one(`SELECT count(*) AS c_n FROM voice_calls WHERE provider_id=? AND status IN (${ACTIVE})`, p.id);
  if (busy.c_n >= p.max_concurrent) return { ...no("all lines are busy."), wait: true };
  const spent = await providerSpent(ctx.s, p.id, now);
  // A trunk costs money even though the PBX that carries it does not.
  return { provider: p, paid: adapters[p.type].paid || adapter.paid, connection: row, adapter, number, trunk, spent };
}

export async function enqueue(ctx, { workspace, lead, agentId, campaign, mode, runAt, key, by, maxAttempts = 1, trigger = campaign ? "campaign" : "manual", ref = "", gapMinutes = null, expiresAt = null, blocked = "", now }) {
  // The unique index on (workspace, mode, phone) refuses a second waiting call to the same person.
  return ctx.s.run(
    `INSERT INTO voice_call_queue(id,workspace_id,campaign_id,lead_id,agent_id,mode,phone,idempotency_key,run_at,max_attempts,created_by,created_at,updated_at,trigger,source_ref,gap_minutes,expires_at,state,reason)
     VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT DO NOTHING`,
    uid("vq"), workspace.id, campaign?.id || null, lead.id, agentId, mode, leadPhone(lead), key, runAt, maxAttempts, by, now, now, trigger, String(ref).slice(0, 200), gapMinutes, expiresAt, blocked ? "cancelled" : "queued", String(blocked).slice(0, 300),
  );
}
const closeQueue = (ctx, item, state, reason, now) =>
  ctx.s.run("UPDATE voice_call_queue SET state=?,reason=?,lease_token=NULL,updated_at=? WHERE id=?", state, String(reason).slice(0, 300), now, item.id);
const leadState = (ctx, item, state, outcome, now, attempts) =>
  item.campaign_id && ctx.s.run("UPDATE voice_campaign_leads SET state=?,outcome=?,attempts=?,updated_at=? WHERE campaign_id=? AND lead_id=?", state, outcome, attempts ?? item.attempts, now, item.campaign_id, item.lead_id);

/** Claims due work, runs it and reports what happened. Safe to run from several processes at once. */
export async function runQueue(env, { limit = 10, workspace = null, campaign = null, mode = null, now = Date.now() } = {}) {
  const ctx = context(env), { s } = ctx;
  await recover(ctx, now);
  const lease = token();
  const scope = [workspace && ["workspace_id", workspace], campaign && ["campaign_id", campaign], mode && ["mode", mode]].filter(Boolean);
  const items = await s.all(
    `UPDATE voice_call_queue SET state='leased',lease_token=?,lease_until_at=?,updated_at=? WHERE id IN (
       SELECT q.id FROM voice_call_queue q LEFT JOIN voice_campaigns c ON c.id=q.campaign_id
       WHERE q.state='queued' AND q.run_at<=? AND (c.id IS NULL OR c.status='running')
       AND (q.trigger='manual' OR (q.trigger='campaign' AND q.mode='simulation') OR NOT EXISTS (SELECT 1 FROM voice_workspaces w WHERE w.id=q.workspace_id AND (w.settings->'auto'->>'paused')='true')) ${scope.map(([k]) => `AND q.${k}=?`).join(" ")}
       ORDER BY q.run_at,q.created_at,q.id LIMIT ${Number(limit)} FOR UPDATE OF q SKIP LOCKED) RETURNING *`,
    lease, now + LEASE, now, now, ...scope.map(([, v]) => v),
  );
  const results = [];
  for (const item of items.sort((a, b) => a.run_at - b.run_at || (a.id < b.id ? -1 : 1))) {
    try {
      results.push((await held(ctx, await ctx.workspace(item.workspace_id), item, now)) || await (item.mode === "simulation" ? runSimulated : runLive)(ctx, item, now));
    } catch (e) {
      console.error("Voice queue item failed", { id: item.id, name: e.name, message: e.message });
      // Only an untouched item goes back; one that reached a provider is handled by `recover`.
      await s.run("UPDATE voice_call_queue SET state='queued',requeues=requeues+1,run_at=?,lease_token=NULL,reason='Interrupted; retrying',updated_at=? WHERE id=? AND state='leased' AND lease_token=?", now + 60000, now, item.id, lease);
      results.push({ id: item.id, error: true });
    }
    await refreshLeads(ctx, { lead: item.lead_id, now });
  }
  if (items.length) await completeCampaigns(ctx, now);
  return results;
}
/** Applies the automatic-calling switches and rules to a call that is about to be made. Null when it may go on. */
async function held(ctx, w, item, now) {
  const no = await autoHold(ctx, w, item, now);
  if (!no) return null;
  if (no.at) return wait(ctx, item, no.at, no.reason, now);
  if (no.hold) return suspend(ctx, item, no.reason, now);
  await closeQueue(ctx, item, "cancelled", no.reason, now);
  return { id: item.id, skipped: no.reason };
}
async function recover(ctx, now) {
  const { s } = ctx;
  // Not yet handed to a provider: safe to try again, a limited number of times.
  await s.run(`UPDATE voice_call_queue SET state=CASE WHEN requeues>=${MAX_REQUEUES} THEN 'failed' ELSE 'queued' END,requeues=requeues+1,reason=CASE WHEN requeues>=${MAX_REQUEUES} THEN 'Interrupted too many times' ELSE 'Recovered after interruption' END,lease_token=NULL,updated_at=? WHERE state='leased' AND lease_until_at<?`, now, now);
  // Interrupted while the provider was being contacted: nobody knows whether the phone rang.
  for (const c of await s.all("UPDATE voice_calls SET status='unknown',error='Interrupted while contacting the provider',updated_at=? WHERE status='placing' AND updated_at<? RETURNING *", now, now - LEASE))
    await s.run("UPDATE voice_call_queue SET state='check',reason='Check with the provider before calling again',updated_at=? WHERE id=?", now, c.queue_id);
}
async function completeCampaigns(ctx, now) {
  await ctx.s.run("UPDATE voice_campaigns SET status='completed',rev=rev+1,updated_at=? WHERE status='running' AND coalesce((config->>'autoEnrol')::boolean,false)=false AND NOT EXISTS (SELECT 1 FROM voice_call_queue q WHERE q.campaign_id=voice_campaigns.id AND q.state NOT IN ('done','cancelled','failed'))", now);
}
/** Pausing also stops calls this worker has already picked up. The share lock makes a pause wait or win. */
const halted = async (ctx, item) => !!item.campaign_id && (await ctx.s.one("SELECT status FROM voice_campaigns WHERE id=? FOR SHARE", item.campaign_id))?.status !== "running";
const still = (ctx, item) => ctx.s.one("SELECT id FROM voice_call_queue WHERE id=? AND state='leased' AND lease_token=?", item.id, item.lease_token);

async function memory(ctx, workspace, lead, config) {
  if (!config.memory?.enabled) return [];
  return (await ctx.s.all("SELECT s.summary FROM voice_summaries s JOIN voice_calls c ON c.id=s.call_id WHERE c.workspace_id=? AND c.lead_id=? AND c.mode='live' ORDER BY c.started_at DESC LIMIT ?", workspace, lead.id, Math.min(5, config.memory.calls || 3))).map((r) => r.summary);
}
export async function session(ctx, agent, lead, language, call = null) {
  const about = call?.queue_id && (await ctx.s.one("SELECT a.starts_at FROM voice_call_queue q JOIN voice_appointments a ON a.id=q.source_ref AND a.workspace_id=q.workspace_id WHERE q.id=? AND q.trigger='appointment_reminder'", call.queue_id));
  return engine.start({ reminder: about?.starts_at || null, config: agent.config, name: agent.name, language, memory: await memory(ctx, agent.workspace_id, lead, agent.config), lead });
}
const pickPersona = (seed) => ["interested", "callback", "book", "human", "no_answer", "interested", "stop"][parseInt(digest(seed).slice(0, 6), 16) % 7];

async function runSimulated(ctx, item, now) {
  const { s, crm } = ctx;
  const w = await ctx.workspace(item.workspace_id), lead = await crm.find(item.lead_id);
  const campaign = item.campaign_id ? await s.one("SELECT * FROM voice_campaigns WHERE id=?", item.campaign_id) : null;
  const agent = await ctx.agent(item.agent_id, w.id);
  const who = await personBlock(ctx, w, lead, now);
  if (who.reason) {
    await closeQueue(ctx, item, "done", who.reason, now);
    await leadState(ctx, item, "skipped", "skipped", now);
    return { id: item.id, skipped: who.reason };
  }
  const attempt = item.attempts + 1;
  // Simulated time follows the calling windows although the simulation itself runs at once.
  const clock = nextOpen(Math.max(campaign?.sim_clock_at || now, now), windowFor(w, agent, campaign, true), campaign?.config.timezone || DEFAULT_ZONE);
  const enrolled = campaign && (await s.one("SELECT persona FROM voice_campaign_leads WHERE campaign_id=? AND lead_id=?", campaign.id, lead.id));
  const persona = enrolled?.persona || pickPersona(item.idempotency_key + (attempt > 1 ? ":again" : ""));
  const language = agent.config.languages.includes(lead.language) ? lead.language : agent.config.defaultLanguage;
  const call = {
    id: uid("vc"), workspace_id: w.id, queue_id: item.id, attempt, campaign_id: item.campaign_id, lead_id: lead.id, agent_id: agent.id, agent_version: agent.version, mode: "simulation", direction: "outbound",
    provider_type: "simulation", phone: who.phone, status: "in_progress", language, consent_id: who.consent.id, would_call_at: clock, started_at: now, created_by: item.created_by, updated_at: now,
  };
  const claimed = await s.tx(async () => {
    if (await halted(ctx, item)) {
      await wait(ctx, item, item.run_at, "The campaign is not running.", now);
      return false;
    }
    if (!(await still(ctx, item))) return false;
    await s.insert("voice_calls", call);
    await s.run("UPDATE voice_call_queue SET state='dialing',attempts=?,updated_at=? WHERE id=?", attempt, now, item.id);
    if (campaign && clock) await s.run("UPDATE voice_campaigns SET sim_clock_at=? WHERE id=?", clock + 60000, campaign.id);
    return true;
  });
  if (!claimed) return { id: item.id, skipped: "Cancelled." };
  await ctx.event(call, "simulated", "start", { persona }, now);
  if (persona === "no_answer") await complete(ctx, call.id, { status: "no_answer", seconds: 0 }, now);
  else {
    const talk = await session(ctx, agent, lead, language, call);
    const seconds = await engine.simulate(talk, persona, now, { passages: await ctx.passages(agent.id) });
    await complete(ctx, call.id, { status: "completed", seconds: Math.min(seconds, agent.config.limits.minutes * 60), result: engine.result(talk) }, now);
  }
  return { id: item.id, call: call.id };
}

const wait = async (ctx, item, at, reason, now) => {
  await ctx.s.run("UPDATE voice_call_queue SET state='queued',run_at=?,reason=?,lease_token=NULL,updated_at=? WHERE id=? AND state='leased'", at, reason.slice(0, 300), now, item.id);
  return { id: item.id, waiting: reason };
};
const suspend = async (ctx, item, reason, now, provider) => {
  await ctx.s.run("UPDATE voice_call_queue SET state='suspended',reason=?,provider_id=?,lease_token=NULL,updated_at=? WHERE id=? AND state='leased'", reason.slice(0, 300), provider || null, now, item.id);
  return { id: item.id, suspended: reason };
};
async function runLive(ctx, item, now) {
  const { s, crm, env } = ctx;
  const w = await ctx.workspace(item.workspace_id), lead = await crm.find(item.lead_id);
  const campaign = item.campaign_id ? await s.one("SELECT * FROM voice_campaigns WHERE id=?", item.campaign_id) : null;
  const agent = await ctx.agent(item.agent_id, w.id);
  const setup = workspaceBlocks(ctx, w);
  if (setup.length) return suspend(ctx, item, setup[0], now);
  if (lead?.demo) {
    await closeQueue(ctx, item, "done", "Demo leads are never called.", now);
    await leadState(ctx, item, "skipped", "skipped", now);
    return { id: item.id, skipped: "demo" };
  }
  if (agent.status !== "published") return suspend(ctx, item, "The agent is not published.", now);
  if (!agent.active) return suspend(ctx, item, "The agent is switched off.", now);
  if (!w.settings.callTypes.outbound) return suspend(ctx, item, "Outbound calls are switched off.", now);
  const language = agent.config.languages.includes(lead.language) ? lead.language : agent.config.defaultLanguage;
  if (!w.settings.languages[language]?.enabled || !w.settings.languages[language]?.tested) return suspend(ctx, item, language + " has not been tested for live calls.", now);
  const proof = { language, phone: item.phone, single: item.trigger === "manual" }, unproved = await callBlock(s, w, proof);
  if (unproved) return suspend(ctx, item, unproved, now);
  const speech = await speechFor(ctx, w, agent);
  if (speech.reason) return suspend(ctx, item, speech.reason, now);
  const costly = speech.engine && (await aiBlock(ctx, w, agent, speech.ready, agent.config.limits.minutes, now));
  if (costly) return suspend(ctx, item, costly, now);
  const zone = campaign?.config.timezone || agent.config.timezone || DEFAULT_ZONE, hours = windowFor(w, agent, campaign, true);
  if (campaign?.config.endAt && now > campaign.config.endAt) {
    await closeQueue(ctx, item, "cancelled", "Campaign end date passed.", now);
    return { id: item.id, skipped: "ended" };
  }
  const at = nextAllowed(now, hours, zone, item.phone);
  if (at !== now) {
    return at ? wait(ctx, item, at, "Waiting for calling hours.", now) : suspend(ctx, item, "The calling hours never overlap.", now);
  }
  const seconds = Math.min(agent.config.limits.minutes, campaign?.config.maxMinutes || 60) * 60;
  let reason = "", last = null;
  for (const choice of await candidates(ctx, w, agent, campaign)) {
    const attemptAt = Date.now();
    // Everything that limits calling is decided and reserved under one lock per workspace.
    const plan = await s.tx(async () => {
      await s.lock(w.id);
      if (await halted(ctx, item)) return { stop: await wait(ctx, item, item.run_at, "The campaign is not running.", now) };
      if (!(await still(ctx, item))) return { stop: { id: item.id, skipped: "Cancelled." } };
      const fresh = await crm.find(item.lead_id), who = await personBlock(ctx, w, fresh, now);
      if (who.reason || who.phone !== item.phone) {
        await closeQueue(ctx, item, "done", who.reason || "The phone number changed.", now);
        await leadState(ctx, item, "skipped", "skipped", now);
        return { stop: { id: item.id, skipped: who.reason || "Number changed" } };
      }
      const current = await ctx.workspace(w.id), limits = current.settings.limits;
      if (workspaceBlocks(ctx, current).length) return { stop: await suspend(ctx, item, workspaceBlocks(ctx, current)[0], now) };
      const open = await callBlock(s, current, proof);
      if (open) return { stop: await suspend(ctx, item, open, now) };
      const off = await held(ctx, current, item, now);
      if (off) return { stop: off };
      const count = async (sql, ...a) => (await s.one("SELECT count(*) AS c_n FROM voice_calls WHERE mode='live' AND " + sql, ...a)).c_n;
      const dayStart = startOfLocalDay(now, zone);
      if ((await count("workspace_id=? AND started_at>=?", w.id, dayStart)) >= limits.dailyCalls || (campaign?.config.dailyLimit && (await count("campaign_id=? AND started_at>=?", campaign.id, dayStart)) >= campaign.config.dailyLimit))
        return { stop: await wait(ctx, item, nextOpen(dayStart + 86400000, hours, zone) || now + 86400000, "Daily call limit reached.", now) };
      if ((await count(`workspace_id=? AND status IN (${ACTIVE})`, w.id)) >= limits.concurrentCalls || (campaign?.config.concurrent && (await count(`campaign_id=? AND status IN (${ACTIVE})`, campaign.id)) >= campaign.config.concurrent))
        return { stop: await wait(ctx, item, now + 30000, "Waiting for a free line.", now) };
      const r = await readyProvider(ctx, current, choice, now);
      if (r.reason) return { next: r.reason, wait: r.wait, provider: r.provider };
      const estimate = Math.ceil((seconds / 60) * r.provider.cost_per_minute_minor);
      if (r.paid && !r.provider.cost_per_minute_minor) return { next: r.provider.name + ": enter the cost per minute first.", provider: r.provider };
      const total = await spending(s, w.id, now, campaign?.id);
      const over =
        r.paid && r.spent + estimate > r.provider.spend_limit_minor ? r.provider.name + ": spending limit reached."
        : estimate && total.month + estimate > limits.monthlySpendMinor ? "Monthly spending limit reached."
        : campaign && estimate && total.campaign + estimate > campaign.spend_limit_minor ? "Campaign spending limit reached." : "";
      if (over) return { next: over, provider: r.provider, money: true };
      const recordingConsent = current.settings.recording.enabled && r.adapter.capabilities.recording ? await ctx.consent(w.id, fresh.id, who.phone, "recording", now) : null;
      const attempt = (await s.one("SELECT coalesce(max(attempt),0) AS m_n FROM voice_calls WHERE queue_id=?", item.id)).m_n + 1;
      const media = token();
      const call = {
        id: uid("vc"), workspace_id: w.id, queue_id: item.id, attempt, campaign_id: item.campaign_id, lead_id: fresh.id, agent_id: agent.id, agent_version: agent.version, mode: "live", direction: "outbound",
        provider_id: r.provider.id, provider_type: r.provider.type, phone: who.phone, status: "placing", language, consent_id: who.consent.id, recording_consent_id: recordingConsent?.id || null, media_hash: digest(media), started_at: now, reserved_minor: estimate, created_by: item.created_by, updated_at: attemptAt,
      };
      await s.insert("voice_calls", call);
      await s.run("UPDATE voice_call_queue SET state='dialing',attempts=attempts+1,provider_id=?,updated_at=? WHERE id=?", r.provider.id, now, item.id);
      return { r, call, media };
    });
    if (plan.stop) return plan.stop;
    if (plan.next) {
      reason ||= plan.next;
      last ||= plan;
      continue;
    }
    const { r, call, media } = plan;
    const secret = await ctx.secrets(r.connection);
    const hook = env.PUBLIC_ORIGIN + "/api/hooks/voice/" + r.connection.id + "/" + secret.hook;
    let id = null, failure = null;
    try {
      id = await r.adapter.place({ config: r.connection.config, secret, to: call.phone, from: r.number.number, callId: call.id, hookUrl: hook + "?call=" + call.id, answerUrl: hook + "/answer?call=" + call.id + "&media=" + media, mediaUrl: env.PUBLIC_ORIGIN.replace(/^http/, "ws") + "/api/media/voice/" + call.id + "/" + media, record: !!call.recording_consent_id, seconds, ring: 30, trunk: r.trunk });
    } catch (e) {
      failure = e;
    }
    if (id) {
      // The first webhook can arrive before this update, so it must not move the call backwards.
      await s.run("UPDATE voice_calls SET provider_call_id=?,status=CASE WHEN status='placing' THEN 'ringing' ELSE status END,updated_at=? WHERE id=?", id, Date.now(), call.id);
      await s.run("UPDATE voice_providers SET failures=0 WHERE id=?", r.provider.id);
      await ctx.event(call, "placed", "placed", { provider: r.provider.type });
      // The emergency stop may have been pressed while the provider was being asked. It could not end this call yet.
      const after = await ctx.workspace(w.id);
      if (workspaceBlocks(ctx, after).length) await hangUp(ctx, { ...call, provider_call_id: id });
      return { id: item.id, call: call.id };
    }
    if (!failure?.rejected) {
      await s.run("UPDATE voice_calls SET status='unknown',error=?,updated_at=? WHERE id=? AND status='placing'", failure?.message || "The provider did not confirm the call.", Date.now(), call.id);
      await s.run("UPDATE voice_call_queue SET state='check',reason='Check with the provider before calling again',updated_at=? WHERE id=? AND state='dialing'", Date.now(), item.id);
      await ctx.notify("me", "Check an AI call", "The provider did not confirm a call to " + lead.name + ". It will not be repeated automatically.", "lead", lead.id, now);
      return { id: item.id, unknown: true };
    }
    await s.run("UPDATE voice_calls SET status='failed',ended_at=?,reserved_minor=0,error=?,updated_at=? WHERE id=?", Date.now(), failure.message, Date.now(), call.id);
    await ctx.event(call, "rejected", "rejected", { message: failure.message });
    if (failure.status === 429) {
      // Asked too often, not broken: nothing was dialled, so the call waits its turn.
      await s.run("UPDATE voice_call_queue SET state='leased',lease_until_at=?,updated_at=? WHERE id=? AND state='dialing'", Date.now() + LEASE, Date.now(), item.id);
      return wait(ctx, item, now + 60000, r.provider.name + " asked for fewer calls a minute.", now);
    }
    await s.run("UPDATE voice_providers SET failures=failures+1,health=CASE WHEN failures>=2 THEN 'failing' ELSE health END,health_note=?,health_at=? WHERE id=?", failure.message, Date.now(), r.provider.id);
    // Definitely not dialled: the next approved provider may take over.
    await s.run("UPDATE voice_call_queue SET state='leased',lease_until_at=?,updated_at=? WHERE id=? AND state='dialing'", Date.now() + LEASE, Date.now(), item.id);
    reason = r.provider.name + ": " + failure.message;
    last = { provider: r.provider };
  }
  if (last?.wait) return wait(ctx, item, now + 30000, reason, now);
  if (campaign && last?.money) await s.run("UPDATE voice_campaigns SET status='paused',stop_reason=?,rev=rev+1,updated_at=? WHERE id=? AND status='running'", reason, now, campaign.id);
  return suspend(ctx, item, reason || "No calling provider is selected.", now, last?.provider?.id);
}

async function hangUp(ctx, call) {
  try {
    const p = await connection(ctx, call);
    if (!p.adapter.hangup) throw Error("This provider cannot end a call from here.");
    await p.adapter.hangup({ ...p, id: call.provider_call_id });
    await ctx.event(call, "stopped", "stopped", { reason: "Real calls were switched off" });
  } catch (e) {
    await ctx.event(call, "control_error", "stop:" + Date.now(), { message: e.message });
    await ctx.notify("me", "End an AI call yourself", "Real calls were switched off while a call was starting, and the provider did not confirm that it ended. " + e.message, "lead", call.lead_id, Date.now());
  }
}
/** Ends a call once. Later or repeated provider events change nothing. */
export async function complete(ctx, callId, { status, seconds = 0, costMinor = null, result = null, error = "", invalid = false }, now = Date.now()) {
  const { s, crm } = ctx;
  const effects = await s.tx(async () => {
    const call = await s.one(`UPDATE voice_calls SET status=?,seconds=?,ended_at=?,error=CASE WHEN ?='' THEN error ELSE ? END,reserved_minor=0,media_hash=NULL,updated_at=? WHERE id=? AND status IN (${ACTIVE}) RETURNING *`, status, Math.max(0, Math.round(seconds)), now, error, error, now, callId);
    if (!call) return null;
    const w = await ctx.workspace(call.workspace_id);
    const stored = result ? null : await s.one("SELECT turns FROM voice_transcripts WHERE call_id=?", callId);
    const kept = result || (call.metrics?.result ? { ...call.metrics.result, turns: stored?.turns || [] } : null);
    const outcome = kept?.outcome || (invalid ? "invalid_number" : ["no_answer", "busy"].includes(status) ? "no_answer" : status === "completed" ? "incomplete" : "");
    const p = call.provider_id ? await ctx.provider(call.provider_id, call.workspace_id) : null;
    const cost = call.mode === "simulation" ? 0 : (costMinor ?? Math.ceil(call.seconds / 60) * (p?.cost_per_minute_minor || 0));
    await s.run("UPDATE voice_calls SET outcome=?,cost_minor=?,metrics=metrics-'result' WHERE id=?", outcome, cost, callId);
    await s.insert("voice_usage", { id: uid("vu"), workspace_id: call.workspace_id, call_id: callId, campaign_id: call.campaign_id, provider_id: call.provider_id, mode: call.mode, period: period(now), seconds: call.seconds, cost_minor: cost, cost_source: call.mode === "simulation" ? "none" : costMinor === null ? "estimate" : "provider", at: now });
    if (kept?.turns?.length) {
      const expires = now + w.settings.recording.transcriptDays * 86400000;
      await s.run("INSERT INTO voice_transcripts(call_id,workspace_id,turns,language,source,expires_at,updated_at) VALUES(?,?,?,?,?,?,?) ON CONFLICT(call_id) DO UPDATE SET turns=excluded.turns,updated_at=excluded.updated_at", callId, call.workspace_id, JSON.stringify(kept.turns), kept.language, call.mode === "simulation" ? "simulation" : "speech recognition", expires, now);
      await s.run("INSERT INTO voice_summaries(call_id,workspace_id,summary,generated_by,updated_at) VALUES(?,?,?,?,?) ON CONFLICT(call_id) DO NOTHING", callId, call.workspace_id, JSON.stringify(kept.summary), kept.summary.engine === "model" ? "language model with source checks" : "dialogue rules", now);
    }
    const item = call.queue_id ? await s.one("SELECT * FROM voice_call_queue WHERE id=?", call.queue_id) : null;
    if (item && ["dialing", "check"].includes(item.state)) {
      const again = outcome === "no_answer" && item.attempts < item.max_attempts;
      const campaign = item.campaign_id ? await s.one("SELECT config,status FROM voice_campaigns WHERE id=?", item.campaign_id) : null;
      const gap = (item.gap_minutes || campaign?.config.gapMinutes || 60) * 60000;
      if (again && campaign?.status !== "cancelled") {
        await s.run("UPDATE voice_call_queue SET state='queued',run_at=?,reason='No answer; retry due',updated_at=? WHERE id=?", call.mode === "simulation" ? now : now + gap, now, item.id);
        await leadState(ctx, item, "retry", outcome, now, item.attempts);
      } else {
        await closeQueue(ctx, item, "done", OUTCOMES[outcome] || status, now);
        await leadState(ctx, item, "done", outcome || "failed", now, item.attempts);
      }
    }
    // Lead update, follow-up and completion succeed or fail together.
    const after = await applyToCrm(ctx, { call: { ...call, outcome }, w, kept }, now);
    if (item) await finishTask(ctx, item, { ...call, outcome }, now);
    return { call: { ...call, outcome }, after };
  });
  if (!effects) return false;
  await ctx.event(effects.call, "ended", "ended", { status, outcome: effects.call.outcome }, now);
  await effects.after?.();
  if (effects.call.lead_id) await refreshLeads(ctx, { lead: effects.call.lead_id, now });
  return true;
}
/** The provider reported the end of a call before the conversation finished saving. */
export async function completeLate(ctx, callId, result, now = Date.now()) {
  const { s } = ctx;
  const effects = await s.tx(async () => {
    const call = await s.one(`UPDATE voice_calls SET outcome=?,updated_at=? WHERE id=? AND outcome='incomplete' AND status NOT IN (${ACTIVE}) AND NOT EXISTS (SELECT 1 FROM voice_summaries WHERE call_id=voice_calls.id) RETURNING *`, result.outcome, now, callId);
    if (!call) return null;
    const w = await ctx.workspace(call.workspace_id);
    await s.insert("voice_summaries", { call_id: callId, workspace_id: call.workspace_id, summary: result.summary, generated_by: result.summary.engine === "model" ? "language model with source checks" : "dialogue rules", updated_at: now });
    if (call.campaign_id) await s.run("UPDATE voice_campaign_leads SET outcome=? WHERE campaign_id=? AND lead_id=?", result.outcome, call.campaign_id, call.lead_id);
    const after = await applyToCrm(ctx, { call, w, kept: result }, now), item = call.queue_id && (await s.one("SELECT * FROM voice_call_queue WHERE id=?", call.queue_id));
    if (item) await finishTask(ctx, item, call, now);
    return { after };
  });
  await effects?.after?.();
  return !!effects;
}
/** The provider connection that controls a call. A SIP trunk is controlled through its PBX. */
export async function connection(ctx, call) {
  let row = await ctx.provider(call.provider_id, call.workspace_id);
  if (row && adapters[row.type]?.via) row = await ctx.provider(row.config.via, call.workspace_id);
  check(row && row.secret && adapters[row.type], "The provider connection is no longer available.");
  return { row, adapter: adapters[row.type], config: row.config, secret: await ctx.secrets(row) };
}

/**
 * Stores each detail with its evidence, for people to check. Every value is examined again against the saved
 * conversation; what cannot be traced is stored only as an AI suggestion. A person's decision is never replaced.
 */
export async function saveFacts(ctx, { w, conversation, lead, kept, now, services = "" }) {
  const turns = kept.turns || [], facts = {}, refused = { ...kept.refused };
  const model = Object.fromEntries(Object.entries(kept.facts || {}).map(([k, f]) => [k, f.value]));
  for (const [k, f] of Object.entries(examine(model, turns, services).facts)) facts[k] = { ...f, previous: kept.facts[k].previous || [] };
  for (const [k, v] of Object.entries(model)) if (!facts[k]) refused[k] = { value: v, reason: "It could not be traced to the conversation." };
  const said = provable(kept.fields, turns, services);
  for (const [k, f] of Object.entries(said.kept)) facts[k] ||= { ...f, previous: [] };
  for (const [k, f] of Object.entries(said.refused)) if (!facts[k]) refused[k] ||= f;
  const put = (field, f, suggested) => ctx.s.run("INSERT INTO voice_facts(id,workspace_id,conversation,lead_id,field,value,status,suggested,turn,excerpt,source,reason,previous,agreed_turn,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT (conversation,field,suggested) DO UPDATE SET value=excluded.value,status=excluded.status,turn=excluded.turn,excerpt=excluded.excerpt,source=excluded.source,reason=excluded.reason,previous=excluded.previous,agreed_turn=excluded.agreed_turn,updated_at=excluded.updated_at WHERE voice_facts.reviewed_at IS NULL",
    uid("vf"), w.id, conversation, lead || null, field, String(f.value).slice(0, 400), suggested ? "inferred" : f.status, suggested, suggested ? null : f.turn, suggested ? "" : f.excerpt, suggested ? "AI model" : f.source, f.reason || "", JSON.stringify(f.previous || []), suggested ? null : agreedTurn(field, f.value, turns), now, now);
  for (const [k, f] of Object.entries(facts)) await put(k, f, false);
  for (const [k, f] of Object.entries(refused)) if (FIELDS.includes(k) && f.value && facts[k]?.value !== f.value) await put(k, f, true);
}
export const factsOf = async (s, ws, conversation) => (await s.all("SELECT id,field,value,status,suggested,turn,excerpt,source,reason,previous,agreed_turn,reviewed_by,reviewed_at,rejected FROM voice_facts WHERE conversation=? AND workspace_id=? ORDER BY suggested,turn,field", conversation, ws)).map((f) => ({ id: f.id, field: f.field, value: f.value, status: f.status, suggested: f.suggested, turn: f.turn, excerpt: f.excerpt, source: f.source, reason: f.reason, previous: f.previous, agreed: f.agreed_turn, reviewedBy: f.reviewed_by, reviewedAt: f.reviewed_at, rejected: f.rejected }));

/** Adds the outcome to the CRM. A simulation touches only demo leads; for real leads it stores a proposal. */
async function applyToCrm(ctx, { call, w, kept }, now) {
  const { s, crm } = ctx;
  let after;
  if (!kept || !call.lead_id) return;
  let lead = await crm.find(call.lead_id);
  if (!lead) return;
  const cfg = w.settings.crm, studio = await ctx.studio(w.id), sim = call.mode === "simulation";
  const write = !sim || lead.demo === true;
  const stages = studio.pipelines[0].stages, early = stages.slice(0, 2).map((x) => x.name);
  const wanted = ["qualified", "appointment"].includes(call.outcome) ? cfg.qualifiedStage : ["callback", "handoff", "enquiry"].includes(call.outcome) ? cfg.contactedStage : null;
  const change = {};
  // The last gate: whatever produced these values, each one must still be found in what the customer said.
  const version = call.agent_version && (await s.one("SELECT config FROM voice_agent_versions WHERE agent_id=? AND version=?", call.agent_id, call.agent_version));
  const services = version?.config.business?.services || "", proof = provable(kept.fields, kept.turns || [], services);
  for (const [k, v] of Object.entries(proof.refused)) console.error("An AI detail without evidence was not saved", { call: call.id, field: k, reason: v.reason });
  await saveFacts(ctx, { w, conversation: call.id, lead: lead.id, kept, now, services });
  for (const [k, { value: v, reason }] of Object.entries(proof.kept)) if (!reason && (!String(lead[k] || "").trim() || (k === "service" && lead[k] === "General enquiry"))) change[k] = v;
  const target = stages.find((x) => x.name === wanted);
  // Only early-stage leads move, and mandatory stage fields still apply.
  if (target && early.includes(lead.stage) && target.name !== lead.stage && stages.indexOf(target) > stages.findIndex((x) => x.name === lead.stage) && target.requiredFields.every((f) => String(lead.custom?.[f] ?? lead[f] ?? "").trim())) change.stage = target.name;
  // A confirmed interest goes to a person: once per call, chosen by the rules of the business.
  const reason = write && ["qualified", "appointment", "handoff"].includes(call.outcome) ? call.outcome : null;
  const passed = reason && (await openHandover(ctx, { w, lead, call, reason, language: call.language || lead.language || "", service: change.service || lead.service, named: reason === "handoff" ? version?.config.transfer?.to : "", now }));
  if (reason && !passed) return;
  const assignee = !passed && lead.owner === "me" && cfg.assignTo ? await crm.find(cfg.assignTo) : null;
  if (passed?.person && passed.person !== "me" && lead.owner === "me") change.owner = passed.person;
  else if (assignee?.kind === "member" && assignee.enabled && workspaceOf(assignee) === w.id && call.outcome === "callback") change.owner = assignee.id;
  if (call.outcome === "opted_out") change.permission = "Opted out";
  const agent = await s.one("SELECT name,published_version FROM voice_agents WHERE id=?", call.agent_id);
  const owner = passed?.person || change.owner || lead.owner;
  const slotAt = kept.slot?.at || null;
  const follow = {
    appointment: ["Confirm appointment with " + lead.name, slotAt || now + cfg.followUpMinutes * 60000],
    callback: ["Call back " + lead.name, slotAt || now + cfg.followUpMinutes * 60000],
    handoff: ["Speak with " + lead.name + " now", now + 15 * 60000],
    qualified: ["Follow up with " + lead.name, now + cfg.followUpMinutes * 60000],
  }[call.outcome] || (kept.summary.unanswered.length && call.outcome !== "opted_out" ? ["Answer " + lead.name + "’s question", now + cfg.followUpMinutes * 60000] : null);
  // "Our team will tell you" was said: whoever follows up must know that a question is open.
  if (kept.summary.unanswered.length && ["appointment", "callback", "handoff", "qualified"].includes(call.outcome)) follow[0] += " and answer their question";
  await s.run("UPDATE voice_calls SET proposed=?,handoff_status=?,updated_at=? WHERE id=?", JSON.stringify({ changes: change, followUp: follow && { title: follow[0], due: follow[1] }, applied: write }), call.outcome === "handoff" && write && !call.handoff_status ? "requested" : call.handoff_status, now, call.id);
  if (!write) return;

  if (call.outcome === "opted_out") await suppress(ctx, { workspace: w.id, phone: call.phone, lead, reason: "Asked not to be called", source: "AI call", by: "aivoice", now });
  lead = await crm.find(call.lead_id);
  if (Object.keys(change).length) {
    for (let i = 0; i < 3; i++) {
      const next = { ...lead, ...change, updated: now };
      if (change.stage) next.stageHistory = [...(lead.stageHistory || []).slice(-49), { from: lead.stage, to: change.stage, at: now, by: "aivoice", byName: "AI agent " + agent.name }];
      if (await crm.update(next, now)) {
        await s.audit(w.id, "aivoice", "Updated lead", lead.id, { call: call.id, fields: Object.keys(change) }, now);
        if (change.stage) {
          const key = jobKey("record_event", lead.id, lead.rev + 1), { env } = ctx;
          await jobStatement((q, ...a) => env.DB.prepare(q).bind(...a), { business: w.id, kind: "record_event", key, payload: { trigger: "stage_changed", id: lead.id, rev: lead.rev + 1, previous: { stage: lead.stage }, by: "AI Voice" }, now }).run();
          after = () => runJobs(env, { keys: [key], now });
        }
        break;
      }
      // Someone edited the lead meanwhile: their stage and values win.
      const latest = await crm.find(call.lead_id);
      for (const k of Object.keys(change)) if (k !== "permission" && latest[k] !== lead[k]) delete change[k];
      lead = latest;
      if (!Object.keys(change).length) break;
    }
  }
  const tag = w.id === MAIN_WORKSPACE ? {} : { workspace: w.id };
  await crm.insert({ id: "call_" + call.id, kind: "call", lead: lead.id, outcome: OUTCOMES[call.outcome] || "Call", note: (sim ? "[Simulation] " : "") + "AI call: " + (kept.summary.requirement || OUTCOMES[call.outcome] || ""), minutes: Math.ceil(call.seconds / 60), direction: call.direction === "inbound" ? "Incoming" : "Outgoing", agent: "AI · " + agent.name, loggedBy: "aivoice", voiceCall: call.id, created: call.started_at, ...tag }, now);
  let task = null;
  // Without a person there is no task yet. It is made when somebody is assigned.
  const noOne = passed && !passed.person;
  if (follow && !noOne) {
    task = { id: "task_" + call.id, kind: "task", title: (sim ? "[Simulation] " : "") + follow[0], due: follow[1], done: false, lead: lead.id, owner, voiceCall: call.id, created: now, updated: now, ...tag };
    await crm.insert(task, now);
  }
  if (call.outcome === "appointment" && slotAt)
    await s.insert("voice_appointments", { id: uid("vp"), workspace_id: w.id, call_id: call.id, lead_id: lead.id, task_id: task?.id, mode: call.mode, starts_at: slotAt, minutes: version?.config.appointment?.minutes || 30, created_at: now, updated_at: now });
  if (passed && task) await s.run("UPDATE handovers SET task_id=? WHERE id=?", task.id, passed.id);
  if (follow && !noOne) await ctx.notify(owner, { appointment: "Appointment requested", callback: "Callback requested", handoff: "Customer wants a person", qualified: "Qualified lead" }[call.outcome] || "Question to answer", lead.name + (kept.summary.requirement ? ": " + kept.summary.requirement : "") + (sim ? " (simulation)" : ""), "lead", lead.id, now, w.id);
  return after;
}
export function automate(ctx, trigger, record, previous, now, by = "AI Voice", actorId = "") {
  const { crm, env } = ctx;
  const later = (fn) => ({ run: async () => ({ meta: { changes: await fn() } }) });
  return runAutomations({ trigger, record, previous, actorEmail: by, actorId, now, transaction: env.TRANSACTION, find: crm.find, insert: (r) => later(() => crm.insert(r, now)), update: (r) => later(() => crm.update(r, now)), stmt: (q, ...a) => env.DB.prepare(q).bind(...a) });
}

/** Adds a number to the do-not-call list, withdraws consent and stops waiting calls at once. */
export async function suppress(ctx, { workspace, phone, lead, reason, source, by, now }) {
  const { s } = ctx;
  await s.tx(async () => {
    await s.run("INSERT INTO voice_suppression_list(id,workspace_id,phone,reason,source,created_by,created_at) VALUES(?,?,?,?,?,?,?) ON CONFLICT(workspace_id,phone) DO NOTHING", uid("vs"), workspace, phone, reason, source, by, now);
    if (lead)
      for (const kind of ["call", "recording"]) await s.insert("voice_consents", { id: uid("vn"), workspace_id: workspace, lead_id: lead.id, phone, kind, status: "withdrawn", source, evidence: reason, recorded_by: by, recorded_at: now });
    await cancelWaiting(ctx, workspace, phone, reason, now);
  });
  await s.audit(workspace, by, "Added to do-not-call list", lead?.id || "number", { source }, now);
}
export async function cancelWaiting(ctx, workspace, phone, reason, now) {
  const rows = await ctx.s.all("UPDATE voice_call_queue SET state='cancelled',reason=?,lease_token=NULL,updated_at=? WHERE workspace_id=? AND phone=? AND state IN ('queued','leased','suspended') RETURNING campaign_id,lead_id,attempts", reason, now, workspace, phone);
  for (const r of rows) await leadState(ctx, r, "cancelled", "", now);
  return rows.length;
}

/** Stores a provider recording, only when consent for recording was on file before the call. */
export async function importRecording(ctx, call, link, now = Date.now()) {
  if (!link || !call.recording_consent_id || (await ctx.s.one("SELECT id FROM voice_recordings WHERE call_id=?", call.id))) return false;
  const c = await connection(ctx, call);
  const bytes = await downloadRecording(c.adapter, c, link);
  await saveRecording(ctx, call, call.recording_consent_id, "recording.mp3", bytes, "provider", "aivoice", now);
  return true;
}
export async function saveRecording(ctx, call, consentId, name, bytes, source, by, now) {
  const { s, env } = ctx, info = audioInfo(name, bytes), w = await ctx.workspace(call.workspace_id);
  const id = uid("vr"), key = "voice/" + call.workspace_id + "/" + id;
  await env.BUCKET.put(key, bytes, { httpMetadata: { contentType: info.type } });
  try {
    await s.insert("voice_recordings", { id, workspace_id: call.workspace_id, call_id: call.id, consent_id: consentId, object_key: key, mime: info.type, ext: info.ext, bytes: info.size, source, created_by: by, created_at: now, expires_at: now + w.settings.recording.retentionDays * 86400000 });
  } catch (e) {
    await env.BUCKET.delete(key);
    throw e;
  }
  await s.audit(call.workspace_id, by, "Stored recording", call.id, { source }, now);
  return id;
}

/** Closes calls whose final webhook never arrived, using the provider's own record. */
export async function reconcile(env, now = Date.now()) {
  const ctx = context(env);
  if (!env.EXTERNAL) return 0;
  let done = 0;
  for (const c of await ctx.s.all("SELECT * FROM voice_calls WHERE mode='live' AND status IN ('ringing','in_progress','unknown') AND provider_call_id IS NOT NULL AND (updated_at<? OR (status='ringing' AND updated_at<?)) ORDER BY updated_at LIMIT 10", now - 300000, now - 90000)) {
    // A SIP trunk is asked through its PBX.
    const link = await connection(ctx, c).catch(() => null);
    await ctx.s.run("UPDATE voice_calls SET updated_at=? WHERE id=?", now, c.id);
    if (!link?.adapter.lookup) continue;
    try {
      const r = await link.adapter.lookup({ ...link, id: c.provider_call_id, call: c });
      if (r.final && (await complete(ctx, c.id, r, now))) done++;
      if (r.final && r.recordingUrl) await importRecording(ctx, c, r.recordingUrl, now);
    } catch (e) {
      console.error("Voice reconciliation failed", { call: c.id, message: e.message });
    }
  }
  return done;
}
/** Applies retention to recordings and transcripts. Call facts, consent and billing history remain. */
export async function retention(env, now = Date.now()) {
  const ctx = context(env);
  let removed = 0;
  for (const r of await ctx.s.all("SELECT * FROM voice_recordings WHERE expires_at<? LIMIT 200", now)) {
    await env.BUCKET.delete(r.object_key);
    removed += await ctx.s.run("DELETE FROM voice_recordings WHERE id=?", r.id);
    await ctx.s.audit(r.workspace_id, "system", "Deleted expired recording", r.call_id, {}, now);
  }
  // The quotes behind each detail expire with the transcript they came from.
  await ctx.s.run("DELETE FROM voice_facts WHERE conversation IN (SELECT call_id FROM voice_transcripts WHERE expires_at<?)", now);
  await ctx.s.run("DELETE FROM voice_summaries WHERE call_id IN (SELECT call_id FROM voice_transcripts WHERE expires_at<?)", now);
  removed += await ctx.s.run("DELETE FROM voice_transcripts WHERE expires_at<?", now);
  removed += await tidySessions(ctx, now);
  await ctx.s.run("DELETE FROM voice_lead_receipts WHERE at<?", now - 180 * 86400000);
  return removed;
}
export async function tick(env) {
  const now = Date.now(), ctx = context(env);
  // Serverless hosts cannot hold a call open, so they leave live work for the dedicated server.
  // One part that fails must not keep the others from their work.
  const failed = [], part = async (name, f) => { try { return await f(); } catch (e) { failed.push(name); console.error("Voice work failed", { part: name, code: e.code || "", name: e.name, message: e.message }); } };
  await part("finding due calls", () => scanDue(env, now));
  const results = (await part("the call queue", () => runQueue(env, { now, mode: env.MEDIA_AVAILABLE ? null : "simulation" }))) || [];
  await part("background jobs", () => runJobs(env, { now }));
  await part("asking providers about open calls", () => reconcile(env, now));
  await part("lead states", () => refreshLeads(ctx, { now }));
  await alive(ctx.s, { live: env.MEDIA_AVAILABLE, error: failed.join(", "), now });
  const due = await ctx.s.one("INSERT INTO maintenance(job,updated) VALUES('voice-retention',?) ON CONFLICT(job) DO UPDATE SET updated=excluded.updated WHERE maintenance.updated<? RETURNING job", now, now - 3600000);
  if (due) await part("clearing old data", async () => { await retention(env, now); await tidyJobs(env, now); });
  return results.length;
}

/** New leads join running campaigns that ask for them. Consent is still required before any call. */
export async function enrolNewLeads(env, leads, by) {
  const ctx = context(env), now = Date.now();
  for (const lead of leads) {
    const ws = workspaceOf(lead);
    for (const c of await ctx.s.all("SELECT * FROM voice_campaigns WHERE workspace_id=? AND status='running' AND (config->>'autoEnrol')='true' ORDER BY created_at", ws)) {
      const f = c.config.filter || {};
      if ((f.channel && f.channel !== lead.channel) || (f.service && f.service !== lead.service) || (f.stage && f.stage !== lead.stage)) continue;
      await addToCampaign(ctx, await ctx.workspace(ws), c, [lead], by, now);
      break;
    }
  }
}
export async function addToCampaign(ctx, w, campaign, leads, by, now, persona = {}) {
  const { s } = ctx;
  let added = 0;
  for (const lead of leads) {
    const ok = await s.run("INSERT INTO voice_campaign_leads(campaign_id,lead_id,workspace_id,persona,added_at,updated_at) VALUES(?,?,?,?,?,?) ON CONFLICT DO NOTHING", campaign.id, lead.id, w.id, persona[lead.id] || "", now, now);
    if (!ok) continue;
    added++;
    const queued = await enqueue(ctx, { workspace: w, lead, agentId: campaign.agent_id, campaign, mode: campaign.mode, runAt: Math.max(now, campaign.config.startAt || 0), key: campaign.id + ":" + lead.id, by, maxAttempts: campaign.config.retries + 1, now });
    if (!queued) await leadState(ctx, { campaign_id: campaign.id, lead_id: lead.id, attempts: 0 }, "skipped", "duplicate", now);
  }
  return added;
}
