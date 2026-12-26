// Calls an employee makes with their own phone: the call session and the state of its recording. The sound and the
// conversation stay in call_reviews behind their own permissions; the call record only says how far things are.
import { createHash } from "node:crypto";
import { z } from "zod";
import { check } from "./meta.mjs";
import { MAX, MAX_RECORDING, audioInfo } from "./agent.mjs";
import { PHONE_STATES, RECORDING_SOURCES, RECORDING_STATES, SESSION_STATES } from "../app/recordings.mjs";
import { context } from "./aivoice/calls.mjs";

const ms = z.number().int().positive();
const sim = z.object({ slot: z.number().int().min(0).max(3), label: z.string().trim().max(60).default("") });
export const sessionSchema = z.object({
  state: z.enum(SESSION_STATES),
  number: z.string().trim().max(30).default(""),
  startedAt: ms,
  endedAt: ms.optional(),
  simWanted: sim.optional(),
  sim: sim.optional(), // What the phone's call list says was really used.
  source: z.enum(["app", "device_log", "manual"]).default("app"),
});
const phoneState = z.object({ state: z.enum(PHONE_STATES), source: z.enum(Object.keys(RECORDING_SOURCES)).optional(), reason: z.string().trim().max(200).default("") });
export const recordingSchema = phoneState;
const patchSchema = z.object({
  id: z.string(),
  session: sessionSchema.partial().optional(),
  recording: phoneState.optional(),
  outcome: z.string().trim().min(1).max(200).optional(),
  minutes: z.number().min(0).max(1440).optional(),
  note: z.string().trim().max(2500).optional(),
});
export const isOpen = (call) => call?.session?.state === "dialling" || call?.session?.state === "not_placed";
const held = (call) => call.recording && !PHONE_STATES.includes(call.recording.state);

/**
 * What the phone learned after a call began: that it ended, how long it took, which SIM was used, how far the recording
 * is. It may arrive late, twice or after somebody else attached the recording, so it only ever moves things forward.
 */
export async function updateCall({ x, find, gate, user, update, db, event, now }) {
  const p = patchSchema.parse(x.data || {});
  for (let tries = 0; ; tries++) {
    const old = await find(p.id);
    check(old?.kind === "call" && gate.can("calls", "read") && gate.inScope(old), "Call not found or outside your access.");
    check(old.loggedBy === user.userId && gate.can("calls", "create"), "Only the employee who made this call can complete it.");
    const next = { ...old };
    let finished = false;
    if (p.session && isOpen(old)) {
      // Only what the phone really sent: a default must not wipe out the dialled number or where the call came from.
      const sent = Object.fromEntries(Object.entries(p.session).filter(([k]) => k in x.data.session));
      const s = { ...old.session, ...sent, startedAt: p.session.startedAt || old.session.startedAt };
      // A future time would put the call above everything else for ever.
      s.startedAt = Math.min(now, s.startedAt);
      if (s.endedAt) s.endedAt = Math.min(now, Math.max(s.startedAt, s.endedAt));
      Object.assign(next, { session: s, created: s.startedAt });
      if (p.outcome) next.outcome = p.outcome;
      if (p.minutes !== undefined) next.minutes = p.minutes;
      if (p.note) next.note = p.note;
      finished = s.state === "ended";
    }
    if (p.recording && !held(old)) next.recording = { ...p.recording, at: now };
    if (same(old, next)) return { saved: [old] };
    const changes = [update(next), ...(finished ? event(next) : [])];
    const done = await db.batch(changes);
    if (done[0].meta.changes) return { saved: [{ ...next, rev: old.rev + 1 }], finished };
    check(tries < 3, "The record changed. Refresh and retry.");
  }
}
const same = (a, b) => JSON.stringify({ ...a, recording: { ...a.recording, at: 0 } }) === JSON.stringify({ ...b, recording: { ...b.recording, at: 0 } });

/** Shows on the call itself how far its recording is. It reaches phones and open pages like any other change. */
export const recordingState = (stmt, call, now, state, { source, reason = "" } = {}) => {
  if (!RECORDING_STATES[state]) throw Error("Unknown recording state " + state);
  return stmt("UPDATE records SET data=(data::jsonb || jsonb_build_object('recording',coalesce(data::jsonb->'recording','{}'::jsonb) || CAST(? AS jsonb)))::text,rev=rev+1,updated=? WHERE id=? AND kind='call'",
    JSON.stringify({ state, reason, at: now, ...(source ? { source } : {}) }), now, call);
};

/** Whether this business accepts a recording from this source. */
export function allowedSource(config, source) {
  const s = RECORDING_SOURCES[source];
  check(s, "Unknown kind of recording.");
  check(s.ready, s.label + " is not available yet. " + (s.needs || ""));
  check(config.enabled, "Call recordings are switched off in this business.");
  check(source !== "native_dialer" || config.nativeImport, "Importing recordings from the phone's dialer is switched off in this business.");
  check(source !== "manual" || config.manual, "Attaching recordings by hand is switched off in this business.");
}
export const shaOf = (bytes) => createHash("sha256").update(bytes).digest("hex");
const partKey = (call, sha, n) => "audio-part/" + call + "/" + sha + "/" + n;
const shaFormat = z.string().regex(/^[0-9a-f]{64}$/);

/** Parts of a large recording. Sending the same part twice changes nothing. */
export async function savePart({ x, env, stmt, all, call, business, now }) {
  const sha = shaFormat.parse(x.sha), n = z.number().int().min(0).max(63).parse(x.part);
  check(x.bytes instanceof Uint8Array && x.bytes.length > 0 && x.bytes.length <= MAX, "Send a part of up to 4 MB.");
  const others = (await all("SELECT part_n,size_n FROM recording_parts WHERE call_id=? AND sha256=?", call, sha)).filter((p) => p.part_n !== n);
  check(others.reduce((sum, p) => sum + p.size_n, x.bytes.length) <= MAX_RECORDING, "Use a recording of up to " + MAX_RECORDING / 1000000 + " MB.");
  await env.BUCKET.put(partKey(call, sha, n), x.bytes, { httpMetadata: { contentType: "application/octet-stream" } });
  await stmt("INSERT INTO recording_parts(call_id,business_id,sha256,part_n,size_n,created_at) VALUES(?,?,?,?,?,?) ON CONFLICT (call_id,sha256,part_n) DO UPDATE SET size_n=excluded.size_n,created_at=excluded.created_at", call, business, sha, n, x.bytes.length, now).run();
  return { parts: await partsOf(all, call, sha) };
}
export const partsOf = async (all, call, sha) => (await all("SELECT part_n,size_n FROM recording_parts WHERE call_id=? AND sha256=? ORDER BY part_n", call, shaFormat.parse(sha))).map((p) => ({ part: p.part_n, size: p.size_n }));
/** Joins the parts. The result must be exactly the file the phone described. */
export async function joinParts({ x, env, all, call }) {
  const sha = shaFormat.parse(x.sha), parts = await partsOf(all, call, sha);
  check(parts.length === x.parts && parts.every((p, i) => p.part === i), "Parts of the recording are missing. It is sent again from there.", "parts_missing");
  const bytes = [];
  for (const p of parts) {
    const o = await env.BUCKET.get(partKey(call, sha, p.part));
    check(o, "Parts of the recording are missing. It is sent again from there.", "parts_missing");
    bytes.push(Buffer.from(await o.arrayBuffer()));
  }
  const whole = new Uint8Array(Buffer.concat(bytes));
  if (shaOf(whole) !== sha) {
    await dropParts(env, all, call, sha);
    check(false, "The recording arrived damaged. It is sent again.", "parts_missing");
  }
  return whole;
}
export async function dropParts(env, all, call, sha) {
  for (const p of await all("DELETE FROM recording_parts WHERE call_id=? " + (sha ? "AND sha256=?" : "") + " RETURNING sha256,part_n", ...(sha ? [call, sha] : [call])))
    await env.BUCKET.delete(partKey(call, p.sha256, p.part_n)).catch(() => {});
}
/** Parts nobody came back for. */
export async function dropOldParts(env, all, now) {
  for (const p of await all("DELETE FROM recording_parts WHERE created_at<? RETURNING call_id,sha256,part_n", now - 3 * 86400000))
    await env.BUCKET.delete(partKey(p.call_id, p.sha256, p.part_n)).catch(() => {});
}
export const checkedAudio = (name, bytes) => audioInfo(name, bytes, MAX_RECORDING);

/** One customer's calls with everything this employee may see of them. */
export async function callHistory({ lead, all, gate, unpack, within }) {
  check(gate.can("calls", "read") && gate.leadInScope(lead), "This customer is outside your access.");
  const caps = gate.access.modules.calls || {};
  const calls = (await all("SELECT * FROM records WHERE kind='call' AND json_extract(data,'$.lead')=?" + within.sql + " ORDER BY updated DESC LIMIT 200", lead, ...within.values)).map(unpack).filter((c) => c.lead === lead && gate.visible(c));
  const reviews = new Map(calls.length ? (await all("SELECT call_id,data FROM call_reviews WHERE call_id IN (" + calls.map(() => "?").join(",") + ")", ...calls.map((c) => c.id))).map((r) => [r.call_id, JSON.parse(r.data)]) : []);
  return {
    calls: calls.sort((a, b) => b.created - a.created).slice(0, 100).map((c) => {
      const d = reviews.get(c.id) || {}, i = caps.aiReview ? d.insights : null;
      return {
        id: c.id, created: c.created, direction: c.direction, outcome: c.outcome, minutes: c.minutes, agent: c.agent, note: c.note, voiceCall: c.voiceCall || null,
        session: c.session || null, recording: c.recording || (d.audio ? { state: "uploaded", at: d.confirmed || 0 } : null),
        hasTranscript: !!caps.transcript && !!d.transcript,
        summary: i?.summary || (caps.aiReview ? d.brief?.summary : "") || "",
        confirmed: (i?.items || []).filter((t) => t.status === "confirmed" || t.status === "corrected").map((t) => ({ type: t.type, field: t.field, value: t.value })),
        waiting: (i?.items || []).filter((t) => t.status === "suggested" && t.type !== "quality").length,
      };
    }),
  };
}

/** How recordings stand in one business, or in all of them for the Super Admin. No conversation content. */
export async function overview({ env, all, owner, business, config }) {
  const where = business ? "AND r.business_id=?" : "", v = business ? [business] : [];
  const states = await all("SELECT r.business_id AS business,coalesce(data::jsonb->'recording'->>'state','none') AS state,count(*)::int AS n FROM records r WHERE kind='call' " + where + " GROUP BY 1,2", ...v);
  const stored = await all("SELECT r.business_id AS business,count(*)::int AS n,coalesce(sum((v.data::jsonb->'audio'->>'size')::bigint),0)::float AS bytes,min(v.updated)::float AS oldest FROM call_reviews v JOIN records r ON r.id=v.call_id WHERE v.data::jsonb->'audio'->>'key' IS NOT NULL " + where + " GROUP BY 1", ...v);
  const failed = await all("SELECT r.id,r.business_id AS business,data::jsonb->>'agent' AS agent,data::jsonb->'recording'->>'reason' AS reason,updated::float AS at FROM records r WHERE kind='call' AND data::jsonb->'recording'->>'state'='failed' " + where + " ORDER BY updated DESC LIMIT 20", ...v);
  const access = await all("SELECT actor,what,at::float AS at,business_id AS business FROM actions WHERE (what LIKE 'Listened to recording%' OR what LIKE 'Downloaded recording%' OR what LIKE 'Viewed call transcript%' OR what LIKE 'Stored recording%' OR what LIKE 'Cleared private review%') " + (business ? "AND business_id=?" : "") + " ORDER BY at DESC LIMIT 30", ...v);
  const names = Object.fromEntries((await all("SELECT id,name FROM voice_workspaces")).filter((b) => owner || b.id === business).map((b) => [b.id, b.name]));
  const policies = {};
  for (const id of business ? [business] : Object.keys(names)) policies[id] = business ? config : (await context(env).studio(id)).recording;
  return { businesses: Object.keys(policies).map((id) => ({ id, name: names[id] || id, policy: policies[id], states: Object.fromEntries(states.filter((s) => s.business === id).map((s) => [s.state, s.n])), stored: stored.find((s) => s.business === id) || { n: 0, bytes: 0, oldest: null } })), failed, access };
}
