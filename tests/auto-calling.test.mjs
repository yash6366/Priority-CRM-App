// Automatic calling: which events start a call, what stops it, and what happens afterwards.
// Fictional people, scripted providers and an in-memory database. Nothing is dialled.
import test from "node:test";
import assert from "node:assert/strict";
import { backend } from "./support/fixture.mjs";
import { fakeEngine } from "./support/engine.mjs";
import { connect, tone, until } from "./support/stream.mjs";
import { addresses, hook, liveSetup, providers } from "./support/telephony.mjs";
import { consent, enableVoice, hmac, lead, ok, publishedAgent } from "./support/voice.mjs";
import { runQueue } from "../server/aivoice/calls.mjs";
import { scanDue } from "../server/aivoice/auto.mjs";
import { open, start } from "../server/aivoice/engine.mjs";
import { NOTICES, LANGUAGES, defaultAgentConfig } from "../app/voice-config.mjs";

const refused = (r, pattern) => { assert.equal(r.code, 400, JSON.stringify(r.body)); assert.match(r.body.error, pattern); };
/** The next 11:30 in India: inside calling hours and always within a day. */
// The agents rest on Sunday, so the next working day is used.
const soon = () => { const d = new Date(); d.setUTCHours(6, 0, 0, 0); if (d.getTime() < Date.now() + 600000) d.setUTCDate(d.getUTCDate() + 1); if (d.getUTCDay() === 0) d.setUTCDate(d.getUTCDate() + 1); return d.getTime(); };
const MIN = 60000;

/** Simulated calling with one published agent. */
async function practice(t) {
  const b = await backend(t), { owner } = b;
  await enableVoice(owner);
  const agent = await publishedAgent(owner);
  const auto = async (triggers = {}, extra = {}, x = {}, c = owner) => {
    const v = ok(await owner.voice("auto_get"));
    return c.voice("auto_save", { rev: v.rev, data: { ...v.auto, enabled: true, ...extra, triggers: Object.fromEntries(Object.entries(v.auto.triggers).map(([k, r]) => [k, { ...r, ...triggers[k] }])) }, ...x });
  };
  const queue = async () => (await b.storage.DB.prepare("SELECT * FROM voice_call_queue ORDER BY created_at,id").all()).results.map((q) => ({ ...q, run_at: Number(q.run_at) }));
  const person = async (id, phone, demo = false) => { ok(await owner.crm({ op: "save", data: lead(id, phone) })); if (demo) await b.storage.DB.prepare("UPDATE records SET data=(data::jsonb || '{\"demo\":true}'::jsonb)::text WHERE id=?").bind(id).run(); };
  const run = async (now) => runQueue(await b.env(), { now });
  const calls = async () => ok(await owner.voice("calls")).calls;
  const task = (id, extra) => owner.crm({ op: "save", data: { kind: "task", id, title: "Follow up", due: Date.now() - MIN, done: false, lead: "", owner: "me", ...extra } });
  const record = async (id) => JSON.parse((await b.storage.DB.prepare("SELECT data FROM records WHERE id=?").bind(id).first()).data);
  return { ...b, agent, auto, queue, person, run, calls, task, record, scan: async (now = Date.now()) => scanDue(await b.env(), now) };
}

test("everything is off at first, and no event starts a call", async (t) => {
  const s = await practice(t);
  const v = ok(await s.owner.voice("auto_get"));
  assert.equal(v.auto.enabled, false);
  assert.ok(Object.values(v.auto.triggers).every((r) => !r.enabled && (!r.mode || r.mode === "simulation")));
  await s.person("a", "+919800000001");
  ok(await consent(s.owner, "a"));
  ok(await s.task("t1", { lead: "a", aiCall: true }));
  await s.scan();
  ok(await s.owner.crm({ op: "save", data: { kind: "call", id: "c1", lead: "a", outcome: "Missed", note: "", minutes: 0, direction: "Incoming" } }));
  assert.equal((await s.queue()).length, 0);
  // One switch is not enough: both the master switch and the rule are needed.
  ok(await s.auto({ new_lead: { enabled: true, agent: s.agent } }, { enabled: false }));
  await s.person("b", "+919800000002");
  ok(await consent(s.owner, "b"));
  assert.equal((await s.queue()).length, 0);
});

test("a new lead is called once, after consent and after the delay; imported lists are not", async (t) => {
  const s = await practice(t);
  refused(await s.auto({ new_lead: { enabled: true } }), /published agent/);
  ok(await s.auto({ new_lead: { enabled: true, agent: s.agent, delayMinutes: 10 } }));
  await s.person("a", "+919800000001");
  let q = await s.queue();
  assert.deepEqual([q.length, q[0].state, q[0].reason], [1, "cancelled", "No recorded consent to call."]);
  assert.equal(ok(await consent(s.owner, "a")).queued, true);
  assert.equal(ok(await consent(s.owner, "a")).queued, false, "a second consent does not add a call");
  q = (await s.queue()).filter((r) => r.state === "queued");
  assert.equal(q.length, 1);
  assert.ok(q[0].run_at >= Date.now() + 9 * MIN);
  assert.equal((await s.run(Date.now())).length, 0, "not before the delay");
  await s.run(Date.now() + 11 * MIN);
  await s.run(Date.now() + 200 * MIN);
  const calls = await s.calls();
  assert.ok(calls.length >= 1 && calls.length <= 2 && calls.every((c) => c.mode === "simulation"));
  ok(await s.owner.crm({ op: "batch", filename: "x.csv", rows: [lead("i1", "+919800000011"), lead("i2", "+919800000012")] }));
  assert.equal((await s.queue()).filter((r) => ["i1", "i2"].includes(r.lead_id)).length, 0);
  const seen = ok(await s.owner.voice("auto_get")).recent;
  assert.ok(seen.some((r) => r.reason === "No recorded consent to call." && r.trigger === "new_lead"));
});

test("switches and limits are applied again at the moment of the call", async (t) => {
  const s = await practice(t), rule = { enabled: true, agent: s.agent, delayMinutes: 0, retries: 0 };
  ok(await s.auto({ new_lead: rule }));
  const add = async (n) => { await s.person("p" + n, "+9198000001" + String(n).padStart(2, "0")); ok(await consent(s.owner, "p" + n)); };
  const row = async (n) => (await s.queue()).find((r) => r.lead_id === "p" + n && r.idempotency_key === "new_lead:p" + n);
  await add(1);
  ok(await s.auto({}, { enabled: false }));
  await s.run(Date.now());
  assert.deepEqual([(await row(1)).state, (await row(1)).reason], ["suspended", "Automatic calling is switched off."]);
  ok(await s.auto());
  await s.run(Date.now());
  assert.equal((await s.calls()).length, 0, "calls on hold wait for a person to resume them");
  ok(await s.owner.voice("queue_resume"));
  ok(await s.auto({ new_lead: { enabled: false } }));
  await s.run(Date.now());
  assert.match((await row(1)).reason, /New lead added in the CRM/);
  ok(await s.owner.voice("queue_resume"));
  ok(await s.auto({ new_lead: { enabled: true, dailyLimit: 1 } }));
  await add(2);
  await s.run(Date.now());
  await s.run(Date.now());
  assert.equal((await s.calls()).length, 1);
  const waiting = (await s.queue()).find((r) => r.reason === "Daily limit for this rule reached.");
  assert.equal(waiting.state, "queued");
  assert.ok(waiting.run_at > Date.now());
  assert.equal(ok(await s.owner.voice("auto_cancel")).cancelled, 1);
  // Too late, and called recently.
  ok(await s.auto({ new_lead: { dailyLimit: 50 } }));
  await add(3);
  await s.run(Date.now() + 4 * 86400000);
  assert.match((await row(3)).reason, /Too late/);
  await add(4);
  const { id } = await row(4);
  await s.storage.DB.prepare("UPDATE voice_calls SET phone='919800000104',started_at=?").bind(Date.now() - 3600000).run();
  await s.run(Date.now());
  assert.match((await s.queue()).find((r) => r.id === id).reason, /already called in the last 12 hours/);
  // Opting out removes a waiting call at once.
  await add(5);
  ok(await s.owner.voice("consent_withdraw", { lead: "p5", kinds: ["call"], reason: "Asked us not to" }));
  assert.equal((await row(5)).state, "cancelled");
});

test("a due follow-up is called only when marked, still open and not moved; reaching the customer closes it", async (t) => {
  const s = await practice(t);
  ok(await s.auto({ follow_up: { enabled: true, agent: s.agent, delayMinutes: 0, retries: 0 } }, { restHours: 0 }));
  for (const n of [1, 2, 3, 4, 5]) { await s.person("p" + n, "+91980000020" + n, true); ok(await consent(s.owner, "p" + n)); }
  ok(await s.task("marked", { lead: "p1", aiCall: true }));
  ok(await s.task("plain", { lead: "p2" }));
  ok(await s.task("old", { lead: "p3", aiCall: true, due: Date.now() - 2 * 86400000 }));
  ok(await s.task("later", { lead: "p4", aiCall: true, due: Date.now() + 86400000 }));
  ok(await s.task("finished", { lead: "p5", aiCall: true }));
  assert.equal(await s.scan(), 2);
  assert.equal(await s.scan(), 0, "each due time counts once");
  assert.deepEqual((await s.queue()).map((q) => q.source_ref).sort(), ["finished", "marked"]);
  ok(await s.owner.crm({ op: "save", data: { ...(await s.record("finished")), rev: 1, done: true } }));
  await s.run(Date.now());
  const q = await s.queue();
  assert.equal(q.find((r) => r.source_ref === "finished").reason, "The follow-up was finished or removed.");
  const [call] = await s.calls(), done = await s.record("marked");
  assert.equal(done.done, !["no_answer", "incomplete"].includes(call.outcome));
  // Moved to another time after it was queued.
  ok(await s.task("moved", { lead: "p2", aiCall: true }));
  await s.scan();
  ok(await s.owner.crm({ op: "save", data: { ...(await s.record("moved")), rev: 1, due: Date.now() + 86400000 } }));
  await s.run(Date.now());
  assert.match((await s.queue()).find((r) => r.source_ref === "moved").reason, /moved to another time/);
  ok(await s.auto({ follow_up: { everyTask: true } }));
  assert.equal(await s.scan(), 1, "the unmarked one joins when the owner includes every follow-up");
});

test("a callback the customer asked for is made at that time, and a chain of them ends with a person", async (t) => {
  const s = await practice(t);
  ok(await s.auto({ appointment_callback: { enabled: true, agent: s.agent, retries: 0 }, follow_up: { enabled: true, agent: s.agent, everyTask: true } }));
  await s.person("p1", "+919800000301", true);
  ok(await consent(s.owner, "p1"));
  const earlier = async (n, outcome) => {
    await s.storage.DB.prepare("INSERT INTO voice_calls(id,workspace_id,lead_id,agent_id,agent_version,mode,direction,provider_type,phone,status,outcome,language,started_at,created_by,updated_at) VALUES(?,'main','p1',?,1,'simulation','outbound','simulation','demo:p1','completed',?,'English',?,'x',?)").bind("old" + n, s.agent, outcome, Date.now(), Date.now()).run();
    await s.storage.DB.prepare("INSERT INTO records(id,kind,data,updated) VALUES(?,'task',?,?)").bind("task_old" + n, JSON.stringify({ id: "task_old" + n, kind: "task", title: "Call back", due: Date.now() - MIN - n, done: false, lead: "p1", owner: "me", voiceCall: "old" + n }), Date.now()).run();
  };
  await earlier(0, "qualified");
  assert.equal(await s.scan(), 0, "a promise that a person will call is not taken over");
  for (const n of [1, 2, 3]) {
    await earlier(n, "callback");
    assert.equal(await s.scan(), 1);
    await s.run(Date.now());
    // Keep the next round independent of what this simulated customer said.
    await s.storage.DB.prepare("DELETE FROM records WHERE kind='task' AND id<>'task_old0'").run();
    await s.storage.DB.prepare("DELETE FROM voice_suppression_list").run();
    await s.storage.DB.prepare("DELETE FROM voice_consents WHERE status='withdrawn'").run();
    await s.storage.DB.prepare("UPDATE records SET data=(data::jsonb || '{\"permission\":\"Unknown\"}'::jsonb)::text WHERE id='p1'").run();
  }
  await earlier(4, "callback");
  assert.equal(await s.scan(), 0);
  assert.match((await s.queue()).find((q) => q.source_ref === "task_old4").reason, /3 times this week/);
});

test("a missed incoming call can be returned; an answered or outgoing one is ignored", async (t) => {
  const s = await practice(t);
  ok(await s.auto({ missed_call: { enabled: true, agent: s.agent } }));
  await s.person("p1", "+919800000401");
  ok(await consent(s.owner, "p1"));
  const log = (id, outcome, direction) => s.owner.crm({ op: "save", data: { kind: "call", id, lead: "p1", outcome, note: "", minutes: 0, direction } });
  ok(await log("c1", "Connected", "Incoming"));
  ok(await log("c2", "Not answered", "Outgoing"));
  assert.equal((await s.queue()).length, 0);
  ok(await log("c3", "Missed", "Incoming"));
  ok(await log("c4", "Missed", "Incoming"));
  const q = await s.queue();
  assert.equal(q.filter((r) => r.state === "queued").length, 1, "ringing twice does not make two calls");
  assert.equal(q.find((r) => r.state === "cancelled").reason, "A call to this customer was already waiting.");
});

test("website and Meta leads: identity, consent and duplicates", async (t) => {
  const b = await backend(t, { external: true, dedicated: true }), { owner, port } = b, mock = providers(t);
  await enableVoice(owner);
  const agent = await publishedAgent(owner);
  const v = ok(await owner.voice("auto_get")), rule = { enabled: true, agent };
  ok(await owner.voice("auto_save", { rev: v.rev, data: { ...v.auto, enabled: true, triggers: { ...v.auto.triggers, website: { ...v.auto.triggers.website, ...rule }, meta_lead: { ...v.auto.triggers.meta_lead, ...rule } } } }));
  const queue = async () => (await b.storage.DB.prepare("SELECT q.*,r.data FROM voice_call_queue q JOIN records r ON r.id=q.lead_id ORDER BY q.created_at").all()).results;

  const web = ok(await owner.voice("source_save", { data: { name: "Site", service: "Repairs", owner: "" } }));
  const form = JSON.stringify({ id: "f1", name: "Meera", phone: "9800000501", callConsent: { text: "Please call me", at: Date.now() } }), at = Date.now();
  const site = () => hook(port, new URL(web.address).pathname, { body: form, headers: { "content-type": "application/json", "x-priority-timestamp": String(at), "x-priority-signature": hmac("sha256", web.signingKey, at + "." + form, "hex") } });
  assert.equal((await site()).code, 200);
  assert.equal(JSON.parse((await site()).body).duplicate, true);
  assert.deepEqual((await queue()).map((q) => [q.trigger, q.state]), [["website", "queued"]]);

  refused(await owner.voice("source_save", { data: { name: "Meta", kind: "meta", service: "Repairs", owner: "" } }), /app secret/);
  const src = ok(await owner.voice("source_save", { data: { name: "Meta", kind: "meta", service: "Repairs", owner: "", appSecret: "fake-app-secret", pageToken: "fake-page-token", consentKey: "call_ok", consentText: "I agree to receive a call" } }));
  const path = new URL(src.address).pathname, shown = JSON.stringify(ok(await owner.voice("integrations")).sources);
  assert.ok(!shown.includes("fake-app-secret") && !shown.includes("fake-page-token"));
  const hello = (word) => hook(port, path + "?hub.mode=subscribe&hub.challenge=12345&hub.verify_token=" + word, { method: "GET" });
  assert.equal((await hello("wrong")).code, 403);
  assert.deepEqual([(await hello(src.signingKey)).code, (await hello(src.signingKey)).body], [200, "12345"]);
  const entries = {
    1000001: { full_name: "Ravi", phone_number: "+919800000502", city: "Mysuru", box: "1" },
    1000002: { full_name: "Sana", phone_number: "+919800000503", box: "0" },
    1000003: { full_name: "No phone", box: "1" },
  };
  let reads = 0, down = false;
  mock.state.graph = (url, o) => {
    reads++;
    assert.equal(o.headers.Authorization, "Bearer fake-page-token");
    assert.ok(!url.includes("fake-page-token"), "the token is never in the address");
    if (down) return new Response(JSON.stringify({ error: { code: 1 } }), { status: 500 });
    const id = url.match(/\/(\d+)\?/)[1], { box, ...f } = entries[id];
    return new Response(JSON.stringify({ id, created_time: new Date().toISOString(), field_data: Object.entries(f).map(([name, value]) => ({ name, values: [value] })), custom_disclaimer_responses: [{ checkbox_key: "call_ok", is_checked: box }] }));
  };
  const meta = (ids, secret = "fake-app-secret") => { const body = JSON.stringify({ object: "page", entry: [{ id: "1", changes: ids.map((id) => ({ field: "leadgen", value: { leadgen_id: String(id) } })) }] }); return hook(port, path, { body, headers: { "content-type": "application/json", "x-hub-signature-256": "sha256=" + hmac("sha256", secret, body, "hex") } }); };
  assert.equal((await meta([1000001], "wrong")).code, 403);
  assert.equal(reads, 0);
  down = true;
  assert.equal((await meta([1000001])).code, 503, "Meta sends it again later");
  down = false;
  assert.equal((await meta([1000001, 1000002, 1000003])).code, 200);
  reads = 0;
  assert.equal((await meta([1000001, 1000002, 1000003])).code, 200);
  assert.equal(reads, 0, "a repeated notice is not read again");
  const rows = (await queue()).filter((q) => q.trigger === "meta_lead").map((q) => [JSON.parse(q.data).name, q.state, q.reason]);
  assert.deepEqual(rows, [["Ravi", "queued", ""], ["Sana", "cancelled", "No recorded consent to call."]]);
  const notes = (await b.storage.DB.prepare("SELECT data FROM records WHERE kind='notification'").all()).results.map((r) => JSON.parse(r.data).title);
  assert.ok(notes.includes("A Meta lead has no usable phone number"));
  // Editing without typing the secrets again keeps them.
  ok(await owner.voice("source_save", { data: { id: src.id, name: "Meta form", kind: "meta", service: "Repairs", owner: "" } }));
  assert.equal((await meta([1000001])).code, 200);
});

test("real automatic calls need the owner, a finished setup and a typed confirmation", async (t) => {
  const b = await practice(t);
  refused(await b.auto({ new_lead: { enabled: true, agent: b.agent, mode: "live" } }, {}, { confirm: "CALL AUTOMATICALLY" }), /not possible yet/);
  refused(await b.auto({ campaign: { enabled: true } }, {}, { confirm: "CALL AUTOMATICALLY" }), /not possible yet/);
  const s = await liveSetup(t), rule = { enabled: true, agent: s.agent, mode: "live" };
  refused(await s.auto({ new_lead: rule }, {}, { confirm: "" }), /Confirm/);
  const op = await s.staff("op", { role: "Manager", access: { scope: "all", team: "", modules: {}, voice: { view: true, settings: true } } });
  refused(await s.auto({ new_lead: rule }, {}, {}, op), /Only the business owner/);
  ok(await s.auto({ new_lead: rule }));
  ok(await s.auto({}, { enabled: false }, {}, op)); // Anyone who manages settings may stop it.
  refused(await s.auto({}, {}, {}, op), /Only the business owner/);
  const seller = await s.staff("seller");
  refused(await seller.voice("auto_get"), /does not include/);
});

test("a real automatic call: consent, hours, retry after no answer, and the emergency stop", async (t) => {
  const s = await liveSetup(t), now = soon(), night = now + 11 * 3600000;
  ok(await s.auto({ new_lead: { enabled: true, agent: s.agent, mode: "live", delayMinutes: 0, retries: 1, gapMinutes: 30 } }));
  await s.person("a", "+919800000601");
  await s.run({ now: night });
  assert.equal(s.mock.placed().length, 0);
  assert.equal((await s.queue()).find((q) => q.state === "queued").reason, "Waiting for calling hours.");
  await s.storage.DB.prepare("UPDATE voice_call_queue SET run_at=? WHERE state='queued'").bind(now).run();
  await s.run({ now });
  assert.equal(s.mock.placed("exotel").length, 1);
  const path = await addresses(s, s.ids.exotel), end = async (sid, status) => {
    s.mock.state.lookup = { Sid: sid, Status: status, Details: { ConversationDuration: 0 } };
    return hook(s.port, path, { body: new URLSearchParams({ CallSid: sid, Status: status, EventType: "terminal", DateUpdated: sid }).toString() });
  };
  assert.equal((await end("exo0000000001", "no-answer")).code, 200);
  let q = (await s.queue()).find((r) => r.attempts > 0);
  assert.equal(q.state, "queued");
  assert.ok(Number(q.run_at) - Date.now() > 28 * MIN && Number(q.run_at) - Date.now() < 31 * MIN, "the rule's own gap is used");
  const later = now + 40 * MIN;
  await s.storage.DB.prepare("UPDATE voice_call_queue SET run_at=? WHERE id=?").bind(later, q.id).run();
  await s.run({ now: later });
  assert.equal(s.mock.placed("exotel").length, 2);
  await end("exo0000000002", "busy");
  q = (await s.queue()).find((r) => r.attempts > 0);
  assert.deepEqual([q.state, q.attempts], ["done", 2], "tries are bounded");
  // The provider asks for fewer calls: wait, do not blame the provider and do not lose the call.
  await s.person("b", "+919800000602");
  await s.storage.DB.prepare("UPDATE voice_call_queue SET run_at=? WHERE lead_id='b' AND state='queued'").bind(later).run();
  s.mock.state.answer = (url, place) => place && new Response("{}", { status: 429 });
  await s.run({ now: later });
  s.mock.state.answer = null;
  const slow = (await s.queue()).find((r) => r.lead_id === "b" && r.state === "queued");
  assert.match(slow.reason, /fewer calls a minute/);
  assert.equal(ok(await s.owner.voice("integrations")).providers.find((p) => p.id === s.ids.exotel).health, "ok");
  ok(await s.owner.voice("live_stop", { endActive: true }));
  const v = ok(await s.owner.voice("auto_get"));
  assert.deepEqual([v.auto.enabled, v.live], [false, false]);
  const placed = s.mock.placed().length;
  await s.run({ now: later + 5 * MIN });
  assert.equal(s.mock.placed().length, placed);
  assert.equal((await s.queue()).find((r) => r.id === slow.id).state, "suspended");
});

test("a caller nobody can answer is called back when the owner allows it", async (t) => {
  const s = await liveSetup(t, ["twilio"]);
  ok(await s.auto({ missed_call: { enabled: true, agent: s.agent, mode: "live" } }));
  await s.person("a", "+919800000701");
  // No agent is set to answer incoming calls.
  const path = await addresses(s, s.ids.twilio), { twilioSignature } = await import("../server/aivoice/telephony.mjs");
  const p = new URLSearchParams({ CallSid: "CA" + "7".repeat(32), From: "+919800000701", To: "+918000000001", CallStatus: "ringing", Direction: "inbound" });
  const ring = () => hook(s.port, path + "/answer", { body: p.toString(), headers: { "x-twilio-signature": twilioSignature("fake-twilio-token", "https://crm.test" + path + "/answer", p) } });
  assert.match((await ring()).body, /<Say>/);
  await ring();
  const q = (await s.queue()).filter((r) => r.trigger === "missed_call");
  assert.deepEqual(q.map((r) => [r.state, r.mode]), [["queued", "live"]]);
});

test("from a new lead to a two-way Exotel conversation and the CRM, without anyone pressing a button", async (t) => {
  const engine = await fakeEngine(t), s = await liveSetup(t, ["exotel"], { voiceEngine: engine.config, agent: { tools: ["schedule_callback", "transfer_human", "save_requirements", "update_lead", "create_task"], fields: ["service", "city"] } }), { owner } = s, now = soon();
  const add = async (kind, type, settings) => { const id = ok(await owner.voice("provider_save", { data: { kind, type, name: type + kind, settings } })).id; ok(await owner.voice("provider_enable", { id })); return id; };
  const own = { stt: await add("stt", "engine_kannada", {}), llm: await add("llm", "own_model", { url: "http://127.0.0.1:8080/v1", model: "local" }), tts: await add("tts", "engine_kannada", { voice: "male" }) };
  // No flow: the call connects straight to this CRM.
  const row = ok(await owner.voice("integrations")).providers.find((p) => p.id === s.ids.exotel);
  ok(await owner.voice("provider_save", { data: { id: row.id, rev: row.rev, kind: "telephony", type: "exotel", name: row.name, settings: { ...row.config, flow: "", key: "fake-key", token: "fake-token" }, maxConcurrent: 5, costPerMinuteMinor: 100 } }));
  ok(await owner.voice("provider_test", { id: row.id }));
  ok(await owner.voice("provider_approve", { id: row.id, spendLimitMinor: 100000, confirm: true }));
  ok(await owner.voice("provider_enable", { id: row.id }));
  ok(await owner.voice("workspace_settings", { rev: await s.rev(), data: { providers: { telephony: row.id, embedding: "", ...own } } }));
  ok(await s.auto({ new_lead: { enabled: true, agent: s.agent, mode: "live", delayMinutes: 0 } }));

  await s.person("a", "+919800000801");
  await s.storage.DB.prepare("UPDATE voice_call_queue SET run_at=? WHERE state='queued'").bind(now).run();
  await s.run({ now });
  const [placed] = s.mock.placed("exotel"), sent = new URLSearchParams(placed.body);
  assert.deepEqual([sent.get("StreamType"), sent.get("Record"), sent.get("Url"), sent.get("From")], ["bidirectional", "false", null, "+919800000801"]);
  assert.ok(sent.get("StreamUrl").startsWith("wss://crm.test/api/media/voice/") && sent.get("StreamUrl").length < 600);
  await s.storage.DB.prepare("UPDATE voice_calls SET started_at=?").bind(Date.now()).run();

  const phone = await connect(s.port, new URL(sent.get("StreamUrl")).pathname);
  t.after(() => phone.end?.());
  assert.equal(phone.code, 101);
  phone.send({ event: "connected" });
  phone.send({ event: "start", sequence_number: "1", stream_sid: "st1", start: { stream_sid: "st1", call_sid: "exo0000000001", from: "09800000801", to: "08000000001", custom_parameters: {}, media_format: { encoding: "base64", sample_rate: "8000", bit_rate: "128kbps" } } });
  const talk = await engine.next();
  assert.match(talk.setup.greeting, /\bAI\b/);
  assert.ok(!talk.setup.greeting.includes(NOTICES.English.recorded), "nothing is said about recording when nothing is recorded");
  await until(() => phone.messages.some((m) => m.event === "media"), "agent speech on the phone");
  const spoken = phone.messages.find((m) => m.event === "media");
  assert.equal(spoken.stream_sid, "st1");
  assert.equal(Buffer.from(spoken.media.payload, "base64").length % 320, 0, "Exotel needs whole 20 ms frames");
  for (let i = 0; i < 10; i++) phone.send({ event: "media", stream_sid: "st1", media: { chunk: "1", timestamp: "0", payload: tone(20).toString("base64") } });
  await until(() => talk.heard > 0, "customer audio at the engine");
  talk.send({ type: "clear" });
  talk.send({ type: "state", state: "interrupted" });
  await until(() => phone.messages.some((m) => m.event === "clear" && m.stream_sid === "st1"), "queued speech cleared on the phone");
  await talk.turn("I need repairs for my office in Mysuru", "Thanks. Our team can help with repairs.");
  assert.equal((await talk.ask("tool", { name: "save_customer_requirements", arguments: { service: "Office repairs", city: "Mysuru" } })).ok, true);
  assert.equal((await talk.turn("how much?", "It costs 5000 rupees.")).allowed, false, "no invented price");
  await talk.turn("please call me tomorrow at 11");
  if (!talk.closed) talk.end();
  await until(() => phone.isClosed(), "hang-up");
  s.mock.state.lookup = { Sid: "exo0000000001", Status: "completed", Details: { ConversationDuration: 42 }, Price: "1.50" };
  await hook(s.port, await addresses(s, row.id), { body: new URLSearchParams({ CallSid: "exo0000000001", Status: "completed", EventType: "terminal", DateUpdated: "x" }).toString() });
  const call = await until(async () => (await s.calls()).find((c) => c.status === "completed" && c.outcome === "callback"), "finished call");
  assert.equal(call.seconds, 42);
  const d = ok(await owner.voice("call_get", { id: call.id }));
  assert.ok(d.transcript.turns.some((v) => v.who === "customer" && /Mysuru/.test(v.text)));
  const task = (await s.storage.DB.prepare("SELECT data FROM records WHERE kind='task'").all()).results.map((r) => JSON.parse(r.data)).filter((v) => v.lead === "a");
  assert.equal(task.length, 1);
  assert.equal(new Date(task[0].due).toLocaleTimeString("en-GB", { timeZone: "Asia/Kolkata", hour: "2-digit" }), "11");
  assert.equal(JSON.parse((await s.storage.DB.prepare("SELECT data FROM records WHERE id='a'").first()).data).city, "Mysuru");
  assert.ok((await s.storage.DB.prepare("SELECT data FROM records WHERE kind='notification'").all()).results.some((r) => JSON.parse(r.data).title === "Callback requested"));
});

test("the greeting always says it is an AI, and mentions recording only when there is one", () => {
  for (const language of LANGUAGES) {
    const config = { ...defaultAgentConfig("Test Interiors"), languages: [language], defaultLanguage: language };
    const say = (opening, recorded) => open(start({ config: { ...config, opening: opening ? { [language]: opening } : {} }, name: "Asha", language }), 0, { recorded });
    assert.ok(!say("", false).startsWith(NOTICES[language].ai), language + ": the standard greeting already says it");
    assert.ok(say("Hello from the shop.", false).startsWith(NOTICES[language].ai), language);
    assert.ok(say("", true).includes(NOTICES[language].recorded), language);
  }
});
