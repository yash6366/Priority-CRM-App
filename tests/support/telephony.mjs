// A fully prepared workspace for real calls, with every provider replaced by a script. No network is used.
import assert from "node:assert/strict";
import http from "node:http";
import { backend } from "./fixture.mjs";
import { consent, enableVoice, lead, ok, publishedAgent, workingTime } from "./voice.mjs";
import { CALL_CHECKS } from "../../app/voice-acceptance.mjs";
import { runQueue } from "../../server/aivoice/calls.mjs";
// No DNS or network: this invented host is allow-listed and answered by the mocks.
process.env.CRM_VOICE_PRIVATE_HOSTS = "speech.example.com,pbx.example.com,127.0.0.1:8080";
export const SID = "AC" + "a".repeat(32);
const now = workingTime();
/** Replaces fetch with a scripted provider and records every request. */
export function providers(t) {
  const seen = [], real = globalThis.fetch, state = { exotel: "ok", twilio: "ok", lookup: null, n: 0 };
  const json = (v, status = 200) => new Response(JSON.stringify(v), { status });
  globalThis.fetch = async (url, o = {}) => {
    url = String(url);
    const name = /exotel/.test(url) ? "exotel" : /twilio/.test(url) ? "twilio" : "other", place = o.method === "POST" && /Calls\/connect|\/Calls\.json$/.test(url);
    seen.push({ name, url, place, body: String(o.body || "") });
    if (state[name] === "down") throw Object.assign(new TypeError("fetch failed"), { cause: { code: "ECONNREFUSED" } });
    if (state[name] === "timeout") throw new DOMException("timed out", "TimeoutError");
    if (state[name] === "denied") return json({}, 401);
    if (/graph\.facebook/.test(url)) return state.graph(url, o);
    if (name === "exotel" && state.answer) return state.answer(url, place) || json({});
    if (name === "exotel") return place ? json({ Call: { Sid: "exo" + String(++state.n).padStart(10, "0") } }) : /Balance/.test(url) ? json({ Balance: {} }) : json({ Call: state.lookup });
    if (name === "twilio") return place ? json({ sid: "CA" + String(++state.n).padStart(32, "0") }) : json({ status: "active" });
    if (url.includes("/ari/channels/pv-")) return json({}, state.channel === "gone" ? 404 : 200);
    if (url.startsWith("https://pbx.example.com/ari/")) { const id = new URL(url).searchParams.get("channelId"); return json(id ? { id } : { system: { version: "22.6.0" } }); }
    throw Error("Unexpected request to " + url);
  };
  t.after(() => { globalThis.fetch = real; });
  return { seen, state, placed: (name) => seen.filter((r) => r.place && (!name || r.name === name)) };
}
/** What people have to prove before a real call. Invented results, for tests only. */
export async function prove(b) {
  for (const [id, way, checks] of [["proof-mic", "microphone", {}], ["proof-phone", "telephone", Object.fromEntries(Object.keys(CALL_CHECKS).map((k) => [k, "yes"]))]])
    await b.storage.DB.prepare("INSERT INTO voice_tests(id,workspace_id,conversation,way,speaker,tester,scenario,language,checks,created_by,created_at,updated_at) VALUES(?,'main',?,?,'human','Test fixture','fixture','English',?,'fixture',1,1)").bind(id, id, way, JSON.stringify(checks)).run();
}
/** Everything the owner must do before a real call, with approval of each paid provider. */
export async function liveSetup(t, types = ["exotel"], { agent: extra, unproved = false, ...options } = {}) {
  const b = await backend(t, { external: true, dedicated: true, ...options }), { owner } = b, mock = providers(t);
  await enableVoice(owner);
  const agent = await publishedAgent(owner, "Asha", extra);
  const w0 = ok(await owner.voice("workspace_get"));
  ok(await owner.voice("workspace_limits", { rev: w0.rev, data: { limits: { agents: 10, dailyCalls: 50, concurrentCalls: 5, monthlySpendMinor: 1000000 } } }));
  const save = async (data) => ok(await owner.voice("provider_save", { data })).id;
  const speech = { url: "https://speech.example.com/v1", model: "m", voice: "v", key: "not-a-real-key" };
  const ids = { stt: await save({ kind: "stt", type: "openai_compatible", name: "STT", settings: speech }), tts: await save({ kind: "tts", type: "openai_compatible", name: "TTS", settings: speech }) };
  const settings = { exotel: { sid: "testacct", region: "Mumbai", flow: "12345", streaming: true, key: "fake-key", token: "fake-token" }, twilio: { sid: SID, token: "fake-twilio-token" }, asterisk: { url: "https://pbx.example.com", user: "crm", trunk: "main", password: "fake-password" } };
  for (const type of types) {
    ids[type] = await save({ kind: "telephony", type, name: type, settings: settings[type], maxConcurrent: 5, costPerMinuteMinor: 100 });
    ok(await owner.voice("number_save", { data: { provider: ids[type], number: "+918000000001", authorised: true, note: "Fictional approval", outbound: true, inbound: true } }));
    assert.equal(ok(await owner.voice("provider_test", { id: ids[type] })).ok, true);
  }
  for (const id of Object.values(ids)) {
    ok(await owner.voice("provider_approve", { id, spendLimitMinor: 100000, confirm: true }));
    ok(await owner.voice("provider_enable", { id }));
  }
  const rev = async () => ok(await owner.voice("workspace_get")).rev;
  ok(await owner.voice("workspace_settings", { rev: await rev(), data: { providers: { telephony: ids[types[0]], stt: ids.stt, tts: ids.tts, llm: "" } } }));
  if (!unproved) await prove(b);
  if (!unproved) ok(await owner.voice("language_check", { rev: await rev(), data: { language: "English", enabled: true, tested: true, evidence: "Test fixture: mocked speech services only" } }));
  ok(await owner.voice("live_approve", { rev: await rev(), data: { compliance: { registration: true, callerId: true, consent: true, hours: true }, confirm: "APPROVE REAL CALLS", note: "Automated test with mocks" } }));
  const person = async (id, phone) => { ok(await owner.crm({ op: "save", data: lead(id, phone) })); ok(await consent(owner, id)); };
  const place = (id, nonce = id) => owner.voice("call_place", { data: { lead: id, agent, mode: "live", nonce, confirm: "PLACE REAL CALL" } });
  const run = async (x = {}) => runQueue(await b.env(), { now, ...x });
  const calls = async () => ok(await owner.voice("calls")).calls;
  const queue = async () => (await b.storage.DB.prepare("SELECT * FROM voice_call_queue ORDER BY created_at,id").all()).results;
  /** Changes the automatic-calling settings the way the page does. */
  const auto = async (triggers = {}, extra = {}, x = {}, c = owner) => { const v = ok(await owner.voice("auto_get")); return c.voice("auto_save", { rev: v.rev, confirm: "CALL AUTOMATICALLY", data: { ...v.auto, enabled: true, ...extra, triggers: Object.fromEntries(Object.entries(v.auto.triggers).map(([k, r]) => [k, { ...r, ...triggers[k] }])) }, ...x }); };
  return { ...b, auto, mock, agent, ids, rev, person, place, run, calls, queue };
}
export const hook = (port, path, { method = "POST", body = "", headers = {} } = {}) =>
  new Promise((done, bad) => { const q = http.request({ hostname: "127.0.0.1", port, path, method, headers: { host: "crm.test", "content-type": "application/x-www-form-urlencoded", ...headers } }, async (res) => { let s = ""; for await (const v of res) s += v; done({ code: res.statusCode, body: s }); }); q.on("error", bad); q.end(body); });
export const addresses = async (s, id) => { const p = ok(await s.owner.voice("integrations")).providers.find((v) => v.id === id); return new URL(p.hooks["Status address"]).pathname; };
