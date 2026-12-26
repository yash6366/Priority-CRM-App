// Calls employees make with their own phone: call session, recording, resumable upload, local analysis, separation.
import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { createHash } from "node:crypto";
import { backend, lead } from "./support/fixture.mjs";
import { twoBusinesses } from "./support/businesses.mjs";
import { ok } from "./support/voice.mjs";
import { STUDIO_CONFIG_ID, defaultStudioConfig, normalizeStudioConfig } from "../app/config-studio.mjs";
import { normalizeRecording } from "../app/recordings.mjs";
import { pieces, provenItems, provenSummary } from "../server/call-analysis.mjs";
import { runJobs } from "../server/jobs.mjs";

const rights = (more = {}) => ({ access: { scope: "own", team: "", modules: { calls: { create: true, read: true, edit: true, delete: false, export: false, listen: true, transcript: true, aiReview: true, download: false, ...more } } } });
const sha = (b) => createHash("sha256").update(b).digest("hex");
const m4a = (size, fill = 7) => { const b = Buffer.alloc(size, fill); b.write("ftypM4A ", 4, "latin1"); return b; };
/** One raw upload, as the phone sends it. */
const send = (port, c, params, bytes, { business, confirmed = "yes" } = {}) => new Promise((resolve, reject) => {
  const q = new URLSearchParams({ ...params, ...(business ? { business } : {}) });
  const req = http.request({ hostname: "127.0.0.1", port, path: "/api/voice?" + q, method: "POST", headers: { host: "crm.test", origin: "https://crm.test", "x-priority": "1", "x-confirmed": confirmed, cookie: c.cookie, "content-type": "application/octet-stream", "content-length": bytes.length } }, async (res) => {
    const parts = []; for await (const x of res) parts.push(x);
    resolve({ code: res.statusCode, body: JSON.parse(Buffer.concat(parts).toString()) });
  });
  req.on("error", reject); req.end(bytes);
});
const session = (extra = {}) => ({ state: "dialling", number: "9876543210", startedAt: Date.now() - 60000, source: "app", simWanted: { slot: 2, label: "Work SIM" }, ...extra });
const dial = (id, l, s = {}) => ({ op: "save", data: { id, kind: "call", lead: l, outcome: "Dialling", note: "", minutes: 0, direction: "Outgoing", session: session(s) } });

test("a call exists before it is dialled, counts only once it took place and is completed by its employee alone", async (t) => {
  const { owner, staff, storage } = await backend(t), asha = await staff("asha"), ravi = await staff("ravi", { access: { scope: "all", team: "", modules: {} } });
  const config = defaultStudioConfig();
  config.automations = [{ id: "after-call", name: "After a call", enabled: true, trigger: "call_logged", conditionStage: "", conditionService: "", action: "create_task", actionTarget: "", actionText: "Follow up", delayMinutes: 60 }];
  ok(await owner.crm({ op: "studio", data: { id: STUDIO_CONFIG_ID, kind: "studio_config", config } }));
  ok(await owner.crm({ op: "save", data: lead("lead-a", "asha", "9876543210") }));
  const call = ok(await asha.crm(dial("call-0001", "lead-a"))).saved[0];
  const tasks = async () => (await storage.DB.prepare("SELECT count(*)::int AS n FROM records WHERE kind='task'").first()).n;
  assert.equal(call.session.state, "dialling");
  assert.equal(await tasks(), 0, "dialling alone starts no rule");
  const started = Date.now() - 50000, end = { op: "call", data: { id: "call-0001", outcome: "Connected", minutes: 0.5, session: { state: "ended", startedAt: started, endedAt: started + 30000, sim: { slot: 1, label: "Airtel" } }, recording: { state: "awaiting_authorization", source: "native_dialer" } } };
  assert.match((await ravi.crm(end)).body.error, /Only the employee who made this call/);
  const done = ok(await asha.crm(end)).saved[0];
  assert.deepEqual([done.session.number, done.session.source], ["9876543210", "app"], "the dialled number stays");
  assert.deepEqual([done.outcome, done.session.sim.slot, done.session.simWanted.slot, done.created, done.recording.state], ["Connected", 1, 2, started, "awaiting_authorization"]);
  assert.equal(await tasks(), 1);
  // The same message again after a lost answer.
  const again = ok(await asha.crm(end)).saved[0];
  assert.equal(again.rev, done.rev);
  assert.equal(await tasks(), 1);
  // A finished call cannot be rewritten, and a future time is not believed.
  assert.equal(ok(await asha.crm({ op: "call", data: { id: "call-0001", outcome: "Sold", session: { state: "not_placed" } } })).saved[0].outcome, "Connected");
  ok(await asha.crm(dial("call-0002", "lead-a", { startedAt: Date.now() + 9e9 })));
  assert.ok(ok(await asha.crm({ op: "call", data: { id: "call-0002", outcome: "Connected", session: { state: "ended", endedAt: Date.now() + 9e9 } } })).saved[0].created <= Date.now());
  // The phone may not claim what only the server knows.
  assert.equal((await asha.crm({ op: "call", data: { id: "call-0002", recording: { state: "uploaded" } } })).code, 400);
});

test("a recording needs consent, arrives once, belongs to one call and can be sent in parts", async (t) => {
  const { owner, staff, storage, port } = await backend(t), asha = await staff("asha", rights()), quiet = await staff("quiet", rights({ listen: false, transcript: false, aiReview: false }));
  ok(await owner.crm({ op: "save", data: lead("lead-a", "asha", "9876543210") }));
  ok(await owner.crm({ op: "save", data: lead("lead-b", "asha", "9876543211") }));
  for (const [id, l] of [["call-0001", "lead-a"], ["call-0002", "lead-b"], ["call-0003", "lead-a"]]) ok(await asha.crm(dial(id, l, { state: "ended" })));
  const small = m4a(5000), base = { call: "call-0001", v: "0", ext: "m4a", source: "native_dialer", match: "auto", agreed: String(Date.now() - 1000) };
  assert.match((await send(port, asha, base, small, { confirmed: "no" })).body.error, /consent/);
  assert.match((await send(port, asha, { ...base, source: "voip" }, small)).body.error, /not available yet/);
  assert.match((await send(port, quiet, base, small)).body.error, /outside your access/);
  const saved = await send(port, asha, base, small);
  assert.equal(saved.code, 200, JSON.stringify(saved.body));
  assert.deepEqual([saved.body.audio.by, saved.body.audio.match, saved.body.saved], ["native_dialer", "auto", true]);
  assert.equal((await send(port, asha, base, small)).body.saved, true, "a repeated upload is confirmed, not refused");
  assert.match((await send(port, asha, { ...base, v: "1" }, m4a(5000, 9))).body.error, /already has a recording/);
  assert.match((await send(port, asha, { ...base, call: "call-0002" }, small)).body.error, /attached to another call/);
  const record = async (id) => JSON.parse((await storage.DB.prepare("SELECT data FROM records WHERE id=?").bind(id).first()).data);
  assert.equal((await record("call-0001")).recording.state, "uploaded");
  // A late report of the phone does not take that back.
  assert.equal(ok(await asha.crm({ op: "call", data: { id: "call-0001", recording: { state: "pending_upload" } } })).saved[0].recording.state, "uploaded");

  // Nine megabytes in three parts. The connection breaks after the first; the phone asks what is there and goes on.
  const big = m4a(9000000), id = sha(big), cut = [big.subarray(0, 3500000), big.subarray(3500000, 7000000), big.subarray(7000000)], part = (n, bytes = cut[n]) => send(port, asha, { call: "call-0002", v: "0", ext: "m4a", sha: id, part: String(n), source: "native_dialer" }, bytes);
  assert.equal((await part(0)).code, 200);
  const join = { action: "assemble", id: "call-0002", version: 0, name: "recording.m4a", sha: id, parts: 3, consent: true, source: "native_dialer", match: "employee" };
  const early = await asha.request("/api/voice", join);
  assert.equal(early.body.code, "parts_missing");
  assert.deepEqual(ok(await asha.request("/api/voice", { action: "parts", id: "call-0002", sha: id, consent: true, source: "native_dialer" })).parts, [{ part: 0, size: 3500000 }]);
  await part(1); await part(1); await part(2);
  assert.equal(ok(await asha.request("/api/voice", join)).audio.sha256, id);
  assert.equal(ok(await asha.request("/api/voice", join)).saved, true);
  assert.equal((await storage.DB.prepare("SELECT count(*)::int AS n FROM recording_parts").first()).n, 0);
  assert.equal((await storage.DB.prepare("SELECT count(*)::int AS n FROM media WHERE name LIKE 'audio-part/%'").first()).n, 0);
  // A damaged part is noticed by its fingerprint.
  const other = m4a(4000000, 3), oid = sha(other);
  await send(port, asha, { call: "call-0003", v: "0", ext: "m4a", sha: oid, part: "0" }, m4a(4000000, 4));
  assert.match((await asha.request("/api/voice", { ...join, id: "call-0003", sha: oid, parts: 1, source: "manual" })).body.error, /damaged/);
  // Long recordings are fetched in parts, and listening needs its own right.
  const heard = await asha.request("/api/voice", { action: "audio", id: "call-0002", from: 7000000 });
  assert.equal(heard.code, 200);
  assert.equal(ok(await asha.request("/api/voice", { action: "history", lead: "lead-b" })).calls[0].recording.state, "uploaded");
  assert.match((await quiet.request("/api/voice", { action: "history", lead: "lead-b" })).body.error, /outside your access/);
  // Removing it frees the call again and says so.
  ok(await owner.request("/api/voice", { action: "erase", id: "call-0001", version: 1, confirm: true }));
  assert.equal((await record("call-0001")).recording.state, "unavailable");
});

test("the business decides which recordings are accepted and how long the sound is kept", async (t) => {
  const { owner, staff, storage, port } = await backend(t), asha = await staff("asha", rights());
  ok(await owner.crm({ op: "save", data: lead("lead-a", "asha", "9876543210") }));
  ok(await asha.crm(dial("call-0001", "lead-a", { state: "ended" })));
  let rev;
  const policy = async (recording) => { rev = ok(await owner.crm({ op: "studio", data: { id: STUDIO_CONFIG_ID, kind: "studio_config", ...(rev ? { rev } : {}), config: { ...defaultStudioConfig(), recording } } })).saved?.[0]?.rev; };
  await policy({ nativeImport: false });
  const up = (source) => send(port, asha, { call: "call-0001", v: "0", ext: "m4a", source }, m4a(5000));
  assert.match((await up("native_dialer")).body.error, /switched off/);
  assert.equal((await up("manual")).code, 200);
  assert.match((await asha.request("/api/voice", { action: "overview" })).body.error, /Only an admin/);
  const o = ok(await owner.request("/api/voice", { action: "overview" }));
  assert.equal(o.businesses.find((b) => b.id === "main").stored.n, 1);
  // Thirty days for the sound, a year for the written record.
  await storage.DB.prepare("UPDATE call_reviews SET data=jsonb_set(jsonb_set(data::jsonb,'{audio,at}',to_jsonb(?::bigint)),'{transcript}','\"kept\"')::text").bind(Date.now() - 31 * 86400000).run();
  await storage.DB.prepare("UPDATE records SET data=jsonb_set(data::jsonb,'{config,recording,audioDays}','30')::text WHERE kind='studio_config'").run();
  await storage.DB.prepare("UPDATE maintenance SET updated=0 WHERE job='recording-retention'").run();
  ok(await owner.crm({ op: "load" }));
  const kept = JSON.parse((await storage.DB.prepare("SELECT data FROM call_reviews").first()).data);
  assert.deepEqual([kept.audio, kept.transcript], [undefined, "kept"]);
  assert.equal((await storage.DB.prepare("SELECT count(*)::int AS n FROM media WHERE name LIKE 'audio/%'").first()).n, 0);
  assert.deepEqual([normalizeRecording({ audioDays: 900 }, 365).audioDays, normalizeRecording({ analysis: "cloud" }).analysis, normalizeStudioConfig({ security: { retentionDays: 60 } }).recording.audioDays], [365, "manual", 60]);
});

test("recordings of one business cannot be reached from another", async (t) => {
  const b = await twoBusinesses(t), { owner, academy, bakery, join, port } = b;
  const all = { access: { scope: "all", team: "", modules: { ...rights().access.modules } } };
  const a = await join(academy, "tara", "Business Admin"), k = await join(bakery, "neel", "Business Admin");
  ok(await a.crm({ op: "save", data: lead("lead-a", "tara", "9876543210") }));
  ok(await a.crm(dial("call-0001", "lead-a", { state: "ended" })));
  assert.equal((await send(port, a, { call: "call-0001", v: "0", ext: "m4a" }, m4a(5000), { business: academy })).code, 200);
  for (const x of [{ action: "read", id: "call-0001" }, { action: "audio", id: "call-0001" }, { action: "history", lead: "lead-a" }, { action: "erase", id: "call-0001", version: 1, confirm: true }, { action: "process", id: "call-0001", version: 1, consent: true }]) {
    assert.equal((await k.request("/api/voice", { ...x, business: bakery })).code, 400, x.action);
    assert.equal((await k.request("/api/voice", { ...x, business: academy })).code, 400, x.action + " by naming the other business");
  }
  assert.match((await k.crm({ op: "call", data: { id: "call-0001", recording: { state: "unavailable" } } })).body.error, /not found/);
  const mine = ok(await k.request("/api/voice", { action: "overview", business: bakery }));
  assert.deepEqual(mine.businesses.map((x) => x.id), [bakery]);
  assert.equal(mine.businesses[0].stored.n, 0);
  assert.equal(mine.access.length, 0);
  for (const opened of [{}, { business: "main" }, { business: bakery }]) {
    const all = ok(await owner.request("/api/voice", { action: "overview", ...opened })).businesses;
    assert.equal(all.find((x) => x.id === academy).stored.n, 1);
    assert.ok(all.find((x) => x.id === "main") && all.find((x) => x.id === bakery), "every business, whichever is open");
  }
  assert.ok(all);
});

test("own services write down and read a recording; only what was said is suggested and only a person confirms it", async (t) => {
  let busy = true, asked = 0;
  const engine = http.createServer(async (req, res) => {
    const parts = []; for await (const x of req) parts.push(x);
    if (req.url.startsWith("/transcribe")) {
      assert.equal(req.headers.authorization, "Bearer " + "e".repeat(40));
      if (busy) return res.writeHead(429).end();
      return res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ seconds: 62, language: "kn", model: "test-ears", segments: [{ from: 1, to: 4, text: "ನಮಗೆ website ಬೇಕು, budget 30,000" }, { from: 62, to: 65, text: "ಬೆಲೆ ಜಾಸ್ತಿ ಆಯ್ತು" }] }));
    }
    asked++;
    assert.match(Buffer.concat(parts).toString(), /website/);
    const answer = { summary: "The customer wants a website for 30,000.", items: [
      { type: "requirement", field: "service", value: "Website", quote: "website ಬೇಕು" },
      { type: "requirement", field: "budget", value: "30000", quote: "budget 30,000" },
      { type: "requirement", field: "budget", value: "50000", quote: "budget 30,000" },
      { type: "requirement", field: "timeline", value: "Next week", quote: "by next week" },
      { type: "objection", value: "Finds it expensive", quote: "ಬೆಲೆ ಜಾಸ್ತಿ ಆಯ್ತು" } ] };
    res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ choices: [{ message: { content: JSON.stringify(answer) } }] }));
  });
  await new Promise((r) => engine.listen(0, "127.0.0.1", r));
  const address = "127.0.0.1:" + engine.address().port, before = process.env.CRM_VOICE_PRIVATE_HOSTS;
  process.env.CRM_VOICE_PRIVATE_HOSTS = address;
  t.after(() => { engine.close(); if (before === undefined) delete process.env.CRM_VOICE_PRIVATE_HOSTS; else process.env.CRM_VOICE_PRIVATE_HOSTS = before; });
  const { owner, staff, storage, port, server } = await backend(t, { dedicated: true, voiceEngine: { url: "http://" + address, token: "e".repeat(40) } }), asha = await staff("asha", rights());
  const config = defaultStudioConfig();
  config.modules.aivoice.enabled = true;
  config.recording = normalizeRecording({ analysis: "auto" });
  ok(await owner.crm({ op: "studio", data: { id: STUDIO_CONFIG_ID, kind: "studio_config", config } }));
  const own = ok(await owner.voice("provider_save", { data: { kind: "llm", type: "own_model", name: "Own model", settings: { url: "http://" + address + "/v1", model: "local" } } }));
  ok(await owner.voice("provider_enable", { id: own.id }));
  ok(await owner.crm({ op: "save", data: lead("lead-a", "asha", "9876543210") }));
  ok(await asha.crm(dial("call-0001", "lead-a", { state: "ended" })));
  assert.equal((await send(port, asha, { call: "call-0001", v: "0", ext: "m4a", source: "native_dialer", match: "auto" }, m4a(5000))).code, 200);
  const state = async () => JSON.parse((await storage.DB.prepare("SELECT data FROM records WHERE id='call-0001'").first()).data).recording;
  assert.equal((await state()).state, "transcription_pending");
  await runJobs(server.environment ? await server.environment() : {});
  assert.equal(asked, 0, "the ordinary round leaves slow work alone");
  await server.runRecordings();
  assert.equal((await storage.DB.prepare("SELECT attempts FROM jobs WHERE kind='call_recording'").first()).attempts, 0, "a busy engine costs no attempt");
  assert.equal((await state()).state, "transcription_pending");
  busy = false;
  await storage.DB.prepare("UPDATE jobs SET run_at=0 WHERE kind='call_recording'").run();
  await server.runRecordings();
  assert.deepEqual((await state()).state, "analysed", JSON.stringify(await state()));
  const read = () => asha.request("/api/voice", { action: "read", id: "call-0001" }).then(ok);
  let r = await read();
  assert.match(r.transcript, /^\[0:01\] ನಮಗೆ website/);
  assert.equal(r.original.text, r.transcript);
  assert.deepEqual(r.insights.items.map((i) => [i.type, i.value, i.status]), [["requirement", "Website", "suggested"], ["requirement", "30000", "suggested"], ["objection", "Finds it expensive", "suggested"]]);
  const act = async (x) => ok(await asha.request("/api/voice", { id: "call-0001", version: r.version, consent: true, ...x }));
  assert.match((await asha.request("/api/voice", { action: "to_lead", id: "call-0001", version: r.version })).body.error, /Confirm a point first/);
  r = await act({ action: "item", item: "i1", decision: "confirm" });
  r = await act({ action: "item", item: "i2", decision: "correct", value: "35,000 including hosting" });
  r = await act({ action: "item", item: "i3", decision: "reject" });
  assert.deepEqual([r.insights.items[1].status, r.insights.items[1].suggested], ["corrected", "30000"]);
  r = await act({ action: "to_lead" });
  const note = JSON.parse((await storage.DB.prepare("SELECT data FROM records WHERE kind='note'").first()).data);
  assert.match(note.body, /Need \(service\): Website\nNeed \(budget\): 35,000 including hosting$/);
  // Correcting the transcript keeps the first written record.
  r = await act({ action: "text", text: "Corrected words" });
  assert.deepEqual([r.transcript, r.original.text.includes("website"), r.insights.outdated], ["Corrected words", true, true]);
  const h = ok(await asha.request("/api/voice", { action: "history", lead: "lead-a" })).calls[0];
  assert.deepEqual([h.confirmed.length, h.waiting, h.hasTranscript], [2, 0, true]);
});

test("what cannot be found in the call is not suggested", () => {
  const text = "[0:01] We need twenty posts a month\n[0:09] Call me on Monday";
  const items = provenItems([{ type: "requirement", field: "service", value: "20 posts a month", quote: "twenty posts a month" }, { type: "followup", value: "Call on Monday", quote: "Call me on Monday" }, { type: "followup", value: "Call on Tuesday", quote: "Call me on Tuesday" }, { type: "order", value: "x y", quote: "We need" }, null, { type: "quality", value: "Ask about the budget", quote: "" }], text);
  assert.deepEqual(items.map((i) => i.value), ["20 posts a month", "Call on Monday"]);
  assert.equal(provenSummary("They pay 90000 every month.", text), "");
  assert.ok(pieces("a".repeat(9000)).every((p) => p.length <= 3500));
});
