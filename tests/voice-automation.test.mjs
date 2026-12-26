// The parts that let the AI work by itself: reminders, pausing, trying again, proof before real calls, the worker's
// sign of life and the emergency stop. Fictional people, scripted providers, an in-memory database. Nothing is dialled.
import test from "node:test";
import assert from "node:assert/strict";
import { liveSetup } from "./support/telephony.mjs";
import { backend } from "./support/fixture.mjs";
import { consent, enableVoice, lead, ok, publishedAgent, workingTime } from "./support/voice.mjs";
import { runQueue } from "../server/aivoice/calls.mjs";
import { scanDue } from "../server/aivoice/auto.mjs";
import { decide, hear, open, result, start } from "../server/aivoice/engine.mjs";
import { defaultAgentConfig } from "../app/voice-config.mjs";
import { STUDIO_CONFIG_ID, normalizeStudioConfig } from "../app/config-studio.mjs";

const HOUR = 3600000, refused = (r, pattern) => { assert.equal(r.code, 400, JSON.stringify(r.body)); assert.match(r.body.error, pattern); };
const sql = async (b, q, ...a) => (await b.storage.DB.prepare(q).bind(...a).all()).results;
async function practice(t) {
  const b = await backend(t), { owner } = b;
  await enableVoice(owner);
  const agent = await publishedAgent(owner);
  const auto = async (triggers = {}, extra = {}) => { const v = ok(await owner.voice("auto_get")); return owner.voice("auto_save", { rev: v.rev, data: { ...v.auto, enabled: true, ...extra, triggers: Object.fromEntries(Object.entries(v.auto.triggers).map(([k, r]) => [k, { ...r, ...triggers[k] }])) } }); };
  const demo = async (id, phone) => { ok(await owner.crm({ op: "save", data: lead(id, phone) })); await b.storage.DB.prepare("UPDATE records SET data=(data::jsonb || '{\"demo\":true}'::jsonb)::text WHERE id=?").bind(id).run(); ok(await consent(owner, id)); };
  return { ...b, agent, auto, demo, queue: () => sql(b, "SELECT * FROM voice_call_queue ORDER BY created_at,id"), run: async (now) => runQueue(await b.env(), { now }), scan: async (now) => scanDue(await b.env(), now) };
}
const booked = (b, id, who, starts, { mode = "simulation", decided = 1 } = {}) => b.storage.DB.prepare("INSERT INTO voice_appointments(id,workspace_id,lead_id,mode,starts_at,status,decided_by,created_at,updated_at,decided_at) VALUES(?,'main',?,?,?,'confirmed','owner',1,?,?)").bind(id, who, mode, starts, decided, decided).run();
const talk = (language, at = Date.UTC(2026, 11, 29, 10, 30)) => { const now = Date.UTC(2026, 11, 28, 6, 0), s = start({ config: { ...defaultAgentConfig("Test Interiors"), languages: [language], defaultLanguage: language }, name: "Asha", language, reminder: at }); return { s, now, first: open(s, now) }; };

test("a reminder says which appointment it is about, and only a clear answer counts", async () => {
  for (const [language, when, yes, no] of [["English", /tomorrow at 4 in the evening|tomorrow at 4/, "Yes, I will come", "No, I cannot come"], ["Kannada", /ನಾಳೆ ಸಂಜೆ 4 ಗಂಟೆ/, "ಹೌದು, ಬರ್ತೀನಿ", "ಬರೋಕೆ ಆಗಲ್ಲ"], ["Kannada-English", /ನಾಳೆ/, "ಹೌದು", "ಬೇರೆ time ಬೇಕು"], ["Hindi", /कल/, "हाँ", "नहीं आ पाऊँगा"]]) {
    const a = talk(language);
    assert.match(a.first, when, language);
    assert.match(a.first, /AI|एआई/, language);
    assert.match(await hear(a.s, yes, a.now), /./);
    assert.equal(result(a.s).outcome, "attending", language);
    const b = talk(language), said = decide(b.s, no, b.now);
    assert.deepEqual([said.end, said.act, result(b.s).outcome], [true, "request_human_transfer", "handoff"], language);
    assert.match(result(b.s).summary.review[0], /may need to change/);
  }
  // A question is answered before anything is concluded, and silence about coming stays unclear.
  const q = talk("English");
  assert.deepEqual(decide(q.s, "What should I bring?", q.now), {});
  assert.equal(result(q.s).outcome, "incomplete");
  const both = talk("English");
  assert.deepEqual(decide(both.s, "Yes, but where is your office?", both.now), {});
  assert.equal(result(both.s).outcome, "attending");
  // Something unrelated is asked about once more, never taken for a yes.
  const odd = talk("English");
  assert.match(decide(odd.s, "Hello, my cousin is here", odd.now).say, /Will you be able to come/);
  assert.equal(odd.s.outcome, "");
  assert.equal(decide(talk("English").s, "Do not call me again", 1).act, "register_opt_out");
});

test("a reminder is due before a confirmed appointment, once, and not when it was moved, cancelled or just made", async (t) => {
  const s = await practice(t), now = workingTime(), rule = { enabled: true, agent: s.agent, leadMinutes: 120, retries: 0 };
  for (let n = 1; n <= 6; n++) await s.demo("p" + n, "+91980000100" + n);
  await booked(s, "soon", "p1", now + HOUR);
  await booked(s, "far", "p2", now + 5 * HOUR);
  await booked(s, "late", "p3", now + HOUR + 60000, { decided: now - 60000 }); // Confirmed an hour before it starts.
  await booked(s, "past", "p4", now - HOUR);
  await booked(s, "gone", "p5", now + HOUR + 120000);
  await booked(s, "moved", "p6", now + HOUR + 180000);
  await s.scan(now);
  assert.equal((await s.queue()).length, 0, "off at first");
  ok(await s.auto({ appointment_reminder: rule }));
  await s.scan(now);
  await s.scan(now + 1000);
  assert.deepEqual((await s.queue()).map((q) => q.source_ref).sort(), ["gone", "moved", "soon"]);
  await s.storage.DB.prepare("UPDATE voice_appointments SET status='cancelled' WHERE id='gone'").run();
  await s.storage.DB.prepare("UPDATE voice_appointments SET starts_at=? WHERE id='moved'").bind(now + 4 * HOUR).run();
  await s.run(now + 2000);
  const by = Object.fromEntries((await s.queue()).map((q) => [q.source_ref, q]));
  assert.match(by.gone.reason, /no longer confirmed/);
  assert.match(by.moved.reason, /moved to another time/);
  assert.equal(by.soon.state, "done");
  const [a] = await sql(s, "SELECT * FROM voice_appointments WHERE id='soon'");
  assert.equal(a.status, "confirmed", "the AI never changes the appointment");
  assert.ok(["coming", "change", "unclear", "no_answer"].includes(a.reminder));
  assert.equal((await sql(s, "SELECT count(*)::int AS n FROM voice_appointments"))[0].n, 6, "a reminder makes no new appointment");
  assert.ok((await sql(s, "SELECT data FROM records WHERE kind='notification'")).some((r) => /ppointment|person/.test(JSON.parse(r.data).title)));
});

test("a simulated appointment never leads to a call to a real customer", async (t) => {
  const s = await practice(t), now = workingTime();
  ok(await s.owner.crm({ op: "save", data: lead("real", "+919800002001") }));
  ok(await consent(s.owner, "real"));
  await booked(s, "sim", "real", now + HOUR);
  ok(await s.auto({ appointment_reminder: { enabled: true, agent: s.agent, leadMinutes: 120 } }));
  await s.scan(now);
  assert.deepEqual((await s.queue()).map((q) => [q.state, q.reason]), [["cancelled", "The appointment comes from a simulation."]]);
});

test("pausing keeps every waiting call in its place; single calls by a person still work", async (t) => {
  const s = await practice(t), rule = { enabled: true, agent: s.agent, delayMinutes: 0, retries: 0 };
  ok(await s.auto({ new_lead: rule }));
  ok(await s.owner.voice("auto_pause", { on: true }));
  await s.owner.crm({ op: "save", data: lead("a", "+919800003001") });
  ok(await consent(s.owner, "a"));
  assert.equal((await s.run(Date.now() + 1000)).length, 0);
  let v = ok(await s.owner.voice("auto_get"));
  assert.deepEqual([v.paused, v.status.waiting.due + v.status.waiting.later], [true, 1], "the event is still recorded");
  ok(await s.auto({ new_lead: rule }));
  assert.equal(ok(await s.owner.voice("auto_get")).paused, true, "saving rules does not continue by surprise");
  await s.owner.crm({ op: "save", data: lead("b", "+919800003002") });
  ok(await consent(s.owner, "b"));
  await s.storage.DB.prepare("DELETE FROM voice_call_queue WHERE lead_id='b'").run();
  assert.ok(ok(await s.owner.voice("call_place", { data: { lead: "b", agent: s.agent, mode: "simulation", nonce: "n1" } })).call);
  ok(await s.owner.voice("auto_pause", { on: false }));
  assert.equal((await s.run(Date.now() + 1000)).length, 1);
});

test("a workflow rule of the CRM can ask for an AI call, which still needs consent and the owner's switch", async (t) => {
  const s = await practice(t), config = normalizeStudioConfig(null);
  config.modules.aivoice.enabled = true;
  config.automations = [{ id: "r1", name: "Call new leads", enabled: true, trigger: "lead_created", action: "ai_call", delayMinutes: 1 }];
  ok(await s.owner.crm({ op: "studio", data: { id: STUDIO_CONFIG_ID, kind: "studio_config", rev: (await sql(s, "SELECT rev FROM records WHERE id=?", STUDIO_CONFIG_ID))[0].rev, config } }));
  for (const [id, phone] of [["a", "+919800004001"], ["b", "+919800004002"]]) ok(await s.owner.crm({ op: "save", data: lead(id, phone) }));
  ok(await consent(s.owner, "a"));
  const tasks = (await sql(s, "SELECT data FROM records WHERE kind='task'")).map((r) => JSON.parse(r.data));
  assert.deepEqual(tasks.map((x) => x.aiCall), [true, true]);
  await s.scan(Date.now() + 120000);
  assert.equal((await s.queue()).length, 0, "nothing calls while the rule is off");
  ok(await s.auto({ follow_up: { enabled: true, agent: s.agent } }));
  await s.scan(Date.now() + 120000);
  assert.deepEqual((await s.queue()).map((q) => [q.lead_id, q.state]).sort(), [["a", "queued"], ["b", "cancelled"]]);
});

test("no real call before people have proved it: first conversations, then only the approved test telephone", async (t) => {
  const s = await liveSetup(t, ["exotel"], { unproved: true }), rev = s.rev, evidence = "Listened to it with care, twice";
  const proof = (id, way, checks = {}, invented = false) => s.storage.DB.prepare("INSERT INTO voice_tests(id,workspace_id,conversation,way,speaker,tester,scenario,language,checks,invented,created_by,created_at,updated_at) VALUES(?,'main',?,?,'human','A','x','English',?,?,'a',?,1)").bind(id, id, way, JSON.stringify(checks), invented, Date.now()).run();
  await s.person("friend", "+919800005001");
  await s.person("stranger", "+919800005002");
  refused(await s.place("friend"), /language has been tested/);
  await proof("bad", "microphone", {}, true);
  refused(await s.owner.voice("language_check", { rev: await rev(), data: { language: "English", enabled: true, tested: true, evidence } }), /invented something/);
  await new Promise((r) => setTimeout(r, 5));
  await proof("good", "microphone");
  ok(await s.owner.voice("language_check", { rev: await rev(), data: { language: "English", enabled: true, tested: true, evidence } }));
  refused(await s.place("friend"), /test call has to pass/);
  refused(await s.owner.voice("testcall_phone", { data: { phone: "+919800005001", agreed: false } }), /agree first/);
  ok(await s.owner.voice("testcall_phone", { data: { phone: "+919800005001", agreed: true } }));
  refused(await s.place("stranger"), /test call has to pass/);
  const rule = { new_lead: { enabled: true, agent: s.agent, mode: "live" } };
  refused(await s.auto(rule), /test call has to pass/);
  // Even a call that is already in the queue is stopped at the last moment.
  await s.storage.DB.prepare("INSERT INTO voice_call_queue(id,workspace_id,lead_id,agent_id,mode,phone,idempotency_key,run_at,created_by,created_at,updated_at) VALUES('sneak','main','stranger',?,'live','919800005002','sneak',1,'x',1,1)").bind(s.agent).run();
  await s.run();
  assert.equal(s.mock.placed().length, 0);
  assert.match((await s.queue()).find((q) => q.id === "sneak").reason, /test call has to pass/);
  ok(await s.place("friend"));
  await s.run();
  assert.equal(s.mock.placed().length, 1, "the one authorised telephone");
  const { CALL_CHECKS } = await import("../app/voice-acceptance.mjs"), all = (v) => Object.fromEntries(Object.keys(CALL_CHECKS).map((k) => [k, v]));
  await proof("half", "telephone", { ...all("yes"), crm: "no" });
  refused(await s.auto(rule), /test call has to pass/);
  await proof("full", "telephone", all("yes"));
  ok(await s.auto(rule));
});

test("a failed or held call can be tried again by hand, within limits; an uncertain one never", async (t) => {
  const s = await liveSetup(t);
  await s.person("a", "+919800006001");
  s.mock.state.exotel = "denied";
  ok(await s.place("a"));
  await s.run();
  let [q] = (await s.queue()).filter((r) => r.lead_id === "a");
  assert.equal(q.state, "suspended");
  const seen = ok(await s.owner.voice("auto_get")).status;
  assert.deepEqual([seen.attention[0].id, seen.attention[0].retry, seen.waiting.held], [q.id, true, 1]);
  refused(await s.owner.voice("queue_retry", { id: q.id }), /Confirm/);
  const both = await Promise.all([1, 2].map(() => s.owner.voice("queue_retry", { id: q.id, confirm: "PLACE REAL CALL" })));
  assert.deepEqual(both.map((r) => r.code).sort(), [200, 400], "two people pressing at once start one call");
  s.mock.state.exotel = "timeout";
  await s.storage.DB.prepare("UPDATE voice_providers SET health='ok'").run();
  await s.run({ now: Date.now() > workingTime() ? Date.now() : workingTime() });
  [q] = (await s.queue()).filter((r) => r.lead_id === "a");
  assert.equal(q.state, "check");
  refused(await s.owner.voice("queue_retry", { id: q.id, confirm: "PLACE REAL CALL" }), /provider’s record/);
  await s.storage.DB.prepare("UPDATE voice_call_queue SET state='failed',attempts=6,max_attempts=6 WHERE id=?").bind(q.id).run();
  refused(await s.owner.voice("queue_retry", { id: q.id, confirm: "PLACE REAL CALL" }), /tried 6 times/);
});

test("the emergency stop also ends a call that was being placed at that moment", async (t) => {
  const s = await liveSetup(t, ["twilio"]);
  await s.person("a", "+919800007001");
  ok(await s.place("a"));
  const real = globalThis.fetch;
  globalThis.fetch = async (url, o) => { const r = await real(url, o); if (o?.method === "POST" && /Calls\.json$/.test(String(url))) ok(await s.owner.voice("live_stop", { endActive: true })); return r; };
  await s.run();
  globalThis.fetch = real;
  assert.equal(s.mock.placed().length, 1);
  assert.ok(s.mock.seen.some((r) => /Calls\/CA.*\.json/.test(r.url) && /completed/i.test(r.body)), "the provider was told to end it");
  await s.run();
  assert.equal(s.mock.placed().length, 1);
});

test("the owner sees whether anything is working, and sets limits that the queue obeys", async (t) => {
  const s = await liveSetup(t);
  let v = ok(await s.owner.voice("auto_get")).status;
  assert.deepEqual([v.worker.state, v.engine.state, v.providers[0].ready], ["away", "off", true]);
  await s.server.runVoiceJobs();
  v = ok(await s.owner.voice("auto_get")).status;
  assert.deepEqual([v.worker.state, v.worker.live], ["ready", true]);
  await s.storage.DB.prepare("UPDATE voice_workers SET seen_at=seen_at-120000").run();
  assert.equal(ok(await s.owner.voice("auto_get")).status.worker.state, "away", "a silent worker is not shown as working");
  ok(await s.owner.voice("auto_limits", { rev: await s.rev(), data: { dailyCalls: 1, concurrentCalls: 1, monthlySpendMinor: 1000000 } }));
  for (const n of [1, 2]) { await s.person("p" + n, "+91980000800" + n); ok(await s.place("p" + n)); }
  await s.run();
  assert.equal(s.mock.placed().length, 1);
  v = ok(await s.owner.voice("auto_get"));
  assert.equal(v.limits.dailyCalls, 1);
  assert.equal(v.status.activeCalls, 1);
  ok(await s.owner.voice("auto_limits", { rev: v.rev, data: { dailyCalls: 9, concurrentCalls: 5, monthlySpendMinor: 0 } }));
  await s.storage.DB.prepare("UPDATE voice_call_queue SET run_at=1 WHERE state='queued'").run();
  await s.run();
  assert.equal(s.mock.placed().length, 1, "no money, no call");
  assert.match((await s.queue()).find((q) => q.lead_id === "p2").reason, /spending limit/);
  const op = await s.staff("op", { role: "Manager", access: { scope: "all", team: "", modules: {}, voice: { view: true, settings: true } } });
  refused(await op.voice("auto_limits", { rev: 1, data: { dailyCalls: 9, concurrentCalls: 5, monthlySpendMinor: 0 } }), /Super Admin/);
  ok(await op.voice("auto_pause", { on: true }));
});
