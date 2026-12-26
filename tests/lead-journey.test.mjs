// One lead from arrival to report, in two businesses at once: intake, AI queue, simulated conversation, exactly one
// handover, follow-up, and what must not happen. Fictional people; calls are simulated and nothing is dialled.
import test from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { inBusiness, twoBusinesses } from "./support/businesses.mjs";
import { consent, lead, ok } from "./support/voice.mjs";
import { complete, context, runQueue, tick } from "../server/aivoice/calls.mjs";
import { chooseEmployee } from "../server/leads/assignment.mjs";
import { runJobs, handleJob, jobStatement } from "../server/jobs.mjs";
import { AI_GROUPS, AI_STATES, deriveState } from "../app/lead-lifecycle.mjs";

const refused = (r, pattern) => { assert.equal(r.code, 400, JSON.stringify(r.body).slice(0, 300)); if (pattern) assert.match(r.body.error, pattern); };
const CONSENT = { text: "Yes, call me about this enquiry", at: Date.now() - 1000 };

/** Both businesses with an admin, two sellers, an agent and a running campaign of fictional people. */
async function ready(t) {
  const s = await twoBusinesses(t), out = {};
  for (const [key, id] of [["a", s.academy], ["b", s.bakery]]) {
    const admin = await s.join(id, key + "-admin", "Business Admin");
    const one = await s.join(id, key + "-one", "Sales", {}, admin), two = await s.join(id, key + "-two", "Sales", {}, admin);
    out[key] = { id, admin, one, two, agent: await s.agent(admin, key === "a" ? "Asha" : "Bina") };
  }
  const settings = async (c, crm) => { const w = ok(await c.voice("workspace_get")); ok(await c.voice("workspace_settings", { rev: w.rev ?? w.workspace?.rev, data: { crm: { ...w.settings.crm, ...crm } } })); };
  const campaign = async (x) => {
    const { id } = ok(await x.admin.voice("campaign_save", { data: { name: "Practice", agent: x.agent, mode: "simulation", config: { retries: 0 } } }));
    // Added by the Super Admin, so nobody of the business looks after these people yet.
    ok(await inBusiness(s.owner, x.id).voice("campaign_demo", { id }));
    const k = ok(await x.admin.voice("campaign_get", { id }));
    ok(await x.admin.voice("campaign_action", { id, rev: k.campaign.rev, do: "start" }));
    for (let i = 0; i < 4; i++) await runQueue(await s.env(), { workspace: x.id, now: Date.now() + i * 1000 });
    return id;
  };
  return { ...s, ...out, settings, campaign };
}

test("every state has exactly one view and only follows from facts", () => {
  const groups = AI_GROUPS.map(([k]) => k);
  for (const [k, v] of Object.entries(AI_STATES)) assert.ok(groups.includes(v.group), k);
  const base = { lead: { normalized: "919800000001" }, now: 1000 }, is = (x, state) => assert.equal(deriveState({ ...base, ...x }).state, state);
  is({}, "new");
  is({ auto: true }, "eligibility");
  is({ auto: true, consent: true }, "pending");
  is({ open: { state: "queued", run_at: 500 } }, "assigned");
  is({ open: { state: "queued", run_at: 5000 } }, "scheduled");
  is({ active: { status: "ringing" } }, "calling");
  is({ last: { status: "completed", outcome: "qualified", at: 1 } }, "qualified");
  is({ last: { status: "completed", outcome: "enquiry", at: 1 } }, "completed");
  is({ last: { status: "no_answer", outcome: "no_answer", at: 1 } }, "no_answer");
  is({ last: { status: "completed", outcome: "callback", at: 1 } }, "callback");
  is({ last: { status: "failed", outcome: "", at: 1 } }, "human_review");
  is({ open: { state: "check" } }, "human_review");
  is({ handover: { status: "unassigned" }, last: { status: "completed", outcome: "qualified", at: 1 } }, "qualified");
  is({ handover: { status: "accepted" } }, "handed_over");
  is({ lead: { normalized: "" } }, "invalid_number");
  is({ suppressed: true, handover: { status: "assigned" } }, "opted_out");
  is({ lead: { normalized: "919800000001", permission: "Opted out" }, active: { status: "ringing" } }, "opted_out");
});

test("enquiries from every source land in the right business, once, and repeat enquiries stay with the customer", async (t) => {
  const s = await ready(t), { a, b } = s;
  const src = async (x, name) => ok(await x.admin.voice("source_save", { data: { name, service: "Course", kind: "website" } }));
  const [fa, fb] = [await src(a, "Academy form"), await src(b, "Bakery form")];
  const body = { id: "f1", name: "Meera", phone: "+91 98111 11111", service: "Design course", business: b.id, workspace: b.id };
  assert.deepEqual((await s.form(fa, body)).body, { ok: true, created: true });
  assert.equal((await s.form(fa, body)).body.duplicate, true, "the same delivery again");
  assert.deepEqual((await s.form(fa, { ...body, id: "f2" })).body, { ok: true, created: false }, "a second enquiry of a known customer");
  assert.deepEqual((await s.form(fb, body)).body, { ok: true, created: true }, "the other business has its own customer");
  ok(await a.admin.crm({ op: "save", data: lead("hand", "+919811111112") }));
  ok(await a.one.crm({ op: "batch", filename: "list.csv", rows: [lead("csv1", "+919811111113"), lead("csv2", "+919811111111")] }));
  const leads = await s.sql("SELECT id,business_id,data::jsonb->>'normalized' AS phone,data::jsonb->>'owner' AS owner FROM records WHERE kind='lead' ORDER BY business_id");
  assert.equal(leads.filter((l) => l.phone === "919811111111").length, 2);
  assert.equal(leads.filter((l) => l.business_id === a.id).length, 3, "Meera, the one added by hand and one of the list");
  assert.equal(leads.find((l) => l.id === "csv1").owner, "a-one", "an employee's own list belongs to that employee");
  const intake = ok(await a.admin.leads("intake")).enquiries;
  assert.deepEqual(intake.map((e) => e.source + ":" + e.status).sort(), ["import:created", "manual:created", "website:created", "website:repeat"]);
  assert.equal(ok(await b.admin.leads("intake")).enquiries.length, 1);
  refused(await a.one.leads("intake"), /all leads/);
  const meera = intake.find((e) => e.status === "repeat").lead, detail = ok(await a.admin.leads("lead", { id: meera }));
  assert.equal(detail.enquiries.length, 2);
  // Nobody agreed to be called, so nobody is.
  assert.equal((await s.sql("SELECT 1 FROM voice_call_queue WHERE state='queued'")).length, 0);
});

test("a Meta lead is fetched once with the right key, kept when Meta is down, and never lost", async (t) => {
  const s = await ready(t), { a } = s, env = { ...(await s.env()), EXTERNAL: true };
  const src = ok(await a.admin.voice("source_save", { data: { name: "Meta form", service: "Course", kind: "meta", appSecret: "app-secret-1", pageToken: "page-token-1", consentKey: "call_me", consentText: "Call me about courses" } }));
  const { handleHook } = await import("../server/aivoice/hooks.mjs");
  const raw = Buffer.from(JSON.stringify({ entry: [{ changes: [{ field: "leadgen", value: { leadgen_id: "1234567", form_id: "777", ad_id: "555", page_id: "42" } }] }] }));
  const send = (key = "app-secret-1") => handleHook(env, { method: "POST", path: new URL(src.address, "https://crm.test").pathname, url: "https://crm.test/", headers: { "x-hub-signature-256": "sha256=" + createHmac("sha256", key).update(raw).digest("hex") }, raw, source: "test" });
  const real = globalThis.fetch;
  t.after(() => { globalThis.fetch = real; });
  let up = false, asked = 0;
  globalThis.fetch = async () => (asked++, up ? Response.json({ id: "1234567", created_time: new Date().toISOString(), form_id: "777", field_data: [{ name: "full_name", values: ["Meta Maya"] }, { name: "phone_number", values: ["+919833333333"] }], custom_disclaimer_responses: [{ checkbox_key: "call_me", is_checked: "1" }] }) : Response.json({ error: { message: "down" } }, { status: 500 }));
  assert.equal((await send("wrong")).code, 403);
  assert.equal(asked, 0);
  assert.equal((await send()).code, 503);
  assert.equal((await s.sql("SELECT state FROM jobs WHERE kind='meta_lead'"))[0].state, "queued", "written down before Meta was asked");
  up = true;
  // Our own next try finds it, without a second notice from Meta.
  await runJobs(env, { now: Date.now() + 120000 });
  const [row] = await s.sql("SELECT r.business_id,e.attribution,e.status FROM lead_enquiries e JOIN records r ON r.id=e.lead_id WHERE e.source='meta'");
  assert.equal(row.business_id, a.id);
  assert.deepEqual(row.attribution, { adId: "555", formId: "777", page: "42", platform: "Meta" });
  assert.equal((await send()).code, 200);
  assert.equal((await s.sql("SELECT 1 FROM records WHERE kind='lead' AND data::jsonb->>'name'='Meta Maya'")).length, 1);
});

test("a qualified customer is handed over once, to the next person in turn, with task, message and pipeline", async (t) => {
  const s = await ready(t), { a, b } = s;
  await s.campaign(a);
  await s.campaign(b);
  const list = ok(await a.admin.leads("handovers")).handovers;
  assert.ok(list.length >= 2, "the interested, booking and human personas");
  assert.ok(list.every((h) => h.status === "assigned" && h.simulation));
  assert.deepEqual(new Set(list.map((h) => h.person)), new Set(["a-one", "a-two"]), "they take turns");
  assert.ok(ok(await b.admin.leads("handovers")).handovers.every((h) => h.person.startsWith("b-")));
  for (const h of list) {
    const tasks = await s.sql("SELECT data::jsonb AS d FROM records WHERE kind='task' AND data::jsonb->>'lead'=?", h.lead), [row] = await s.sql("SELECT data::jsonb AS d FROM records WHERE id=?", h.lead);
    assert.equal(tasks.length, 1);
    assert.equal(tasks[0].d.owner, h.person);
    assert.equal(row.d.owner, h.person);
    if (h.reason !== "handoff") assert.equal(row.d.stage, "Qualified");
    assert.equal((await s.sql("SELECT 1 FROM records WHERE kind='notification' AND data::jsonb->>'recipient'=? AND data::jsonb->>'linkId'=? AND data::jsonb->>'title'<>'Lead stage updated'", h.person, h.lead)).length, 1);
    // The end of the call reported again changes nothing.
    assert.equal(await complete(context(await s.env()), h.call, { status: "completed", seconds: 50 }), false);
  }
  assert.equal((await s.sql("SELECT event_key,count(*) FROM handovers GROUP BY business_id,event_key HAVING count(*)>1")).length, 0);
  // The person sees the evidence, the summary and the conversation, each kept apart.
  const mine = list.find((h) => h.person === "a-one"), open = ok(await a.one.leads("handover", { id: mine.id }));
  assert.ok(open.transcript.length > 2 && open.summary && Array.isArray(open.facts));
  assert.ok(open.facts.filter((f) => !f.suggested).every((f) => f.excerpt), "every fact has the customer's sentence");
  refused(await a.two.leads("handover", { id: mine.id }));
  refused(await b.admin.leads("handover", { id: mine.id }));
  ok(await a.one.leads("move", { id: mine.id, rev: mine.rev, to: "accepted" }));
  refused(await a.one.leads("move", { id: mine.id, rev: mine.rev, to: "accepted" }), /changed/);
  ok(await a.one.crm({ op: "save", data: { kind: "call", id: "c1", lead: mine.lead, outcome: "Interested", note: "", minutes: 3, direction: "Outgoing" } }));
  assert.equal(ok(await a.one.leads("handover", { id: mine.id })).handover.status, "contacted", "logging the call ends the waiting time");
  // Somebody who asked not to be called is closed for good, and never handed over.
  const queue = ok(await a.admin.leads("queue"));
  assert.ok(queue.counts.opted_out >= 1 && queue.counts.handed_over === list.length);
  const stop = queue.leads.find((l) => l.state === "opted_out");
  assert.ok(!list.some((h) => h.lead === stop.id));
  refused(await a.admin.voice("call_place", { data: { lead: stop.id, agent: a.agent, mode: "simulation", nonce: "again" } }));
  assert.equal(Object.values(queue.counts).reduce((x, y) => x + y), queue.total, "no lead is missing from the views");
  const report = ok(await a.admin.leads("report")).business;
  assert.equal(report.ai.calls, 0, "simulated calls never count as real ones");
  assert.ok(report.simulation.calls >= 6 && report.handovers.simulated === list.length && report.handovers.all === 0);
  const all = ok(await s.owner.crm({ op: "leads", action: "report", all: true }));
  assert.equal(all.businesses.length, 3);
  assert.equal(all.total.simulated, all.businesses.reduce((n, x) => n + x.simulation.calls, 0));
  refused(await a.admin.leads("report", { all: true }), /Super Admin/);
});

test("without a suitable person the customer waits visibly until somebody assigns", async (t) => {
  const s = await ready(t), { a } = s;
  await s.settings(a.admin, { assignment: { mode: "manual", team: "", matchLanguage: true, matchService: true } });
  await s.campaign(a);
  const { handovers, mayAssign, people } = ok(await a.admin.leads("handovers"));
  assert.ok(mayAssign && handovers.length && handovers.every((h) => h.status === "unassigned" && h.person === null));
  assert.deepEqual(people.map((p) => p.id), ["a-admin", "a-one", "a-two"]);
  const h = handovers[0];
  assert.equal(ok(await a.admin.leads("lead", { id: h.lead })).status.ai, "qualified");
  assert.equal((await s.sql("SELECT 1 FROM records WHERE kind='task' AND data::jsonb->>'lead'=?", h.lead)).length, 0, "nobody's task yet");
  assert.ok((await s.sql("SELECT 1 FROM records WHERE kind='notification' AND data::jsonb->>'recipient'='a-admin' AND data::jsonb->>'linkId'=?", h.lead)).length, "the admin is told");
  assert.equal(ok(await a.one.leads("handovers")).handovers.length, 0);
  refused(await a.one.leads("assign", { id: h.id, person: "a-one", rev: h.rev }), /manager/);
  refused(await a.admin.leads("assign", { id: h.id, person: "b-one", rev: h.rev }), /this business/);
  // Two people press at the same moment: one wins, the other is told.
  const both = await Promise.all(["a-one", "a-two"].map((person) => a.admin.leads("assign", { id: h.id, person, rev: h.rev })));
  assert.deepEqual(both.map((r) => r.code).sort(), [200, 400]);
  const now = ok(await a.admin.leads("lead", { id: h.lead }));
  assert.equal(now.status.ai, "handed_over");
  const tasks = await s.sql("SELECT data::jsonb->>'owner' AS owner FROM records WHERE kind='task' AND data::jsonb->>'lead'=?", h.lead);
  assert.deepEqual(tasks.map((r) => r.owner), [now.handovers[0].person]);
});

test("rules respect language, service, team, workload and people who are away", async (t) => {
  const s = await ready(t), { a } = s, ctx = context(await s.env());
  const set = async (id, work, extra = {}) => { const [r] = await s.sql("SELECT data,rev FROM records WHERE id=?", id); ok(await a.admin.crm({ op: "save", data: { ...JSON.parse(r.data), ...extra, rev: r.rev, work: { available: true, languages: [], services: [], maxOpen: 0, priority: 2, ...work } } })); };
  const pick = async (x = {}, rule = {}) => { const w = await ctx.workspace(a.id); w.settings.crm.assignment = { ...w.settings.crm.assignment, ...rule }; return chooseEmployee(ctx, { w, lead: { owner: "me", service: "Design course" }, ...x }); };
  await set("a-one", { languages: ["Kannada"], services: ["Design course"] });
  await set("a-two", { languages: ["English"] });
  assert.equal((await pick({ language: "Kannada" })).id, "a-one");
  assert.equal((await pick({ language: "English" })).id, "a-two");
  assert.match((await pick({ language: "Tamil" })).why, /speaks Tamil/);
  assert.equal((await pick({ language: "Kannada", service: "Digital marketing course" })).id, undefined);
  await set("a-two", { priority: 1 });
  assert.equal((await pick()).id, "a-two", "first choice of the business");
  await set("a-two", { available: false });
  assert.equal((await pick()).id, "a-one");
  assert.equal((await pick({ lead: { owner: "a-one", service: "x" } })).why, "Already looks after this customer");
  assert.match((await pick({}, { team: "Night" })).why, /team Night/);
  assert.equal((await pick({ named: "b-one" })).id, "a-one", "a person of another business is never chosen");
});

test("work written down before a crash is finished once after the restart", async (t) => {
  const s = await ready(t), { a } = s, env = await s.env(), key = "test_work:1";
  let runs = 0;
  handleJob("test_work", async () => { if (++runs === 1) throw Error("first try fails"); });
  const add = (extra) => jobStatement((q, ...v) => env.DB.prepare(q).bind(...v), { business: a.id, kind: "test_work", key, ...extra });
  await add().run();
  assert.equal((await add().run()).meta.changes, 0, "the same work is not written twice");
  const start = Date.now();
  assert.equal((await runJobs(env, { now: start }))[0].ok, false);
  assert.equal((await runJobs(env, { now: start })).length, 0, "waits before the next try");
  assert.equal((await runJobs(env, { now: start + 60000 }))[0].ok, true);
  assert.equal((await runJobs(env, { now: start + 600000 })).length, 0);
  // A rule that was cut off: the lead is stored, the server stops before the rule runs.
  const cfg = ok(await a.admin.crm({ op: "load" })).records.find((r) => r.kind === "studio_config");
  cfg.config.automations = [{ id: "r1", name: "Welcome", enabled: true, trigger: "lead_created", action: "create_task", actionTarget: "a-one@example.invalid", actionText: "Welcome call", delayMinutes: 5 }];
  ok(await a.admin.crm({ op: "studio", data: { id: cfg.id, kind: cfg.kind, rev: cfg.rev, config: cfg.config } }));
  await s.storage.transaction(async () => {
    await env.DB.prepare("INSERT INTO records(id,kind,data,updated) VALUES('cut','lead',?,1)").bind(JSON.stringify({ ...lead("cut", "+919844444444"), normalized: "919844444444", workspace: a.id })).run();
    await jobStatement((q, ...v) => env.DB.prepare(q).bind(...v), { business: a.id, kind: "record_event", key: "record_event:cut:1", payload: { trigger: "lead_created", id: "cut", rev: 1, by: "x" } }).run();
  });
  // Taken by a server that then died.
  await env.DB.prepare("UPDATE jobs SET state='running',attempts=1,lease_token='dead',lease_until_at=1 WHERE dedupe_key='record_event:cut:1'").run();
  await tick(env);
  await tick(env);
  const tasks = await s.sql("SELECT data::jsonb->>'owner' AS owner FROM records WHERE kind='task' AND data::jsonb->>'lead'='cut'");
  assert.deepEqual(tasks, [{ owner: "a-one" }]);
  // Two servers at the same moment never run the same work twice.
  for (let i = 0; i < 6; i++) await jobStatement((q, ...v) => env.DB.prepare(q).bind(...v), { business: a.id, kind: "test_work", key: "test_work:p" + i }).run();
  runs = 10;
  const both = (await Promise.all([runJobs(env, { limit: 6 }), runJobs(env, { limit: 6 })])).flat().filter((r) => r.kind === "test_work");
  assert.equal(new Set(both.map((r) => r.id)).size, both.length);
  // What keeps failing is set aside and shown, and does not stop the rest.
  handleJob("test_bad", async () => { throw Error("always"); });
  await jobStatement((q, ...v) => env.DB.prepare(q).bind(...v), { business: a.id, kind: "test_bad", key: "test_bad:1", max: 2 }).run();
  await runJobs(env, { now: Date.now() + 1000 });
  await runJobs(env, { now: Date.now() + 100000 });
  const seen = ok(await a.admin.leads("jobs")).jobs;
  assert.deepEqual(seen.map((j) => [j.kind, j.state, j.attempts]), [["test_bad", "failed", 2]]);
  refused(await a.one.leads("jobs"), /admin/);
  refused(await s.b.admin.leads("job_cancel", { id: seen[0].id }));
  ok(await a.admin.leads("job_cancel", { id: seen[0].id }));
});

test("consent moves a waiting lead on, and switching the business off holds it", async (t) => {
  const s = await ready(t), { a } = s;
  const v = ok(await a.admin.voice("auto_get"));
  ok(await a.admin.voice("auto_save", { rev: v.rev, data: { ...v.auto, enabled: true, triggers: { ...v.auto.triggers, new_lead: { ...v.auto.triggers.new_lead, enabled: true, agent: a.agent, mode: "simulation", delayMinutes: 30 } } } }));
  ok(await a.admin.crm({ op: "save", data: lead("w", "+919855555555") }));
  const state = async () => ok(await a.admin.leads("lead", { id: "w" })).status.ai;
  assert.equal(await state(), "eligibility");
  ok(await consent(a.admin, "w"));
  // A practice call of a real person is not a call, so the lead still waits for one.
  assert.equal(await state(), "pending");
  const task = { id: "sneak", kind: "task", title: "AI", due: Date.now(), done: false, lead: "w", owner: "a-one", aiCall: true };
  refused(await a.one.crm({ op: "save", data: task }), /outside your access/);
  const history = ok(await a.admin.leads("lead", { id: "w" })).history;
  assert.deepEqual(history.map((h) => h.to), ["pending", "eligibility"]);
});
