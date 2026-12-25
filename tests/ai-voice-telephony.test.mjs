// Live calling paths against mocked providers. Nothing here reaches a real network or phone.
import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { backend } from "./support/fixture.mjs";
import { consent, enableVoice, hmac, lead, ok, publishedAgent, workingTime } from "./support/voice.mjs";
import { reconcile, runQueue } from "../server/aivoice/calls.mjs";
import { adapters, catalogue, twilioSignature } from "../server/aivoice/telephony.mjs";
import { safeUrl } from "../server/aivoice/net.mjs";

const refused = (r, pattern) => { assert.equal(r.code, 400, JSON.stringify(r.body)); assert.match(r.body.error, pattern); };
// No DNS or network: this invented host is allow-listed and answered by the mocks.
process.env.CRM_VOICE_PRIVATE_HOSTS = "speech.example.com,pbx.example.com";
const SID = "AC" + "a".repeat(32);
const now = workingTime();
/** Replaces fetch with a scripted provider and records every request. */
function providers(t) {
  const seen = [], real = globalThis.fetch, state = { exotel: "ok", twilio: "ok", lookup: null, n: 0 };
  const json = (v, status = 200) => new Response(JSON.stringify(v), { status });
  globalThis.fetch = async (url, o = {}) => {
    url = String(url);
    const name = /exotel/.test(url) ? "exotel" : /twilio/.test(url) ? "twilio" : "other", place = o.method === "POST" && /Calls\/connect|\/Calls\.json$/.test(url);
    seen.push({ name, url, place, body: String(o.body || "") });
    if (state[name] === "down") throw Object.assign(new TypeError("fetch failed"), { cause: { code: "ECONNREFUSED" } });
    if (state[name] === "timeout") throw new DOMException("timed out", "TimeoutError");
    if (state[name] === "denied") return json({}, 401);
    if (name === "exotel") return place ? json({ Call: { Sid: "exo" + String(++state.n).padStart(10, "0") } }) : /Balance/.test(url) ? json({ Balance: {} }) : json({ Call: state.lookup });
    if (name === "twilio") return place ? json({ sid: "CA" + String(++state.n).padStart(32, "0") }) : json({ status: "active" });
    if (url.includes("/ari/channels/pv-")) return json({}, state.channel === "gone" ? 404 : 200);
    if (url.startsWith("https://pbx.example.com/ari/")) { const id = new URL(url).searchParams.get("channelId"); return json(id ? { id } : { system: { version: "22.6.0" } }); }
    throw Error("Unexpected request to " + url);
  };
  t.after(() => { globalThis.fetch = real; });
  return { seen, state, placed: (name) => seen.filter((r) => r.place && (!name || r.name === name)) };
}
/** Everything the owner must do before a real call, with approval of each paid provider. */
async function liveSetup(t, types = ["exotel"]) {
  const b = await backend(t, { external: true, dedicated: true }), { owner } = b, mock = providers(t);
  await enableVoice(owner);
  const agent = await publishedAgent(owner);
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
  ok(await owner.voice("language_check", { rev: await rev(), data: { language: "English", enabled: true, tested: true, evidence: "Test fixture: mocked speech services only" } }));
  ok(await owner.voice("live_approve", { rev: await rev(), data: { compliance: { registration: true, callerId: true, consent: true, hours: true }, confirm: "APPROVE REAL CALLS", note: "Automated test with mocks" } }));
  const person = async (id, phone) => { ok(await owner.crm({ op: "save", data: lead(id, phone) })); ok(await consent(owner, id)); };
  const place = (id, nonce = id) => owner.voice("call_place", { data: { lead: id, agent, mode: "live", nonce, confirm: "PLACE REAL CALL" } });
  const run = async (x = {}) => runQueue(await b.env(), { now, ...x });
  const calls = async () => ok(await owner.voice("calls")).calls;
  const queue = async () => (await b.storage.DB.prepare("SELECT * FROM voice_call_queue ORDER BY created_at,id").all()).results;
  return { ...b, mock, agent, ids, rev, person, place, run, calls, queue };
}
const hook = (port, path, { method = "POST", body = "", headers = {} } = {}) =>
  new Promise((done, bad) => { const q = http.request({ hostname: "127.0.0.1", port, path, method, headers: { host: "crm.test", "content-type": "application/x-www-form-urlencoded", ...headers } }, async (res) => { let s = ""; for await (const v of res) s += v; done({ code: res.statusCode, body: s }); }); q.on("error", bad); q.end(body); });
const addresses = async (s, id) => { const p = ok(await s.owner.voice("integrations")).providers.find((v) => v.id === id); return new URL(p.hooks["Status address"]).pathname; };

test("every provider declares its abilities; Android SIM and simulation never claim live AI calls", () => {
  const all = Object.fromEntries(catalogue().map((c) => [c.type, c]));
  assert.deepEqual(Object.keys(all).sort(), ["android_sim", "asterisk", "exotel", "freeswitch", "plivo", "simulation", "sip", "twilio"]);
  assert.equal(all.android_sim.capabilities.conversation, false);
  assert.equal(all.android_sim.capabilities.outbound, false);
  assert.equal(all.exotel.capabilities.transfer, false);
  assert.ok(all.exotel.capabilities.notes.transfer);
  assert.ok(adapters.exotel.ready({ streaming: false }));
});

test("real calls stay blocked until every requirement is met", async (t) => {
  const { owner, port } = await backend(t, { external: true, dedicated: true });
  const mock = providers(t);
  await enableVoice(owner);
  const agent = await publishedAgent(owner);
  ok(await owner.crm({ op: "save", data: lead("x", "+919800000001") }));
  ok(await consent(owner, "x"));
  refused(await owner.voice("call_place", { data: { lead: "x", agent, mode: "live", nonce: "1", confirm: "PLACE REAL CALL" } }), /not approved|checklist/);
  const { id } = ok(await owner.voice("campaign_save", { data: { name: "Live", agent, mode: "live", config: {} } }));
  ok(await owner.voice("campaign_add", { id, leads: ["x"] }));
  const { campaign } = ok(await owner.voice("campaign_get", { id }));
  refused(await owner.voice("campaign_action", { id, do: "start", rev: campaign.rev, confirm: "START REAL CALLS" }), /not approved|checklist/);
  const p = ok(await owner.voice("provider_save", { data: { kind: "telephony", type: "exotel", name: "E", settings: { sid: "a", region: "Mumbai", flow: "1", key: "k", token: "secret-token-value" } } })).id;
  refused(await owner.voice("provider_approve", { id: p, confirm: true, spendLimitMinor: 0 }), /cost per minute/);
  mock.state.exotel = "denied";
  assert.equal(ok(await owner.voice("provider_test", { id: p })).ok, false);
  const view = JSON.stringify(ok(await owner.voice("integrations")));
  assert.ok(!view.includes("secret-token-value"), "credentials never return to the browser");
  assert.equal(mock.placed().length, 0);
  void port;
});

test("Exotel: outbound call, unsigned callback confirmed by lookup, one result, CRM updated", async (t) => {
  const s = await liveSetup(t), { mock, port } = s;
  await s.person("p1", "+919800000001");
  refused(await s.owner.voice("call_place", { data: { lead: "p1", agent: s.agent, mode: "live", nonce: "z" } }), /Confirm/);
  ok(await s.place("p1"));
  refused(await s.place("p1", "again"), /already waiting/);
  await s.run();
  await s.run();
  assert.equal(mock.placed("exotel").length, 1);
  const sent = new URLSearchParams(mock.placed()[0].body);
  assert.equal(sent.get("From"), "+919800000001");
  const [c] = await s.calls();
  assert.deepEqual([c.status, c.mode], ["ringing", "live"]);
  const path = await addresses(s, s.ids.exotel), sid = "exo0000000001";
  const body = JSON.stringify({ CallSid: sid, EventType: "terminal", Status: "completed", CustomField: c.id, DateUpdated: "1", ConversationDuration: 500 });
  const json = { "content-type": "application/json" };
  assert.equal((await hook(port, path.slice(0, -4) + "xxxx", { body, headers: json })).code, 404);
  // Forged end: Exotel says the call is still running, so nothing closes.
  mock.state.lookup = { Sid: sid, Status: "in-progress" };
  assert.equal((await hook(port, path, { body, headers: json })).code, 200);
  assert.equal((await s.calls())[0].endedAt, null);
  mock.state.lookup = { Sid: sid, Status: "completed", Duration: 61, Price: "1.50" };
  for (let i = 0; i < 2; i++) await hook(port, path, { body: body.replace('"1"', '"2"'), headers: json });
  const [done] = await s.calls();
  assert.deepEqual([done.status, done.seconds, done.costMinor], ["completed", 61, 150]);
  assert.equal(ok(await s.owner.voice("billing")).months[0].calls, 1);
});

test("an unclear answer from the provider is never redialled", async (t) => {
  const s = await liveSetup(t, ["exotel", "twilio"]);
  ok(await s.owner.voice("workspace_settings", { rev: await s.rev(), data: { fallbacks: [s.ids.twilio] } }));
  await s.person("p1", "+919800000001");
  ok(await s.place("p1"));
  s.mock.state.exotel = "timeout";
  await s.run();
  s.mock.state.exotel = "ok";
  for (let i = 0; i < 3; i++) await s.run({ now: now + 3600000 * i });
  assert.equal(s.mock.placed().length, 1, "no retry and no fallback after an uncertain result");
  const [q] = await s.queue();
  assert.equal(q.state, "check");
  ok(await s.owner.voice("queue_resolve", { id: q.id, result: "not_placed" }));
  assert.equal((await s.queue())[0].state, "done");
});

test("a definite failure moves to an approved fallback only", async (t) => {
  const s = await liveSetup(t, ["exotel", "twilio"]);
  await s.person("p1", "+919800000001");
  ok(await s.place("p1"));
  s.mock.state.exotel = "down";
  await s.run();
  assert.equal(s.mock.placed("twilio").length, 0, "Twilio is enabled but was not listed as a fallback");
  assert.equal((await s.queue())[0].state, "suspended");
  ok(await s.owner.voice("workspace_settings", { rev: await s.rev(), data: { fallbacks: [s.ids.twilio] } }));
  ok(await s.owner.voice("queue_resume"));
  await s.run();
  assert.equal(s.mock.placed("twilio").length, 1);
  const calls = await s.calls();
  assert.equal(calls.filter((c) => c.status === "ringing").length, 1);
});

test("spending limits stop new calls before they are placed", async (t) => {
  const s = await liveSetup(t);
  ok(await s.owner.voice("provider_approve", { id: s.ids.exotel, spendLimitMinor: 900, confirm: true })); // One 5-minute call at 100 a minute.
  await s.person("p1", "+919800000001");
  await s.person("p2", "+919800000002");
  ok(await s.place("p1"));
  ok(await s.place("p2"));
  await s.run();
  assert.equal(s.mock.placed().length, 1);
  assert.match((await s.queue()).find((q) => q.state === "suspended").reason, /spending limit/i);
});

test("calls wait for legal hours, and stop when consent is withdrawn", async (t) => {
  const s = await liveSetup(t);
  await s.person("p1", "+919800000001");
  ok(await s.place("p1"));
  const night = now + 13 * 3600000;
  await s.run({ now: night });
  assert.equal(s.mock.placed().length, 0);
  const [q] = await s.queue();
  assert.equal(q.state, "queued");
  assert.equal(new Date(Number(q.run_at) + 19800000).toISOString().slice(11, 16), "10:00");
  ok(await s.owner.voice("consent_withdraw", { lead: "p1", kinds: ["call"] }));
  await s.run({ now: now + 86400000 });
  assert.equal(s.mock.placed().length, 0);
});

test("disabling Exotel suspends its calls, keeps history and leaves the CRM working", async (t) => {
  const s = await liveSetup(t);
  await s.person("p1", "+919800000001");
  ok(await s.place("p1"));
  await s.run();
  await s.person("p2", "+919800000002");
  ok(await s.place("p2"));
  assert.equal(ok(await s.owner.voice("provider_disable", { id: s.ids.exotel })).suspended, 1);
  await s.run();
  assert.equal(s.mock.placed().length, 1);
  assert.equal((await s.calls()).length, 1);
  await s.person("p3", "+919800000003");
  refused(await s.place("p3"), /disabled/);
  const sim = ok(await s.owner.voice("call_place", { data: { lead: "p3", agent: s.agent, mode: "simulation", nonce: "sim" } }));
  assert.ok(sim.call, "simulation still works");
  ok(await s.owner.crm({ op: "save", data: lead("p4", "+919800000004") }));
  ok(await s.owner.voice("provider_enable", { id: s.ids.exotel }));
  ok(await s.owner.voice("queue_resume"));
  await s.run();
  assert.equal(s.mock.placed().length, 2);
});

test("the Super Admin can block a provider everywhere; another provider keeps working", async (t) => {
  const s = await liveSetup(t, ["twilio", "exotel"]);
  ok(await s.owner.voice("provider_policy", { type: "exotel", enabled: false }));
  refused(await s.owner.voice("provider_enable", { id: s.ids.exotel }), /Super Admin/);
  await s.person("p1", "+919800000001");
  ok(await s.place("p1"));
  await s.run();
  assert.deepEqual(s.mock.placed().map((r) => r.name), ["twilio"]);
  ok(await s.owner.voice("live_stop"));
  await s.person("p2", "+919800000002");
  refused(await s.place("p2"), /not approved/);
});

test("Twilio callbacks need a valid signature; a late event cannot reopen a call", async (t) => {
  const s = await liveSetup(t, ["twilio"]);
  await s.person("p1", "+919800000001");
  ok(await s.place("p1"));
  await s.run();
  const [c] = await s.calls(), path = (await addresses(s, s.ids.twilio)) + "?call=" + c.id;
  const post = (values, sign = true) => { const p = new URLSearchParams({ CallSid: "CA" + "1".padStart(32, "0"), ...values }); return hook(s.port, path, { body: p.toString(), headers: { "x-twilio-signature": sign ? twilioSignature("fake-twilio-token", "https://crm.test" + path, p) : "bad" } }); };
  assert.equal((await post({ CallStatus: "completed", CallDuration: "30" }, false)).code, 403);
  assert.equal((await post({ CallStatus: "completed", CallDuration: "30", SequenceNumber: "3" })).code, 200);
  assert.equal((await post({ CallStatus: "in-progress", SequenceNumber: "2" })).code, 200);
  const [done] = await s.calls();
  assert.deepEqual([done.status, done.seconds], ["completed", 30]);
  // A provider's callback cannot name another provider call.
  assert.equal(twilioSignature("t", "https://a", new URLSearchParams({ b: "1" })), hmac("sha1", "t", "https://ab1", "base64"));
});

test("a lost final callback is recovered from the provider's record", async (t) => {
  const s = await liveSetup(t);
  await s.person("p1", "+919800000001");
  ok(await s.place("p1"));
  await s.run();
  s.mock.state.lookup = { Sid: "exo0000000001", Status: "no-answer" };
  await reconcile(await s.env(), Date.now() + 600000);
  assert.equal((await s.calls())[0].status, "no_answer");
});

test("inbound: only authorised numbers are answered, repeats reuse the call", async (t) => {
  const s = await liveSetup(t, ["twilio"]);
  ok(await s.owner.voice("workspace_settings", { rev: await s.rev(), data: { inbound: { defaultAgent: s.agent, unanswered: "message" }, hours: { from: "00:00", to: "23:59" } } }));
  const { agent } = ok(await s.owner.voice("agent_get", { id: s.agent }));
  ok(await s.owner.voice("agent_save", { data: { id: s.agent, rev: agent.rev, name: "Asha", config: { ...agent.config, hours: { days: [0, 1, 2, 3, 4, 5, 6], from: "00:00", to: "23:59" } } } }));
  ok(await s.owner.voice("agent_publish", { id: s.agent, rev: agent.rev + 1 }));
  const path = (await addresses(s, s.ids.twilio)) + "/answer";
  const ring = (To, sid = "CA" + "9".repeat(32)) => { const p = new URLSearchParams({ CallSid: sid, From: "+919811111111", To, CallStatus: "ringing", Direction: "inbound" }); return hook(s.port, path, { body: p.toString(), headers: { "x-twilio-signature": twilioSignature("fake-twilio-token", "https://crm.test" + path, p) } }); };
  assert.match((await ring("+918000000009")).body, /<Say>/);
  assert.match((await ring("+918000000001")).body, /<Stream url="wss:/);
  assert.match((await ring("+918000000001")).body, /<Stream url="wss:/);
  const calls = await s.calls();
  assert.equal(calls.length, 1);
  assert.equal(calls[0].direction, "inbound");
});

test("Asterisk: outbound and inbound calls without any commercial provider", async (t) => {
  const s = await liveSetup(t, ["asterisk"]);
  await s.person("p1", "+919800000001");
  ok(await s.place("p1"));
  await s.run();
  const request = s.mock.seen.find((r) => /channelId=/.test(r.url)), { variables, endpoint } = JSON.parse(request.body);
  assert.equal(endpoint, "PJSIP/919800000001@main");
  assert.match(variables.PRIORITY_MEDIA_TOKEN, /^[\w-]{20,}$/);
  const path = await addresses(s, s.ids.asterisk), form = (x) => new URLSearchParams(x).toString();
  assert.equal(new URL(request.url).searchParams.get("channelId"), "pv-" + variables.PRIORITY_CALL_ID);
  // Nobody answers, so the dial plan never runs. The missing channel ends the call and frees the line.
  const later = Date.now() + 100000;
  await reconcile(await s.env(), later);
  assert.equal((await s.calls())[0].status, "ringing");
  s.mock.state.channel = "gone";
  await reconcile(await s.env(), later + 100000);
  assert.equal((await s.calls())[0].status, "no_answer");
  // Incoming: the dial plan asks who answers and receives "call,token".
  ok(await s.owner.voice("workspace_settings", { rev: await s.rev(), data: { inbound: { defaultAgent: s.agent, unanswered: "message" }, hours: { from: "00:00", to: "23:59" } } }));
  const { agent } = ok(await s.owner.voice("agent_get", { id: s.agent }));
  ok(await s.owner.voice("agent_save", { data: { id: s.agent, rev: agent.rev, name: "Asha", config: { ...agent.config, hours: { days: [0, 1, 2, 3, 4, 5, 6], from: "00:00", to: "23:59" } } } }));
  ok(await s.owner.voice("agent_publish", { id: s.agent, rev: agent.rev + 1 }));
  const ask = (to) => hook(s.port, path + "/answer", { body: form({ id: "chan-77", from: "+919811111111", to, direction: "inbound" }) });
  assert.equal((await ask("+918000000009")).body, "");
  const [id, key] = (await ask("+918000000001")).body.split(",");
  assert.equal((await s.calls()).find((c) => c.direction === "inbound").id, id);
  assert.match(key, /^[\w-]{20,}$/);
});

const allDay = { from: "00:00", to: "23:59", days: [0, 1, 2, 3, 4, 5, 6] };
async function campaign(s, leads, config = {}) {
  const { id } = ok(await s.owner.voice("campaign_save", { data: { name: "Live " + leads.join(), agent: s.agent, mode: "live", spendLimitMinor: 1000000, config } }));
  ok(await s.owner.voice("campaign_add", { id, leads }));
  const { campaign } = ok(await s.owner.voice("campaign_get", { id }));
  ok(await s.owner.voice("campaign_action", { id, do: "start", rev: campaign.rev, confirm: "START REAL CALLS" }));
  return id;
}
async function trunk(s, spendLimitMinor, approve = true) {
  const id = ok(await s.owner.voice("provider_save", { data: { kind: "telephony", type: "sip", name: "sip", settings: { trunk: "main", via: s.ids.asterisk }, maxConcurrent: 5, costPerMinuteMinor: 100 } })).id;
  ok(await s.owner.voice("number_save", { data: { provider: id, number: "+918000000002", authorised: true, note: "Fictional approval", outbound: true, inbound: true } }));
  ok(await s.owner.voice("provider_test", { id }));
  if (approve) ok(await s.owner.voice("provider_approve", { id, spendLimitMinor, confirm: true }));
  ok(await s.owner.voice("provider_enable", { id }));
  return id;
}

test("a chosen time zone cannot move calls to Indian numbers outside the legal hours", async (t) => {
  const s = await liveSetup(t);
  ok(await s.owner.voice("workspace_settings", { rev: await s.rev(), data: { hours: allDay } }));
  const { agent } = ok(await s.owner.voice("agent_get", { id: s.agent }));
  ok(await s.owner.voice("agent_save", { data: { id: s.agent, rev: agent.rev, name: agent.name, config: { ...agent.config, hours: allDay } } }));
  ok(await s.owner.voice("agent_publish", { id: s.agent, rev: agent.rev + 1 }));
  await s.person("p1", "+919800000001");
  await campaign(s, ["p1"], { timezone: "America/New_York", hours: allDay });
  const start = Math.floor(now / 86400000) * 86400000 + 86400000;
  for (let h = 0; h < 24; h++) {
    const at = start + h * 3600000, before = s.mock.placed().length;
    await s.storage.DB.prepare("UPDATE voice_call_queue SET run_at=1 WHERE state='queued'").run();
    await s.run({ now: at });
    if (s.mock.placed().length > before) {
      const ist = (h + 5.5) % 24;
      assert.ok(ist >= 10 && ist < 21, "dialled at " + ist + " IST");
    }
  }
  assert.equal(s.mock.placed().length, 1, "it is still called in a permitted hour");
});

test("pausing a campaign stops calls that were already picked up", async (t) => {
  const s = await liveSetup(t);
  for (const n of [1, 2, 3]) await s.person("p" + n, "+91980000000" + n);
  const id = await campaign(s, ["p1", "p2", "p3"], { concurrent: 5 }), mocked = globalThis.fetch;
  let paused = false;
  globalThis.fetch = async (u, o) => {
    if (!paused && /Calls\/connect/.test(String(u))) {
      paused = true;
      const { campaign } = ok(await s.owner.voice("campaign_get", { id }));
      ok(await s.owner.voice("campaign_action", { id, do: "pause", rev: campaign.rev }));
    }
    return mocked(u, o);
  };
  await s.run();
  assert.equal(s.mock.placed().length, 1);
  assert.deepEqual((await s.queue()).map((q) => q.state).sort(), ["dialing", "queued", "queued"]);
});

test("a SIP trunk's own price and limit apply to outgoing and incoming calls", async (t) => {
  const s = await liveSetup(t, ["asterisk"]), sip = await trunk(s, 600);
  const dialled = () => s.mock.seen.filter((r) => /channelId=/.test(r.url)).length;
  ok(await s.owner.voice("workspace_settings", { rev: await s.rev(), data: { providers: { telephony: sip, stt: s.ids.stt, tts: s.ids.tts, llm: "" }, inbound: { defaultAgent: s.agent, unanswered: "message" }, hours: allDay } }));
  const { agent } = ok(await s.owner.voice("agent_get", { id: s.agent }));
  ok(await s.owner.voice("agent_save", { data: { id: s.agent, rev: agent.rev, name: agent.name, config: { ...agent.config, hours: allDay } } }));
  ok(await s.owner.voice("agent_publish", { id: s.agent, rev: agent.rev + 1 }));
  for (const n of [1, 2]) { await s.person("p" + n, "+91980000000" + n); ok(await s.place("p" + n)); }
  await s.run();
  assert.equal(dialled(), 1, "one call reserves 500 of 600");
  const path = await addresses(s, s.ids.asterisk);
  const ask = async (id) => (await hook(s.port, path + "/answer", { body: new URLSearchParams({ id, from: "+919811111111", to: "+918000000002", direction: "inbound" }).toString() })).body;
  assert.equal(await ask("chan-1"), "", "over the trunk's limit");
  ok(await s.owner.voice("provider_approve", { id: sip, spendLimitMinor: 100000, confirm: true }));
  assert.notEqual(await ask("chan-2"), "");
  await s.storage.DB.prepare("UPDATE voice_providers SET approved_at=NULL WHERE id=?").bind(sip).run();
  assert.equal(await ask("chan-3"), "", "not approved");
});

test("editing a connection: price changes need approval, a rename does not, and secrets never follow a new address", async (t) => {
  const s = await liveSetup(t, ["exotel", "asterisk"].slice(0, 1)), op = await s.staff("op", { role: "Manager", access: { scope: "all", team: "", modules: {}, voice: { view: true, settings: true, knowledge: true } } });
  const get = async (id) => ok(await op.voice("integrations")).providers.find((v) => v.id === id);
  const save = async (id, x) => { const p = await get(id); return op.voice("provider_save", { data: { id, rev: p.rev, kind: p.kind, type: p.type, name: p.name, settings: p.config, maxConcurrent: 5, costPerMinuteMinor: 100, ...x } }); };
  const approved = async (id) => (await s.storage.DB.prepare("SELECT approved_at FROM voice_providers WHERE id=?").bind(id).first()).approved_at;
  ok(await save(s.ids.exotel, { name: "Renamed" }));
  assert.ok(await approved(s.ids.exotel));
  ok(await save(s.ids.exotel, { costPerMinuteMinor: 1 }));
  assert.equal(await approved(s.ids.exotel), null);
  const pbx = ok(await op.voice("provider_save", { data: { kind: "telephony", type: "asterisk", name: "pbx", settings: { url: "https://pbx.example.com", user: "crm", trunk: "main", password: "fake-password" } } })).id;
  refused(await save(pbx, { settings: { url: "https://8.8.8.8" } }), /again, because the address changed/);
  refused(await op.voice("import_priority_voice", { backup: {} }), /Only the business owner/);
  refused(await op.voice("knowledge_website", { url: "https://speech.example.com/internal" }), /could not be found|private network/);
});

test("an uncertain call that was answered is billed for its real length", async (t) => {
  const s = await liveSetup(t);
  await s.person("p1", "+919800000001");
  ok(await s.place("p1"));
  s.mock.state.exotel = "timeout";
  await s.run();
  const [q] = await s.queue();
  assert.equal((await s.owner.voice("queue_resolve", { id: q.id, result: "completed" })).code, 400);
  ok(await s.owner.voice("queue_resolve", { id: q.id, result: "completed", minutes: 2.5 }));
  const [c] = await s.calls();
  assert.deepEqual([c.status, c.seconds, c.costMinor], ["completed", 150, 300]);
});

test("signed lead sources: consent, duplicates and automatic enrolment", async (t) => {
  const { owner, port } = await backend(t);
  await enableVoice(owner);
  const agent = await publishedAgent(owner);
  const { id } = ok(await owner.voice("campaign_save", { data: { name: "Auto", agent, mode: "simulation", config: { autoEnrol: true } } }));
  const { campaign } = ok(await owner.voice("campaign_get", { id }));
  ok(await owner.voice("campaign_action", { id, do: "start", rev: campaign.rev }));
  const src = ok(await owner.voice("source_save", { data: { name: "Website", service: "Repairs", owner: "" } }));
  const path = new URL(src.address).pathname;
  const send = (body, { key = src.signingKey, at = Date.now() } = {}) => { const raw = JSON.stringify(body); return hook(port, path, { body: raw, headers: { "content-type": "application/json", "x-priority-timestamp": String(at), "x-priority-signature": hmac("sha256", key, at + "." + raw, "hex") } }); };
  const person = { id: "form-1", name: "Meera", phone: "98000 00009", callConsent: { text: "Please call me about my enquiry", at: Date.now() } };
  assert.equal((await send(person, { key: "wrong" })).code, 403);
  assert.equal((await send(person, { at: Date.now() - 900000 })).code, 403);
  assert.deepEqual(JSON.parse((await send(person)).body), { ok: true, created: true });
  assert.deepEqual(JSON.parse((await send(person)).body), { ok: true, duplicate: true });
  assert.equal(JSON.parse((await send({ ...person, id: "form-2" })).body).created, false);
  const leads = ok(await owner.voice("campaign_get", { id })).leads;
  assert.equal(leads.length, 1);
  assert.equal(ok(await owner.voice("consents", { lead: leads[0].lead })).call, true);
  // A form that arrives late cannot undo a withdrawal; a newer agreement can.
  ok(await owner.voice("consent_withdraw", { lead: leads[0].lead, kinds: ["call"], reason: "Asked on the phone" }));
  assert.equal((await send({ ...person, id: "form-3", callConsent: { ...person.callConsent, at: Date.now() - 86400000 } })).code, 200);
  assert.equal(ok(await owner.voice("consents", { lead: leads[0].lead })).call, false);
  assert.equal((await send({ ...person, id: "form-4", callConsent: { ...person.callConsent, at: Date.now() + 3600000 } })).code, 400);
  assert.equal((await hook(port, "/api/hooks/run")).code, 403);
});

test("addresses typed by users cannot reach internal services", async () => {
  for (const u of ["http://example.com", "https://127.0.0.1/", "https://[::1]/", "https://169.254.169.254/latest", "https://user:pass@example.com", "https://10.0.0.4"]) await assert.rejects(safeUrl(u), u);
  await assert.rejects(safeUrl("https://rebind.example", { resolve: async () => [{ address: "93.184.216.34" }, { address: "192.168.1.1" }] }));
});
