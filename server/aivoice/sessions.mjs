// The live microphone playground: a real conversation in the browser, without a phone or a phone provider.
//
//   1. session_start checks permission, agent, connections and limits, and returns a one-time token
//   2. the browser opens /api/media/session on this same address and sends the token as its first message
//   3. this server connects to the voice engine and passes sound and events between the two
//
// The token is short-lived, belongs to one person and one conversation, and never appears in an address.
// If the browser's connection drops, the same person may take the conversation up again within a few seconds.
import { z } from "zod";
import { check } from "../meta.mjs";
import { AI_KINDS, LANGUAGES, LANGUAGE_CODES, workspaceOf } from "../../app/voice-config.mjs";
import { aiAdapters } from "./ai.mjs";
import { KINDS, aiFor, context, factsOf, leadPhone, saveFacts } from "./calls.mjs";
import { converse } from "./live.mjs";
import { aiBlock, recordAi } from "./usage.mjs";
import { accept } from "./websocket.mjs";
import { digest, token, uid } from "./store.mjs";

const HOUR = 3600000, UNSAVED = 24 * HOUR, id = z.string().regex(/^[a-zA-Z0-9_-]{1,100}$/), optional = z.union([z.literal(""), id]).default("");
const WAIT = 10000; // how long a conversation waits for a lost browser
const talks = new Map(); // session id -> { workspace, stop, actor, resume, attach }, for this process only
export const talking = (workspace) => [...talks.values()].filter((t) => t.workspace === workspace).length;
export const stopTalks = (workspace, why) => {
  const list = [...talks.values()].filter((t) => t.workspace === workspace);
  for (const t of list) t.stop(why);
  return list.length;
};

/** What the voice engine says about itself. Never throws. */
export async function engineStatus(env) {
  const link = env.VOICE_ENGINE;
  if (!link) return { state: "off", message: "The voice engine is not set up on this installation." };
  try {
    const r = await fetch(link.url + "/health", { headers: { Authorization: "Bearer " + link.token }, signal: AbortSignal.timeout(3000), redirect: "error" });
    if (!r.ok) return { state: "failed", message: r.status === 401 ? "The voice engine refused this CRM. Check that both use the same token." : "The voice engine answered with an error." };
    const h = await r.json();
    return { state: h.ok ? "ready" : "failed", message: h.ok ? "" : "The voice engine is not healthy.", active: h.active, limit: h.limit, installed: h.installed || {}, version: h.version };
  } catch {
    return { state: "failed", message: "The voice engine is not answering." };
  }
}
/** Connections a person may choose between, with the reason when one cannot be used. */
export async function connections(ctx, w, engine) {
  const out = [];
  for (const p of await ctx.s.all("SELECT * FROM voice_providers WHERE workspace_id=? AND kind IN ('stt','llm','tts') ORDER BY kind,lower(name)", w.id)) {
    const a = aiAdapters[p.kind]?.[p.type];
    if (!a) continue;
    const local = p.type.startsWith("engine_");
    const why = !a.live ? "Only for finished recordings." : !p.enabled ? "Switched off." : !(await ctx.typeAllowed(p.kind + ":" + p.type, w)) ? "Blocked by the Super Admin." : a.paid && !ctx.env.EXTERNAL ? "Outside services are switched off for this installation." : a.paid && !p.approved_at ? "Not approved by the owner." : a.paid && w.settings.ai?.external === false ? "Outside AI services are switched off." : a.ready?.(ctx.env) || (local && engine.state === "ready" && !engine.installed[p.kind + ":" + p.type] ? "Its model files are not installed on the voice engine." : "");
    out.push({ id: p.id, kind: p.kind, type: p.type, name: p.name, label: a.label, paid: a.paid, languages: a.languages || null, health: p.health, why });
  }
  return out;
}
const view = (r) => ({ id: r.id, agent: r.agent_id, agentName: r.agent_name || "", version: r.agent_version, lead: r.lead_id, status: r.status, language: r.language, providers: Object.fromEntries(Object.entries(r.providers).map(([k, v]) => [k, v.name])), outcome: r.outcome, reason: r.end_reason, seconds: r.seconds, saved: r.saved, note: r.review_note, by: r.created_by, at: r.created_at, medianReplyMs: r.metrics?.medianReplyMs || 0 });
const mine = async (c) => {
  const r = await c.s.one("SELECT v.*,a.name AS agent_name FROM voice_sessions v JOIN voice_agents a ON a.id=v.agent_id WHERE v.id=? AND v.workspace_id=?", id.parse(c.x.id), c.ws);
  // Another person's test is open only to those who may read transcripts.
  check(r && (r.created_by === c.email || c.gate.voice("transcripts")), "Conversation not found.");
  return r;
};

export const sessionHandlers = {
  async playground(c) {
    const engine = await engineStatus(c.env), { s, w, ws } = c;
    const agents = await s.all("SELECT a.id,a.name,a.latest_version,a.published_version,a.active,v.config,k.stt_provider_id AS stt,k.llm_provider_id AS llm,k.tts_provider_id AS tts FROM voice_agents a JOIN voice_agent_versions v ON v.agent_id=a.id AND v.version=a.latest_version LEFT JOIN voice_agent_settings k ON k.agent_id=a.id WHERE a.workspace_id=? AND a.status<>'archived' ORDER BY lower(a.name)", ws);
    const leads = (await s.all("SELECT * FROM records WHERE kind='lead' AND coalesce(json_extract(data,'$.workspace'),'main')=?", ws)).map((r) => ({ ...JSON.parse(r.data), id: r.id, kind: "lead" })).filter((l) => l.demo === true && !l.archived && c.gate.visible(l));
    return {
      engine, streaming: !!c.env.MEDIA_AVAILABLE, on: w.settings.enabled && w.settings.ai.playground, connections: await connections(c.ctx, w, engine),
      agents: agents.map((a) => ({ id: a.id, name: a.name, latest: a.latest_version, published: a.published_version, languages: a.config.languages, defaultLanguage: a.config.defaultLanguage, providers: Object.fromEntries(KINDS.map((k) => [k, a[k] || w.settings.providers[k] || ""])) })),
      leads: leads.slice(0, 100).map((l) => ({ id: l.id, name: l.name })),
      recent: (await s.all("SELECT v.*,a.name AS agent_name FROM voice_sessions v JOIN voice_agents a ON a.id=v.agent_id WHERE v.workspace_id=? AND v.status IN ('ended','failed') AND (v.created_by=? OR v.saved) ORDER BY v.created_at DESC LIMIT 20", ws, c.email)).map(view),
    };
  },
  async session_start(c) {
    const { s, w, ws, ctx, now, env } = c;
    const d = z.object({ agent: id, version: z.number().int().min(1).optional(), language: z.enum(LANGUAGES), stt: optional, llm: optional, tts: optional, lead: optional }).parse(c.x.data);
    check(env.MEDIA_AVAILABLE, "Live conversations need the dedicated CRM server; this address runs on serverless hosting.");
    check(w.settings.enabled && w.settings.ai.playground, "The live playground is switched off for this workspace.");
    const row = await s.one("SELECT status FROM voice_agents WHERE id=? AND workspace_id=?", d.agent, ws);
    check(row && row.status !== "archived", "Choose an active agent.");
    if (d.version) check(await s.one("SELECT 1 AS x FROM voice_agent_versions WHERE agent_id=? AND version=?", d.agent, d.version), "Version not found.");
    const latest = await s.one("SELECT latest_version FROM voice_agents WHERE id=?", d.agent), agent = await ctx.agent(d.agent, ws, d.version || latest.latest_version);
    check(agent.config.languages.includes(d.language), "This agent does not speak that language.");
    let lead = null;
    if (d.lead) {
      lead = await c.crm.find(d.lead);
      // Real customers' details never enter a test conversation.
      check(lead?.kind === "lead" && lead.demo === true && workspaceOf(lead) === ws && c.gate.visible(lead), "Choose a fictional lead. Real customers are never used in tests.");
    }
    const engine = await engineStatus(env);
    check(engine.state === "ready", engine.message);
    const { ready, missing } = await aiFor(ctx, w, agent, { stt: d.stt, llm: d.llm, tts: d.tts });
    check(!missing.length, "Not configured: " + missing.map((k) => AI_KINDS[k].toLowerCase()).join(", ") + ". Add and switch on a connection that supports live conversation.");
    for (const [kind, p] of Object.entries(ready)) {
      check(!p.adapter.languages || p.adapter.languages.includes(LANGUAGE_CODES[d.language]), p.row.name + " does not support " + d.language + ".");
      check(!p.row.type.startsWith("engine_") || engine.installed[kind + ":" + p.row.type], p.row.name + ": its model files are not installed on the voice engine.");
    }
    const over = await aiBlock(ctx, w, agent, ready, agent.config.limits.minutes, now);
    check(!over, over);
    const key = token(), row2 = { id: uid("vt"), workspace_id: ws, agent_id: agent.id, agent_version: agent.version, lead_id: lead?.id || null, status: "waiting", token_hash: digest(key), token_expires_at: now + 60000, language: d.language, providers: Object.fromEntries(Object.entries(ready).map(([k, p]) => [k, { id: p.row.id, name: p.row.name, type: p.row.type, fallback: !!p.fallback }])), created_by: c.email, created_at: now, expires_at: now + UNSAVED };
    await s.tx(async () => {
      await s.lock(ws);
      check(!(await s.one("SELECT id FROM voice_sessions WHERE workspace_id=? AND created_by=? AND (status='active' OR (status='waiting' AND token_expires_at>?))", ws, c.email, now)), "You already have a conversation open. End it first.");
      await s.insert("voice_sessions", row2);
      await c.audit("Started playground conversation", agent.name, { session: row2.id, providers: Object.values(row2.providers).map((p) => p.name) });
    });
    return { id: row2.id, token: key, path: "/api/media/session", rateIn: 16000, rateOut: 24000, version: agent.version, providers: row2.providers, seconds: agent.config.limits.minutes * 60 };
  },
  async session_get(c) {
    const r = await mine(c);
    return { facts: await factsOf(c.s, c.ws, r.id), session: { ...view(r), turns: r.turns, summary: r.summary, metrics: r.metrics }, actions: (await c.s.all("SELECT name,arguments,result,ok,applied,at FROM voice_tool_calls WHERE conversation=? AND workspace_id=? ORDER BY at,id LIMIT 100", r.id, c.ws)), usage: await usageOf(c.s, r.id) };
  },
  async session_save(c) {
    const r = await mine(c), note = z.string().trim().max(1000).default("").parse(c.x.note);
    check(["ended", "failed"].includes(r.status), "End the conversation first.");
    await c.s.run("UPDATE voice_sessions SET saved=true,review_note=?,expires_at=? WHERE id=?", note, c.now + c.w.settings.recording.transcriptDays * 24 * HOUR, r.id);
    await c.audit("Saved playground conversation", r.id);
    return { ok: true };
  },
  async session_delete(c) {
    const r = await mine(c);
    check(r.created_by === c.email || c.gate.voice("settings"), "Only the person who ran this test can delete it.");
    check(["ended", "failed"].includes(r.status), "End the conversation first.");
    await c.s.run("DELETE FROM voice_facts WHERE conversation=?", r.id);
    await c.s.run("DELETE FROM voice_tests WHERE conversation=?", r.id);
    await c.s.run("DELETE FROM voice_sessions WHERE id=?", r.id);
    await c.audit("Deleted playground conversation", r.id);
    return { ok: true };
  },
};
export const usageOf = async (s, conversation) => (await s.all("SELECT u.kind,u.seconds_n,u.characters_n,u.tokens_in_n,u.tokens_out_n,u.cost_milli_n,u.cost_source,p.name FROM voice_ai_usage u JOIN voice_providers p ON p.id=u.provider_id WHERE u.conversation=? ORDER BY u.kind", conversation)).map((u) => ({ kind: u.kind, name: u.name, seconds: Math.round(Number(u.seconds_n)), characters: u.characters_n, tokensIn: u.tokens_in_n, tokensOut: u.tokens_out_n, costMinor: Number(u.cost_milli_n) / 1000, source: u.cost_source }));

/** `actor` is the signed-in person, checked by http.mjs from the cookie and the page's own address. */
export async function handleSession(env, actor, req, socket, head) {
  const ctx = context(env), { s } = ctx;
  let ws = accept(req, socket, head);
  if (!ws) return;
  const send = (m) => ws.open && ws.send(JSON.stringify(m));
  const refuse = (message) => {
    send({ type: "state", state: "failed", message });
    ws.close();
  };
  const first = await new Promise((ok) => {
    const late = setTimeout(() => ok(null), 10000);
    ws.onmessage = (m) => (clearTimeout(late), ok(m));
    ws.onclose = () => (clearTimeout(late), ok(null));
  });
  let hello;
  try {
    hello = z.object({ type: z.enum(["start", "resume"]), id, token: z.string().min(20).max(100) }).parse(JSON.parse(first));
  } catch {
    return refuse("This conversation could not be opened. Start it again.");
  }
  if (hello.type === "resume") {
    const t = talks.get(hello.id);
    if (!t || t.actor !== actor.email || !t.resume || t.resume !== digest(hello.token)) return refuse("The conversation has already ended.");
    return t.attach(ws);
  }
  // Used once, by the person it was made for, within a minute.
  const row = await s.one("UPDATE voice_sessions SET token_hash=NULL,status='active',started_at=? WHERE id=? AND token_hash=? AND status='waiting' AND token_expires_at>? AND created_by=? RETURNING *", Date.now(), hello.id, digest(hello.token), Date.now(), actor.email);
  if (!row) return refuse("This conversation could not be opened. Start it again.");
  const w = await ctx.workspace(row.workspace_id), agent = await ctx.agent(row.agent_id, w.id, row.agent_version), lead = row.lead_id ? await ctx.crm.find(row.lead_id) : null;
  const began = Date.now();
  let talk = null, bytes = 0, end = null, lost = null, last = null;
  try {
    // Checked again: a connection may have been switched off since the token was made.
    const { ready, missing } = await aiFor(ctx, w, agent, Object.fromEntries(Object.entries(row.providers).map(([k, p]) => [k, p.id])));
    check(!missing.length && w.settings.ai.playground, "A connection was switched off. Choose another one.");
    talk = await converse(ctx, { w, agent, lead, conversation: row.id, phone: lead ? leadPhone(lead) : "", language: row.language, ready, emit: (m) => { if (m.type === "state") last = m; send(m); }, play: (pcm) => ws.open && ws.send(pcm), clear: () => send({ type: "clear" }) });
    const entry = { workspace: w.id, stop: talk.stop, actor: actor.email, resume: "" };
    talks.set(row.id, entry);
    entry.attach = (next) => {
      const old = ws, key = token();
      clearTimeout(lost);
      ws = next;
      if (old !== next) old.close();
      entry.resume = digest(key);
      next.onclose = () => { if (ws === next && !end) lost = setTimeout(() => talk.stop("listener left"), WAIT); };
      next.onmessage = hear;
      send({ type: "session", resume: key });
      if (last) send(last);
      if (!next.open) next.onclose();
    };
    const hear = (m) => {
      if (typeof m !== "string") {
        bytes += m.length;
        // Speech is 32 kB a second; anything far above that is not a microphone.
        if (bytes > 320000 + (Date.now() - began) * 64) return ws.close();
        return talk.audio(m);
      }
      if (m.length < 1000 && m.includes('"stop"')) talk.stop();
    };
    entry.attach(ws);
    end = await talk.done;
    const good = !/^(engine unavailable|connection lost|The voice engine|The model|.*failed)/.test(end.reason);
    await s.run("UPDATE voice_sessions SET status=?,turns=?,summary=?,metrics=?,outcome=?,end_reason=?,seconds=?,ended_at=? WHERE id=?", good ? "ended" : "failed", JSON.stringify(end.result.turns), JSON.stringify(end.result.summary), JSON.stringify(end.metrics), end.result.outcome, end.reason.slice(0, 300), end.seconds, Date.now(), row.id);
    await saveFacts(ctx, { w, conversation: row.id, lead: row.lead_id, kept: end.result, now: Date.now(), services: agent.config.business?.services });
    await recordAi(ctx, { w, agent, conversation: row.id, mode: "playground", ready, usage: end.metrics.usage, now: Date.now() });
    send(good ? { type: "ended", reason: end.reason, outcome: end.result.outcome } : { type: "state", state: "failed", message: end.reason });
  } catch (e) {
    if (!e.safe) console.error("Playground conversation failed", { session: row.id, message: e.message });
    talk?.stop("failed");
    await s.run("UPDATE voice_sessions SET status='failed',end_reason=?,ended_at=? WHERE id=? AND status='active'", (e.safe ? e.message : "Internal error").slice(0, 300), Date.now(), row.id);
    send({ type: "state", state: "failed", message: e.safe ? e.message : "The conversation stopped because of a fault. Try again." });
  } finally {
    clearTimeout(lost);
    talks.delete(row.id);
    ws.close();
  }
}
/** Closes conversations left open by a restart and removes ones nobody kept. */
export async function tidySessions(ctx, now) {
  await ctx.s.run("UPDATE voice_sessions SET status='failed',end_reason='The server restarted',ended_at=? WHERE status='active' AND started_at<?", now, now - 35 * 60000);
  await ctx.s.run("DELETE FROM voice_facts WHERE conversation IN (SELECT id FROM voice_sessions WHERE expires_at<?)", now);
  await ctx.s.run("DELETE FROM voice_tool_calls WHERE conversation IN (SELECT id FROM voice_sessions WHERE expires_at<?)", now);
  // The figures of a test stay; the words go with the conversation.
  await ctx.s.run("UPDATE voice_tests SET lines='[]'::jsonb WHERE conversation IN (SELECT id FROM voice_sessions WHERE expires_at<?)", now);
  return ctx.s.run("DELETE FROM voice_sessions WHERE expires_at<? OR (status='waiting' AND token_expires_at<?)", now, now - HOUR);
}
