// Tests by people: measured from what was really said, kept apart from simulated callers, and needed before Kannada calls.
import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { once } from "node:events";
import { SCENARIOS, compare, judge } from "../app/voice-acceptance.mjs";
import { engineConfig } from "../server/aivoice/net.mjs";
import { ok } from "./support/voice.mjs";
import { studio } from "./support/studio.mjs";
process.env.CRM_VOICE_PRIVATE_HOSTS = "127.0.0.1:8080";
const refused = (r, pattern) => { assert.equal(r.code, 400, JSON.stringify(r.body)); assert.match(r.body.error, pattern); };

const marks = { understood: 5, answers: 4, pronunciation: 4, natural: 4, speed: 4 };
const result = (x = {}) => ({ way: "microphone", speaker: "human", native: true, tester: "A", language: "Kannada", scenario: "bengaluru", words: 100, wordErrors: 10, letters: 400, letterErrors: 20, unheard: 0, fields: { service: "right" }, invented: false, ratings: marks, replyMs: 2000, ...x });

test("word and letter errors are counted against what was really said", () => {
  assert.deepEqual(compare("ನನಗೆ ಫೇಸ್‌ಬುಕ್ ಆಡ್ಸ್ ಬೇಕು.", "ನನಗೆ ಫೇಸ್ಬುಕ್ ಕಾರ್ಡ್ಸ್ ಬೇಕು"), { words: 4, wordErrors: 1, letters: 21, letterErrors: 4 });
  assert.equal(compare("Budget 20,000", "budget 20000.").wordErrors, 0);
  assert.deepEqual(compare("", "ಹಾಂ"), { words: 0, wordErrors: 1, letters: 0, letterErrors: 3 });
});
test("only enough native speakers in every situation accept the agent", () => {
  const full = Object.keys(SCENARIOS).flatMap((scenario, i) => [0, 1].map((n) => result({ scenario, tester: "T" + ((i + n) % 5) })));
  assert.equal(judge(full).ok, true);
  assert.equal(judge(full.map((t) => ({ ...t, speaker: "simulated", native: false }))).figures.tests, 0);
  assert.equal(judge(full.map((t) => ({ ...t, native: false }))).ok, false);
  assert.equal(judge(full.map((t) => ({ ...t, tester: "Same" }))).ok, false);
  for (const x of [{ wordErrors: 40 }, { fields: { service: "wrong" } }, { ratings: { ...marks, natural: 2 } }, { replyMs: 4000 }]) assert.equal(judge(full.map((t) => ({ ...t, ...x }))).ok, false, JSON.stringify(x));
  assert.equal(judge([...full, result({ invented: true })]).ok, false);
  assert.ok(judge([]).list.every((x) => !x.ok), "nothing measured is not a pass");
});
test("a report needs every line and saved detail checked, by the person who spoke", async (t) => {
  const s = await studio(t), a = await s.talk();
  await a.e.turn("ನನಗೆ ಫೇಸ್ಬುಕ್ ಆಡ್ಸ್ ಬೇಕು", "ಸರಿ.");
  await a.e.turn("ನನ್ನ ಬಜೆಟ್ 20,000", "ಸರಿ.");
  await a.e.turn("ಹೌದು", "ಸರಿ.");
  const base = { id: a.s.id, speaker: "human", native: true, tester: "S K", region: "Bengaluru", scenario: "bengaluru", invented: false, ratings: marks };
  refused(await s.owner.voice("test_save", { data: { ...base, lines: [] } }), /End the conversation/);
  a.e.end();
  await a.over();
  const d = ok(await s.owner.voice("session_get", { id: a.s.id })), lines = d.session.turns.map((v, i) => ({ turn: i + 1, said: v.text, who: v.who })).filter((l) => l.who === "customer").map(({ turn, said }) => ({ turn, said }));
  assert.equal(d.facts.find((f) => f.field === "budget").agreed > 0, true, "the read-back was agreed to");
  const fields = Object.fromEntries(d.facts.filter((f) => !f.suggested).map((f) => [f.field, "right"]));
  refused(await s.owner.voice("test_save", { data: { ...base, lines: lines.slice(1), fields } }), /every line/);
  refused(await s.owner.voice("test_save", { data: { ...base, lines, fields: {} } }), /each saved detail/);
  refused(await s.owner.voice("test_save", { data: { ...base, lines, fields: { ...fields, email: "right" } } }), /Only a saved detail/);
  refused(await s.owner.voice("test_save", { data: { ...base, speaker: "simulated", lines, fields } }), /cannot be a native/);
  lines[0].said = "ನನಗೆ ಫೇಸ್ಬುಕ್ ಕಾರ್ಡ್ಸ್ ಬೇಕು";
  ok(await s.owner.voice("test_save", { data: { ...base, lines, fields, unheard: 1 } }));
  ok(await s.owner.voice("test_save", { data: { ...base, lines, fields: { ...fields, city: "missing" }, note: "Second look" } }));
  const r = ok(await s.owner.voice("tests_get"));
  assert.equal(r.tests.length, 1, "a second report replaces the first");
  assert.deepEqual([r.groups.native.tests, r.groups.simulated.tests, r.tests[0].wordErrors, r.groups.native.missing], [1, 0, 1, 1]);
  assert.equal(r.judged.ok, false);
  // The conversation itself still holds what was heard.
  assert.match(ok(await s.owner.voice("session_get", { id: a.s.id })).session.turns.map((v) => v.text).join(), /ಆಡ್ಸ್/);
  // Without native acceptance, Kannada cannot be marked as tested for calls. Another language needs a person's own conversation in it.
  const rev = async () => ok(await s.owner.voice("workspace_get")).rev, evidence = "Someone listened to it carefully";
  refused(await s.owner.voice("language_check", { rev: await rev(), data: { language: "Kannada", enabled: true, tested: true, evidence } }), /Native Kannada speakers have not accepted/);
  refused(await s.owner.voice("language_check", { rev: await rev(), data: { language: "English", enabled: true, tested: true, evidence } }), /No person has tested a conversation in English/);
  const call = ok(await s.owner.voice("testcall_get"));
  assert.equal(call.ready, false);
  assert.equal(call.steps[0].ok, false);
  refused(await s.owner.voice("testcall_save", { data: { id: "none", tester: "A", checks: Object.fromEntries(["sound", "language", "consent", "disclosure", "interrupt", "end", "status", "crm", "failure"].map((k) => [k, "yes"])) } }), /real call/);
  ok(await s.owner.voice("session_delete", { id: a.s.id }));
  assert.equal(ok(await s.owner.voice("tests_get")).tests.length, 0);
});
test("the owner sees and controls the local AI; the CRM works when it is away", async (t) => {
  const s = await studio(t), asked = [];
  assert.equal(ok(await s.owner.voice("service_get")).manager.state, "none");
  const manager = http.createServer((req, res) => {
    asked.push(req.method + " " + req.url);
    const right = req.headers.authorization === "Bearer " + s.engine.config.token;
    res.writeHead(right ? 200 : 401, { "Content-Type": "application/json" });
    res.end(JSON.stringify(req.method === "GET" ? { on: true, models: {}, parts: [{ name: "llm", state: "ready", restarts: 1 }], resources: null, events: [{ at: 1, text: "first" }, { at: 2, text: "second" }] } : { ok: true }));
  }).listen(0, "127.0.0.1");
  await once(manager, "listening");
  t.after(() => manager.close());
  s.engine.config.service = "http://127.0.0.1:" + manager.address().port;
  const d = ok(await s.owner.voice("service_get"));
  assert.deepEqual([d.manager.state, d.parts[0].name, d.events[0].text], ["ok", "llm", "second"]);
  assert.doesNotMatch(JSON.stringify(d), new RegExp(s.engine.config.token), "the secret stays on the server");
  ok(await s.owner.voice("service_do", { data: { what: "restart", name: "llm" } }));
  refused(await s.owner.voice("service_do", { data: { what: "restart" } }), /Choose/);
  assert.ok(asked.includes("POST /restart?name=llm"));
  // Someone is talking: stopping needs a confirmation.
  const a = await s.talk();
  refused(await s.owner.voice("service_do", { data: { what: "off" } }), /conversation is running/);
  a.e.end();
  await a.over();
  manager.close();
  manager.closeAllConnections();
  await once(manager, "close").catch(() => {});
  assert.equal(ok(await s.owner.voice("service_get")).manager.state, "away");
  refused(await s.owner.voice("service_do", { data: { what: "on" } }), /not running/);
  assert.ok(ok(await s.owner.voice("overview")), "the rest works");
});
test("the manager is offered only beside a local engine", () => {
  const token = "x".repeat(32);
  assert.equal(engineConfig({ CRM_VOICE_ENGINE_URL: "http://127.0.0.1:8765", CRM_VOICE_ENGINE_TOKEN: token }).service, "http://127.0.0.1:8764");
  assert.equal(engineConfig({ CRM_VOICE_ENGINE_URL: "https://voice.example.com", CRM_VOICE_ENGINE_TOKEN: token }).service, "");
});
