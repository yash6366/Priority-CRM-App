// Tests by people, the owner's view of the local AI, and the checklist for a first telephone call.
import { z } from "zod";
import { check, phone as normal } from "../meta.mjs";
import { ACCEPTANCE, CALL_CHECKS, KANNADA, RATINGS, REGIONS, SCENARIOS, compare, figures, judge } from "../../app/voice-acceptance.mjs";
import { FIELDS } from "./evidence.mjs";
import { factsOf } from "./calls.mjs";
import { phonePassed, testView as view, testsOf } from "./gates.mjs";
import { engineStatus, talking } from "./sessions.mjs";
import { uid } from "./store.mjs";

const id = z.string().regex(/^[a-zA-Z0-9_-]{1,100}$/), count = z.number().int().min(0).max(100);
/** Asks the manager of the local AI, a separate program on the same computer. Never throws. */
async function manager(env, method, path) {
  const link = env.VOICE_ENGINE;
  if (!link?.service) return { state: "none", message: "The local AI is not managed from this CRM. It is set up only when the voice engine runs on the same computer." };
  try {
    const r = await fetch(link.service + path, { method, headers: { Authorization: "Bearer " + link.token }, signal: AbortSignal.timeout(5000), redirect: "error" }), body = await r.json();
    return r.ok ? { state: "ok", ...body } : { state: "failed", message: r.status === 401 ? "The manager refused this CRM. Check that both use the same token." : body.error || "The manager answered with an error." };
  } catch {
    return { state: "away", message: "The manager of the local AI is not running. The rest of the CRM works without it. Start it on the computer that runs the models." };
  }
}

export const acceptanceHandlers = {
  /* ---------------------------------------------------- the local AI */
  async service_get(c) {
    const m = await manager(c.env, "GET", "/status"), engine = await engineStatus(c.env);
    return { manager: { state: m.state, message: m.message || "" }, engine: { state: engine.state, message: engine.message, active: engine.active || 0, limit: engine.limit || 0 }, on: !!m.on, parts: m.parts || [], models: m.models || {}, resources: m.resources || null, events: (m.events || []).slice().reverse() };
  },
  async service_do(c) {
    const d = z.object({ what: z.enum(["on", "off", "restart"]), name: z.enum(["llm", "embed", "speech"]).optional(), sure: z.boolean().default(false) }).parse(c.x.data);
    check(d.what !== "restart" || d.name, "Choose what to restart.");
    const busy = talking(c.ws) + ((await engineStatus(c.env)).active || 0);
    check(d.what === "on" || d.sure || !busy, "A conversation is running and would be cut off. Wait for it to end, or confirm that it may stop.");
    const r = await manager(c.env, "POST", "/" + d.what + (d.what === "restart" ? "?name=" + d.name : ""));
    check(r.state === "ok", r.message);
    await c.audit({ on: "Started the local AI", off: "Stopped the local AI", restart: "Restarted part of the local AI" }[d.what], d.name || "all");
    return { ok: true };
  },
  /* ---------------------------------------------------- tests by people */
  async tests_get(c) {
    const all = await testsOf(c.s, c.ws), mic = all.filter((t) => t.way === "microphone"), people = mic.filter((t) => t.speaker === "human");
    return {
      judged: judge(all), limits: ACCEPTANCE, groups: { native: figures(people.filter((t) => t.native)), others: figures(people.filter((t) => !t.native)), simulated: figures(mic.filter((t) => t.speaker === "simulated")) },
      scenarios: Object.keys(SCENARIOS).map((k) => { const list = people.filter((t) => t.native && t.scenario === k); return { key: k, ...figures(list) }; }),
      tests: all.map((t) => ({ ...t, lines: c.gate.voice("transcripts") || t.by === c.email ? t.lines : [] })),
    };
  },
  async test_save(c) {
    const d = z.object({
      id, speaker: z.enum(["human", "simulated"]), native: z.boolean(), tester: z.string().trim().min(1, "Enter your name or initials.").max(60), region: z.union([z.literal(""), z.enum(REGIONS)]).default(""), scenario: z.enum(Object.keys(SCENARIOS)),
      lines: z.array(z.object({ turn: z.number().int().min(1).max(1000), said: z.string().trim().max(500) })).max(200), unheard: count.default(0),
      fields: z.partialRecord(z.enum(FIELDS), z.enum(["right", "wrong", "missing"])).default({}), invented: z.boolean(), ratings: z.object(Object.fromEntries(Object.keys(RATINGS).map((k) => [k, z.number().int().min(1).max(5)]))), note: z.string().trim().max(1000).default(""),
    }).parse(c.x.data);
    const r = await c.s.one("SELECT * FROM voice_sessions WHERE id=? AND workspace_id=?", d.id, c.ws);
    check(r && r.created_by === c.email, "Only the person who ran this conversation can report on it.");
    check(["ended", "failed"].includes(r.status), "End the conversation first.");
    check(d.speaker === "human" || !d.native, "A simulated caller cannot be a native speaker.");
    const heard = r.turns.map((t, i) => [i + 1, t]).filter(([, t]) => t.who === "customer");
    check(heard.length || d.unheard, "Nothing was said in this conversation, so there is nothing to report.");
    const said = new Map(d.lines.map((l) => [l.turn, l.said]));
    check(heard.every(([n]) => said.has(n)), "Check every line you said before saving.");
    const lines = heard.map(([turn, t]) => ({ turn, heard: t.text, said: said.get(turn), ...(t.likely ? { likely: t.likely.map((l) => l.name) } : {}) })), sums = lines.map((l) => compare(l.said, l.heard)), sum = (k) => sums.reduce((n, x) => n + x[k], 0);
    const saved = new Set((await factsOf(c.s, c.ws, r.id)).filter((f) => !f.suggested).map((f) => f.field));
    // A detail that was saved must be judged, and one that was not saved can only be missing.
    for (const f of saved) check(["right", "wrong"].includes(d.fields[f]), "Mark each saved detail as right or wrong.");
    for (const [f, v] of Object.entries(d.fields)) check(saved.has(f) || v === "missing", "Only a saved detail can be right or wrong.");
    const row = [c.ws, r.id, "microphone", d.speaker, d.native, d.tester, d.region, d.scenario, r.language, sum("words"), sum("wordErrors"), sum("letters"), sum("letterErrors"), d.unheard, JSON.stringify(d.fields), d.invented, JSON.stringify(d.ratings), Number(r.metrics?.medianReplyMs) || 0, JSON.stringify(lines), JSON.stringify({ version: r.agent_version, providers: Object.fromEntries(Object.entries(r.providers).map(([k, p]) => [k, p.name])) }), d.note, c.email, c.now, c.now];
    await c.s.run(`INSERT INTO voice_tests(id,workspace_id,conversation,way,speaker,native,tester,region,scenario,language,words,word_errors,letters,letter_errors,unheard,fields,invented,ratings,reply_ms,lines,setup,note,created_by,created_at,updated_at) VALUES(${Array(25).fill("?").join(",")})
      ON CONFLICT (conversation) DO UPDATE SET speaker=excluded.speaker,native=excluded.native,tester=excluded.tester,region=excluded.region,scenario=excluded.scenario,words=excluded.words,word_errors=excluded.word_errors,letters=excluded.letters,letter_errors=excluded.letter_errors,unheard=excluded.unheard,fields=excluded.fields,invented=excluded.invented,ratings=excluded.ratings,lines=excluded.lines,note=excluded.note,updated_at=excluded.updated_at`, uid("vr"), ...row);
    // The conversation is kept, so that the result can be looked into later.
    await c.s.run("UPDATE voice_sessions SET saved=true,expires_at=? WHERE id=?", c.now + c.w.settings.recording.transcriptDays * 86400000, r.id);
    await c.audit("Reported a test conversation", r.id, { scenario: d.scenario, speaker: d.speaker, native: d.native });
    return { ok: true, ...figures([view({ ...Object.fromEntries("workspace_id,conversation,way,speaker,native,tester,region,scenario,language,words,word_errors,letters,letter_errors,unheard".split(",").map((k, i) => [k, row[i]])), fields: d.fields, invented: d.invented, ratings: d.ratings, reply_ms: row[17] })]) };
  },
  /* ---------------------------------------------------- a first telephone call */
  async testcall_get(c) {
    const { s, w, ws } = c, all = await testsOf(s, ws), judged = judge(all), engine = await engineStatus(c.env), blocks = await c.liveBlocks();
    const calls = (await s.all("SELECT id,status,seconds,started_at,provider_type,direction FROM voice_calls WHERE workspace_id=? AND mode='live' ORDER BY started_at DESC LIMIT 10", ws)).map((r) => ({ id: r.id, status: r.status, seconds: r.seconds, at: r.started_at, provider: r.provider_type, direction: r.direction }));
    const phone = all.filter((t) => t.way === "telephone"), kannada = KANNADA.filter((l) => w.settings.languages[l]?.tested);
    const steps = [
      { text: "Native Kannada speakers accepted the agent by microphone", ok: judged.ok, detail: judged.ok ? "" : judged.list.filter((x) => !x.ok).length + " of " + judged.list.length + " conditions are open. See the Native speakers section." },
      { text: "The local AI is ready", ok: engine.state === "ready", detail: engine.message },
      { text: "Kannada is marked as tested for calls", ok: kannada.length > 0, detail: kannada.length ? "" : "Settings, Languages. This opens after the first step." },
      { text: "Everything needed for real calls is in place, and the owner approved it", ok: !blocks.length, detail: blocks.join(" ") },
      { text: "The test telephone is set", ok: !!w.settings.live.testPhone, detail: w.settings.live.testPhone ? "Number ending in " + w.settings.live.testPhone.slice(-4) + ". Until the test has passed, no other number can be called." : "Enter it below, after its owner has agreed." },
      { text: "Automatic calling is off", ok: !w.settings.auto.enabled, detail: w.settings.auto.enabled ? "Switch it off for the first call, so that only the one call you start is made." : "" },
    ];
    return { steps, ready: steps.every((x) => x.ok), calls, done: phone, passed: phonePassed(all), testPhone: w.settings.live.testPhone ? w.settings.live.testPhone.slice(-4) : "", approver: c.owner || c.role === "Business Owner" };
  },
  /** The one telephone that may be called before the test has passed. */
  async testcall_phone(c) {
    const d = z.object({ phone: z.string().trim().max(30), agreed: z.boolean() }).parse(c.x.data), phone = d.phone ? normal(d.phone) : "";
    check(!phone || /^\d{8,15}$/.test(phone), "Enter a complete telephone number.");
    check(!phone || d.agreed, "The owner of this telephone has to agree first.");
    check(await c.s.run("UPDATE voice_workspaces SET settings=jsonb_set(settings,'{live}',coalesce(settings->'live','{}'::jsonb)||jsonb_build_object('testPhone',?::text)),rev=rev+1,updated_at=? WHERE id=?", phone, c.now, c.ws), "Workspace not found.");
    await c.audit(phone ? "Set the test telephone" : "Removed the test telephone", phone.slice(-4), { agreed: d.agreed });
    return { ok: true };
  },
  async testcall_save(c) {
    const d = z.object({ id, tester: z.string().trim().min(1, "Enter who took the call.").max(60), checks: z.object(Object.fromEntries(Object.keys(CALL_CHECKS).map((k) => [k, z.enum(["yes", "no", "not tried"])]))), note: z.string().trim().max(1000).default("") }).parse(c.x.data);
    const r = await c.s.one("SELECT * FROM voice_calls WHERE id=? AND workspace_id=? AND mode='live'", d.id, c.ws);
    check(r, "Choose a real call.");
    check(r.ended_at, "Wait until the call has ended.");
    await c.s.run("INSERT INTO voice_tests(id,workspace_id,conversation,way,speaker,tester,scenario,language,checks,note,created_by,created_at,updated_at) VALUES(?,?,?,'telephone','human',?,'call',?,?,?,?,?,?) ON CONFLICT (conversation) DO UPDATE SET tester=excluded.tester,checks=excluded.checks,note=excluded.note,updated_at=excluded.updated_at", uid("vr"), c.ws, r.id, d.tester, r.language || "", JSON.stringify(d.checks), d.note, c.email, c.now, c.now);
    await c.audit("Recorded a test call", r.id, { passed: Object.values(d.checks).every((v) => v === "yes") });
    return { ok: true };
  },
};
