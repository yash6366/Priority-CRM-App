// Faults found in the full audit (docs/audit): access that widened by itself, rules that locked everyone out,
// edits that counted as stage changes, and stages of the business that the CRM did not know.
import test from "node:test";
import assert from "node:assert/strict";
import { backend, lead } from "./support/fixture.mjs";
import { resolve } from "../server/access.mjs";
import { INDUSTRY_PRESETS, STUDIO_CONFIG_ID, applyIndustryPreset, defaultStudioConfig, memberAccess, normalizeStudioConfig, pipelineOf } from "../app/config-studio.mjs";
import { newLead, readCSV } from "../app/crm-utils.mjs";

const load = async (c) => (await c.crm({ op: "load" })).body;
const get = async (c, id) => (await load(c)).records.find((r) => r.id === id);
const configure = async (owner, change) => {
  const old = await get(owner, STUDIO_CONFIG_ID), config = normalizeStudioConfig(old?.config);
  return owner.crm({ op: "studio", data: { id: STUDIO_CONFIG_ID, kind: "studio_config", rev: old?.rev, config: change(config) } });
};
const rule = (extra) => ({ id: "rule_1", name: "My rule", enabled: true, trigger: "lead_created", conditionStage: "", conditionService: "", action: "create_task", actionTarget: "", actionText: "Call them", delayMinutes: 60, ...extra });
const runs = async (owner) => (await owner.crm({ op: "automation_history" })).body.runs;

test("one changed access box gives nothing else away", async (t) => {
  const { owner, staff } = await backend(t);
  // What the old form saved after one box was changed: that module, and nothing about the rest.
  const a = await staff("staff-a", { access: { modules: { tasks: { create: true, read: true, edit: true, delete: true, export: false } } } });
  await owner.crm({ op: "save", data: lead("other", "me", "9876500001") });
  const { user, records } = await load(a);
  assert.equal(user.access.scope, "own");
  assert.equal(user.access.modules.tasks.delete, true, "the box that was ticked counts");
  assert.deepEqual({ ...user.access.modules.leads }, { create: true, read: true, edit: true, delete: false, export: false });
  assert.equal(user.access.modules.social.create, false);
  assert.ok(!records.some((r) => r.id === "other"));
  assert.equal((await a.crm({ op: "export", kind: "leads" })).code, 400);
  assert.equal(user.access.modules.calls.listen, false);
});

test("the team form and the server read the same access, for every role", () => {
  const cfg = defaultStudioConfig(), off = (r) => Object.fromEntries(Object.entries(r).map(([m, f]) => [m, Object.values(f).every((v) => typeof v === "boolean")]));
  for (const role of [...cfg.roles.map((r) => r.name).filter((n) => n !== "Owner"), "A role that was removed"])
    for (const access of [undefined, null, {}, { scope: "team", team: "North" }, { modules: { calls: { create: false, read: true, edit: false, delete: false, export: false } } }]) {
      const member = { id: "m", role, workspace: "client-1", access }, shown = memberAccess(member, cfg), real = resolve(false, member, [], cfg);
      assert.deepEqual([shown.scope, shown.modules], [real.scope, real.modules], role + " " + JSON.stringify(access));
      assert.ok(Object.values(off(shown.modules)).every(Boolean));
    }
  // An unknown role never becomes a powerful one, and a manager keeps what managers have.
  assert.equal(memberAccess({ role: "Owner" }, cfg).scope, "own");
  assert.equal(memberAccess({ role: "Manager", access: { modules: {} } }, cfg).modules.leads.export, true);
  assert.equal(memberAccess({ role: "Manager", access: { modules: {} } }, cfg).modules.calls.listen, false, "listening is never given by leaving it out");
});

test("a member can be returned to the access of the role", async (t) => {
  const { owner, staff } = await backend(t);
  const a = await staff("staff-a", { access: { scope: "all", modules: {} } });
  assert.equal((await load(a)).user.access.scope, "all");
  const saved = await owner.crm({ op: "save", data: { ...(await get(owner, "staff-a")), access: null } });
  assert.equal(saved.code, 200, JSON.stringify(saved.body));
  assert.equal((await load(a)).user.access.scope, "own");
});

test("a rule aimed at an e-mail address finds that person", async (t) => {
  const { owner, staff } = await backend(t);
  await staff("staff-a");
  const saved = await configure(owner, (c) => ({ ...c, automations: [rule({ actionTarget: "Staff-A@example.invalid" }), rule({ id: "rule_2", trigger: "task_overdue", action: "send_notification", actionTarget: "owner@example.invalid" })] }));
  assert.equal(saved.code, 200, JSON.stringify(saved.body));
  assert.deepEqual(saved.body.saved[0].config.automations.map((r) => r.actionTarget), ["staff-a", "me"]);
  assert.equal((await owner.crm({ op: "save", data: lead("l1", "me", "9876500001") })).code, 200);
  assert.equal((await load(owner)).records.find((r) => r.kind === "task")?.owner, "staff-a");
});

test("a rule that names nobody is refused, and one already saved never locks anyone out", async (t) => {
  const { owner, staff, storage } = await backend(t);
  const a = await staff("staff-a");
  for (const actionTarget of ["nobody@example.invalid", "Ravi Kumar", "x@y"]) {
    const r = await configure(owner, (c) => ({ ...c, automations: [rule({ actionTarget })] }));
    assert.equal(r.code, 400);
    assert.match(r.body.error, /nobody in the team matches/);
  }
  assert.match((await configure(owner, (c) => ({ ...c, automations: [rule({ action: "set_stage", actionTarget: "Nowhere" })] }))).body.error, /no stage called/);

  // The state older versions could save: written directly, as it is in an existing database.
  assert.equal((await configure(owner, (c) => c)).code, 200);
  const bad = [rule({ actionTarget: "gone@example.invalid" }), rule({ id: "rule_2", trigger: "task_overdue", actionTarget: "gone@example.invalid" }), rule({ id: "rule_3", action: "assign_owner", actionTarget: "Ravi Kumar" }), rule({ id: "rule_4", action: "send_notification", actionTarget: "" })];
  const row = await storage.DB.prepare("SELECT data FROM records WHERE id=?").bind(STUDIO_CONFIG_ID).first(), data = JSON.parse(row.data);
  await storage.DB.prepare("UPDATE records SET data=? WHERE id=?").bind(JSON.stringify({ ...data, config: { ...data.config, automations: bad } }), STUDIO_CONFIG_ID).run();

  await owner.crm({ op: "save", data: { id: "late", kind: "task", title: "Late", due: Date.now() - 1000, done: false, lead: "", owner: "staff-a" } });
  for (const op of ["start", "load", "android_sync"]) for (const c of [owner, a]) assert.equal((await c.crm({ op })).code, 200, op);
  const made = await owner.crm({ op: "save", data: lead("l1", "me", "9876500001") });
  assert.equal(made.code, 200, JSON.stringify(made.body));
  const log = await runs(owner);
  assert.equal(log.filter((r) => r.status === "error").length, 3);
  assert.match(log.find((r) => r.rule_id === "rule_3").detail, /Nobody in the team matches “Ravi Kumar”/);
  assert.equal(log.find((r) => r.rule_id === "rule_4").status, "ok", "the other rules still run");
  // Other settings can still be saved while the broken rules are there.
  assert.equal((await configure(owner, (c) => ({ ...c, industry: "retail" }))).code, 200);
});

test("only a change of stage counts as a stage change", async (t) => {
  const { owner, staff } = await backend(t);
  await staff("staff-a");
  await configure(owner, (c) => ({ ...c, automations: [rule({ trigger: "stage_changed", actionText: "Stage moved" })] }));
  await owner.crm({ op: "save", data: lead("l1", "staff-a", "9876500001") });
  const tasks = async () => (await load(owner)).records.filter((r) => r.kind === "task").length, notices = async () => (await load(owner)).records.concat((await owner.crm({ op: "notifications" })).body.notifications).filter((r) => r.title === "Lead stage updated");
  for (const change of [{ city: "Mysuru" }, { value: 5000 }, { readAt: Date.now() }]) assert.equal((await owner.crm({ op: "save", data: { ...(await get(owner, "l1")), ...change } })).code, 200);
  assert.equal(await tasks(), 0);
  assert.equal((await owner.crm({ op: "save", data: { ...(await get(owner, "l1")), stage: "Qualified" } })).code, 200);
  assert.equal(await tasks(), 1);
  const told = await notices();
  if (told.length) assert.match(told[0].body, /moved from New to Qualified/);
});

test("the stages of the business count everywhere, and a removed stage hides nothing", async (t) => {
  for (const p of INDUSTRY_PRESETS) {
    const line = pipelineOf(applyIndustryPreset(defaultStudioConfig(), p.id));
    assert.deepEqual(line.names.map(line.outcome), ["open", "open", "open", "open", "won", "lost"], p.id);
    assert.deepEqual(line.names.map(line.tone), [0, 1, 2, 3, 4, 5]);
  }
  const custom = pipelineOf(normalizeStudioConfig({ pipelines: [{ stages: [{ name: "Enquiry" }, { name: "Visit" }, { name: "Quote" }, { name: "Paid", outcome: "won" }, { name: "Joined later", outcome: "won" }, { name: "Went away", outcome: "lost" }] }] }));
  assert.deepEqual(custom.names.filter(custom.isWon), ["Paid", "Joined later"]);
  assert.deepEqual(custom.names.filter(custom.isOpen), ["Enquiry", "Visit", "Quote"]);
  assert.deepEqual(custom.names.filter(custom.isQualified), ["Quote", "Paid", "Joined later"]);
  assert.deepEqual(custom.columns([{ stage: "Old stage" }, { stage: "Visit" }]).at(-1), "Old stage");
  assert.equal(newLead(custom.first).stage, "Enquiry");
  assert.equal(readCSV("Name,Phone\nAsha,9876500009", custom.first)[0].stage, "Enquiry");

  const { owner } = await backend(t);
  await configure(owner, (c) => ({ ...applyIndustryPreset(c, "education"), automations: [rule({ trigger: "call_logged", action: "create_task" }), rule({ id: "rule_2", trigger: "stage_changed", conditionStage: "Documents", action: "set_stage", actionTarget: "Enrolled" })] }));
  const won = await owner.crm({ op: "save", data: { ...lead("l1", "me", "9876500001"), stage: "Enrolled" } });
  assert.ok(won.body.saved[0].wonAt > 0, "Enrolled is a sale");
  assert.equal((await owner.crm({ op: "save", data: { ...lead("l2", "me", "9876500002"), stage: "Dropped" } })).body.saved[0].wonAt, null);
  await owner.crm({ op: "save", data: { ...lead("l3", "me", "9876500003"), stage: "Enquiry" } });
  await owner.crm({ op: "save", data: { ...(await get(owner, "l3")), stage: "Documents" } });
  const moved = await get(owner, "l3");
  assert.equal(moved.stage, "Enrolled");
  assert.ok(moved.wonAt > 0);
  assert.equal(moved.stageHistory.at(-1).from, "Documents");
});
