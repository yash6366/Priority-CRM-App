import test from "node:test";
import assert from "node:assert/strict";
import { backend, lead } from "./support/fixture.mjs";
import {
  STUDIO_CONFIG_ID,
  INDUSTRY_PRESETS,
  defaultStudioConfig,
  resolveModules,
  applyIndustryPreset,
} from "../app/config-studio.mjs";

test("industry presets cover all 7 required verticals and apply cleanly", () => {
  const ids = INDUSTRY_PRESETS.map((p) => p.id);
  for (const required of [
    "digital-marketing",
    "education",
    "real-estate",
    "healthcare",
    "interior-design",
    "retail",
    "general-service",
  ]) {
    assert.ok(ids.includes(required), `Missing preset: ${required}`);
  }
  const base = defaultStudioConfig();
  const realEstate = applyIndustryPreset(base, "real-estate");
  assert.equal(realEstate.industry, "real-estate");
  assert.equal(realEstate.branding.companyName, "Priority Ads Agency");
  assert.ok(realEstate.pipelines[0].stages.some((s) => s.name === "Site Visit"));
  assert.ok(realEstate.leadFields.some((f) => f.key === "cf_locality"));
});

test("module dependencies disable dependent modules automatically", () => {
  const resolved = resolveModules({ leads: { enabled: false }, pipeline: { enabled: true }, inbox: { enabled: true } });
  assert.equal(resolved.leads.enabled, false);
  assert.equal(resolved.pipeline.enabled, false);
  assert.equal(resolved.inbox.enabled, false);
});

test("Configuration Studio: custom fields, stage history, mandatory stage fields, and module gating", async (t) => {
  const { owner, staff } = await backend(t);
  const rep = await staff("rep-1");

  const cfg = defaultStudioConfig();
  cfg.leadFields = [
    { key: "cf_budget", label: "Budget", type: "Currency", required: true, order: 1, section: "Deal", options: [] },
    { key: "cf_source", label: "Campaign", type: "Dropdown", required: false, order: 2, section: "Deal", options: ["Meta", "Google"] },
  ];
  cfg.pipelines[0].stages = [
    { id: "new", name: "New", color: "#3755bc", order: 1, requiredFields: [], allowedRoles: [] },
    { id: "qualified", name: "Qualified", color: "#057861", order: 2, requiredFields: ["cf_source"], allowedRoles: [] },
  ];

  const savedCfg = await owner.crm({
    op: "studio",
    data: { id: STUDIO_CONFIG_ID, kind: "studio_config", config: cfg },
  });
  assert.equal(savedCfg.code, 200, JSON.stringify(savedCfg.body));

  // Missing required custom field cf_budget should fail
  const badLead = await rep.crm({
    op: "save",
    data: { ...lead("l-1", "rep-1", "9876511111"), custom: {} },
  });
  assert.equal(badLead.code, 400);

  // Valid custom field succeeds and records initial stageHistory
  const okLead = await rep.crm({
    op: "save",
    data: { ...lead("l-1", "rep-1", "9876511111"), custom: { cf_budget: "75000" } },
  });
  assert.equal(okLead.code, 200, JSON.stringify(okLead.body));
  assert.equal(okLead.body.saved[0].stageHistory.length, 1);

  // Moving to Qualified without cf_source should fail mandatory stage check
  const failStage = await rep.crm({
    op: "save",
    data: { ...okLead.body.saved[0], stage: "Qualified" },
  });
  assert.equal(failStage.code, 400);

  // Providing cf_source allows stage transition and appends stageHistory
  const okStage = await rep.crm({
    op: "save",
    data: { ...okLead.body.saved[0], stage: "Qualified", custom: { cf_budget: "75000", cf_source: "Meta" } },
  });
  assert.equal(okStage.code, 200, JSON.stringify(okStage.body));
  assert.equal(okStage.body.saved[0].stageHistory.length, 2);
  assert.equal(okStage.body.saved[0].stageHistory[1].from, "New");
  assert.equal(okStage.body.saved[0].stageHistory[1].to, "Qualified");
});

test("workflow automations run once per trigger, create tasks/notifications, and prevent loops", async (t) => {
  const { owner, staff } = await backend(t);
  const rep = await staff("rep-auto");

  const cfg = defaultStudioConfig();
  cfg.leadFields = [];
  cfg.automations = [
    {
      id: "auto_1",
      name: "Create intro task",
      enabled: true,
      trigger: "lead_created",
      conditionStage: "",
      conditionService: "",
      action: "create_task",
      actionTarget: "rep-auto",
      actionText: "Intro call",
      delayMinutes: 30,
    },
  ];
  await owner.crm({
    op: "studio",
    data: { id: STUDIO_CONFIG_ID, kind: "studio_config", config: cfg },
  });

  const created = await rep.crm({
    op: "save",
    data: lead("lead-auto-1", "rep-auto", "9876522222"),
  });
  assert.equal(created.code, 200);

  const loaded = await rep.crm({ op: "load" });
  const tasks = loaded.body.records.filter((r) => r.kind === "task" && r.lead === "lead-auto-1");
  const notifs = loaded.body.records.filter((r) => r.kind === "notification" && r.linkId === "lead-auto-1");
  assert.equal(tasks.length, 1);
  assert.equal(notifs.length, 1);

  const hist = await owner.crm({ op: "automation_history" });
  assert.equal(hist.code, 200);
  assert.equal(hist.body.runs.length, 1);
  assert.equal(hist.body.runs[0].status, "ok");
});

test("task-overdue automation fires on the next CRM load and only once per task", async (t) => {
  const { owner } = await backend(t);
  const cfg = defaultStudioConfig();
  cfg.automations = [{
    id: "auto_overdue",
    name: "Overdue follow-up alert",
    enabled: true,
    trigger: "task_overdue",
    conditionStage: "",
    conditionService: "",
    action: "send_notification",
    actionTarget: "me",
    actionText: "A follow-up is overdue.",
    delayMinutes: 60,
  }];
  await owner.crm({ op: "studio", data: { id: STUDIO_CONFIG_ID, kind: "studio_config", config: cfg } });
  const created = await owner.crm({ op: "save", data: {
    id: "task-overdue-1", kind: "task", title: "Call back", due: Date.now() - 60_000,
    done: false, lead: "", owner: "me",
  } });
  assert.equal(created.code, 200);

  const firstLoad = await owner.crm({ op: "load" });
  assert.equal(firstLoad.body.records.filter((r) => r.kind === "notification" && r.linkId === "task-overdue-1").length, 1);
  const task = firstLoad.body.records.find((r) => r.id === "task-overdue-1");
  const edited = await owner.crm({ op: "save", data: { ...task, title: "Call back today" } });
  assert.equal(edited.code, 200);
  const secondLoad = await owner.crm({ op: "load" });
  assert.equal(secondLoad.body.records.filter((r) => r.kind === "notification" && r.linkId === "task-overdue-1").length, 1);
});

test("data portability: config export/import, backup, and import history", async (t) => {
  const { owner } = await backend(t);
  const batch = await owner.crm({
    op: "batch",
    filename: "test-leads.csv",
    rows: [lead("imp-1", "me", "9876533333")],
  });
  assert.equal(batch.code, 200);

  const impHist = await owner.crm({ op: "import_history" });
  assert.equal(impHist.code, 200);
  assert.equal(impHist.body.jobs[0].filename, "test-leads.csv");

  const exported = await owner.crm({ op: "config_export" });
  assert.equal(exported.code, 200);
  assert.equal(exported.body.format, "priority-crm-install-v1");

  const imported = await owner.crm({ op: "config_import", bundle: exported.body });
  assert.equal(imported.code, 200);

  const backup = await owner.crm({ op: "backup" });
  assert.equal(backup.code, 200);
  assert.equal(backup.body.format, "priority-crm-backup-v1");
});

test("Phase 3 AI features: conversation summary, follow-up suggestion, and advisory employee insights", async (t) => {
  const { owner, staff } = await backend(t);
  const rep = await staff("rep-ai");
  await rep.crm({ op: "save", data: lead("lead-ai-1", "rep-ai", "9876544444") });

  const sum = await rep.crm({ op: "ai", action: "summarize_lead", leadId: "lead-ai-1" });
  assert.equal(sum.code, 200);
  assert.ok(sum.body.summary.requirements);

  const sug = await rep.crm({ op: "ai", action: "suggest_followup", leadId: "lead-ai-1" });
  assert.equal(sug.code, 200);
  assert.ok(sug.body.suggestion.message);

  // Sales rep with own scope cannot read team-wide employee insights
  const denied = await rep.crm({ op: "ai", action: "employee_insights" });
  assert.equal(denied.code, 400);

  const insights = await owner.crm({ op: "ai", action: "employee_insights" });
  assert.equal(insights.code, 200);
  assert.equal(insights.body.advisoryOnly, true);
  assert.ok(Array.isArray(insights.body.metrics));
});
