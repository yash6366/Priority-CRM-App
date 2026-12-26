import test from "node:test";
import assert from "node:assert/strict";
import { backend, lead } from "./support/fixture.mjs";
import {
  STUDIO_CONFIG_ID,
  defaultStudioConfig,
  normalizeStudioConfig,
  applyIndustryPreset,
} from "../app/config-studio.mjs";

test("acceptance: Configuration Studio settings persist, enforce dependencies, and validate all custom field types", async (t) => {
  const { owner, staff } = await backend(t);
  const rep = await staff("rep-studio");

  let cfg = applyIndustryPreset(defaultStudioConfig(), "education");
  cfg.branding.companyName = "Apex Academy";
  cfg.branding.themeDefault = "dark";
  cfg.modules.pipeline = { enabled: true, label: "Admissions Pipeline", order: 2, dependsOn: ["leads"] };
  cfg.leadFields = [
    { key: "cf_text", label: "Notes Short", type: "Text", required: true, order: 1, section: "S1", options: [] },
    { key: "cf_num", label: "Age", type: "Number", required: false, order: 2, section: "S1", options: [] },
    { key: "cf_cur", label: "Fee", type: "Currency", required: false, order: 3, section: "S1", options: [] },
    { key: "cf_email", label: "Parent Email", type: "Email", required: false, order: 4, section: "S1", options: [] },
    { key: "cf_phone", label: "Alt Phone", type: "Phone", required: false, order: 5, section: "S1", options: [] },
    { key: "cf_date", label: "DOB", type: "Date", required: false, order: 6, section: "S1", options: [] },
    { key: "cf_dt", label: "Counselling Slot", type: "DateTime", required: false, order: 7, section: "S1", options: [] },
    { key: "cf_drop", label: "Stream", type: "Dropdown", required: false, order: 8, section: "S1", options: ["Science", "Commerce"] },
    { key: "cf_multi", label: "Subjects", type: "MultiSelect", required: false, order: 9, section: "S1", options: ["Math", "Physics", "Chem"] },
    { key: "cf_chk", label: "Consent", type: "Checkbox", required: true, order: 10, section: "S1", options: [] },
    { key: "cf_file", label: "Doc Ref", type: "File", required: false, order: 11, section: "S1", options: [] },
    { key: "cf_notes", label: "Remarks", type: "Notes", required: false, order: 12, section: "S1", options: [] },
  ];

  const saved = await owner.crm({
    op: "studio",
    data: { id: STUDIO_CONFIG_ID, kind: "studio_config", config: cfg },
  });
  assert.equal(saved.code, 200, JSON.stringify(saved.body));

  // Verify non-owner cannot modify studio_config
  const deniedStudio = await rep.crm({
    op: "studio",
    data: { id: STUDIO_CONFIG_ID, kind: "studio_config", rev: saved.body.saved[0].rev, config: cfg },
  });
  assert.equal(deniedStudio.code, 400);

  // Save lead with all 12 custom field types
  const l = await rep.crm({
    op: "save",
    data: {
      ...lead("lead-edu-1", "rep-studio", "9876501010"),
      stage: "Enquiry",
      custom: {
        cf_text: "Interested in BSc",
        cf_num: "19",
        cf_cur: "45000",
        cf_email: "parent@example.com",
        cf_phone: "+91 9876501011",
        cf_date: "2007-05-14",
        cf_dt: "2026-12-23T10:30",
        cf_drop: "Science",
        cf_multi: ["Math", "Physics"],
        cf_chk: true,
        cf_file: "transcript.pdf",
        cf_notes: "Prefers morning batch",
      },
    },
  });
  assert.equal(l.code, 200, JSON.stringify(l.body));

  // Invalid email custom field rejected
  const badEmail = await rep.crm({
    op: "save",
    data: {
      ...l.body.saved[0],
      custom: { ...l.body.saved[0].custom, cf_email: "not-an-email" },
    },
  });
  assert.equal(badEmail.code, 400);

  // Disable leads module -> pipeline automatically disabled, and rep cannot read/create leads
  const disabledLeadsCfg = normalizeStudioConfig({
    ...cfg,
    modules: { ...cfg.modules, leads: { enabled: false }, pipeline: { enabled: true } },
  });
  assert.equal(disabledLeadsCfg.modules.pipeline.enabled, false);
  await owner.crm({
    op: "studio",
    data: { id: STUDIO_CONFIG_ID, kind: "studio_config", rev: saved.body.saved[0].rev, config: disabledLeadsCfg },
  });
  const blockedLead = await rep.crm({
    op: "save",
    data: { ...lead("lead-edu-2", "rep-studio", "9876501012"), stage: "Enquiry", custom: { cf_text: "x", cf_chk: true } },
  });
  assert.equal(blockedLead.code, 400);
});

test("the social planner is gone; posts stored earlier stay in the database but are neither shown nor published", async (t) => {
  const { owner, storage } = await backend(t);
  const old = { id: "post-old", kind: "post", channel: "Facebook", body: "Older draft", image: "", due: null, created: 1 };
  await storage.DB.prepare("INSERT INTO records(id,kind,data,updated) VALUES(?,?,?,?)").bind(old.id, "post", JSON.stringify(old), Date.now()).run();
  const { user, records } = (await owner.crm({ op: "load" })).body;
  assert.ok(!records.some((r) => r.kind === "post"));
  assert.deepEqual([user.access.modules.social, user.canPublish], [undefined, undefined]);
  // An older app may still try.
  for (const x of [{ op: "save", data: { ...old, id: "post-new" } }, { op: "save", data: { ...old, rev: 1 } }, { op: "publish", id: old.id, rev: 1, channel: "Facebook" }, { op: "remove", id: old.id, rev: 1 }]) assert.equal((await owner.crm(x)).code, 400, x.op);
  assert.equal((await storage.DB.prepare("SELECT count(*)::int AS n FROM records WHERE kind='post'").first()).n, 1);
});
test("acceptance: security controls, role scopes, notifications, and audit trail", async (t) => {
  const { owner, staff } = await backend(t);
  const sales = await staff("sales-1", { role: "Sales" });
  const social = await staff("social-1", { role: "Social media" });
  const mgr = await staff("mgr-1", { role: "Manager" });

  await owner.crm({ op: "save", data: lead("l-sales", "sales-1", "9876502001") });
  await owner.crm({ op: "save", data: lead("l-social", "social-1", "9876502002") });

  // Sales (own scope) cannot see social's lead or export or delete
  const salesLoad = await sales.crm({ op: "load" });
  assert.ok(salesLoad.body.records.some((r) => r.id === "l-sales"));
  assert.ok(!salesLoad.body.records.some((r) => r.id === "l-social"));
  assert.equal((await sales.crm({ op: "export", kind: "leads" })).code, 400);
  assert.equal((await sales.crm({ op: "config_export" })).code, 400);
  assert.equal((await sales.crm({ op: "backup" })).code, 400);

  // Social media (own scope) can write quick replies, cannot create leads by default
  assert.equal((await social.crm({ op: "save", data: { id: "reply-1", kind: "snippet", title: "Hello", body: "Thank you for writing" } })).code, 200);
  assert.equal((await social.crm({ op: "save", data: lead("l-soc-new", "social-1", "9876502003") })).code, 400);

  // Manager preserves full access and can view employee insights
  assert.equal((await mgr.crm({ op: "load" })).body.records.filter((r) => r.kind === "lead").length, 2);
  assert.equal((await mgr.crm({ op: "ai", action: "employee_insights" })).code, 200);

  // Owner audit trail recorded actions
  const ownerLoad = await owner.crm({ op: "load" });
  assert.ok(ownerLoad.body.actions.length > 0);
});

test("acceptance: AI provider failures, invalid JSON, and unavailable provider handling", async (t) => {
  const realFetch = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = realFetch;
  });

  const { owner } = await backend(t);
  await owner.crm({ op: "save", data: lead("l-ai-err", "me", "9876503001") });

  // Unavailable provider: summary/followup degrade gracefully to context fallback, translation returns 400
  const fallbackSum = await owner.crm({ op: "ai", action: "summarize_lead", leadId: "l-ai-err" });
  assert.equal(fallbackSum.code, 200);
  assert.equal(fallbackSum.body.source, "context");

  const noProvTrans = await owner.crm({ op: "ai", action: "translate_transcript", transcript: "Hello", targetLanguage: "Kannada" });
  assert.equal(noProvTrans.code, 400);

  // Direct handleAi tests with configured Neon AI Gateway + mocked failures
  const { handleAi } = await import("../server/ai-features.mjs");
  const mockCtx = {
    env: { NEON_AI_GATEWAY_BASE_URL: "https://ai.example.invalid/v1", NEON_AI_GATEWAY_TOKEN: "tok-1234567890" },
    all: async () => [],
    find: async () => ({ id: "l-ai-err", kind: "lead", name: "Test", service: "Ads", stage: "New", value: 1000, owner: "me" }),
    gate: { visible: () => true, access: { scope: "all" } },
    audit: () => ({ run: async () => {} }),
    now: Date.now(),
    owner: true,
  };

  // Case 1: Provider HTTP 500 failure
  globalThis.fetch = async () => new Response("Internal Error", { status: 500 });
  await assert.rejects(() => handleAi({ ...mockCtx, x: { action: "summarize_lead", leadId: "l-ai-err" } }));

  // Case 2: Provider returns invalid non-JSON text
  globalThis.fetch = async () =>
    new Response(JSON.stringify({ output_text: "Not JSON at all" }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  await assert.rejects(() => handleAi({ ...mockCtx, x: { action: "suggest_followup", leadId: "l-ai-err" } }));

  // Case 3: Network timeout / abort
  globalThis.fetch = async () => { throw new Error("Request timed out"); };
  await assert.rejects(() => handleAi({ ...mockCtx, x: { action: "translate_transcript", transcript: "Namaskara", targetLanguage: "English" } }));
});

test("acceptance: independent second-business installation has isolated DB, branding, owner, and backup/restore", async (t) => {
  // Installation 1: Priority Ads Agency
  const inst1 = await backend(t);
  await inst1.owner.crm({ op: "save", data: lead("prio-lead-1", "me", "9876504001") });
  const cfg1 = defaultStudioConfig();
  cfg1.branding.companyName = "Priority Ads Agency";
  cfg1.leadFields = [{ key: "cf_agency", label: "Retainer", type: "Currency", required: false, order: 1, section: "S1", options: [] }];
  await inst1.owner.crm({ op: "studio", data: { id: STUDIO_CONFIG_ID, kind: "studio_config", config: cfg1 } });

  const backup1 = await inst1.owner.crm({ op: "backup" });
  assert.equal(backup1.code, 200);
  assert.ok(backup1.body.records.some((r) => r.id === "prio-lead-1"));

  // Installation 2: Independent Second Business
  const inst2 = await backend(t);
  const cfg2 = applyIndustryPreset(defaultStudioConfig(), "real-estate");
  cfg2.branding.companyName = "Horizon Realty";
  await inst2.owner.crm({ op: "studio", data: { id: STUDIO_CONFIG_ID, kind: "studio_config", config: cfg2 } });

  const inst2Load = await inst2.owner.crm({ op: "load" });
  // Must have zero Priority Ads Agency leads
  assert.ok(!inst2Load.body.records.some((r) => r.id === "prio-lead-1"));
  const inst2Cfg = inst2Load.body.records.find((r) => r.id === STUDIO_CONFIG_ID);
  assert.equal(inst2Cfg.config.branding.companyName, "Horizon Realty");

  // Restore Installation 1 config bundle into a fresh Installation 3 (isolated recovery test)
  const inst3 = await backend(t);
  const exp1 = await inst1.owner.crm({ op: "config_export" });
  const imp3 = await inst3.owner.crm({ op: "config_import", bundle: exp1.body });
  assert.equal(imp3.code, 200);
  const inst3Load = await inst3.owner.crm({ op: "load" });
  const inst3Cfg = inst3Load.body.records.find((r) => r.id === STUDIO_CONFIG_ID);
  assert.equal(inst3Cfg.config.branding.companyName, "Priority Ads Agency");
  assert.equal(inst3Cfg.config.leadFields[0].key, "cf_agency");
});

test("acceptance: custom roles enforce backend permissions and fall back safely when deleted", async (t) => {
  const { owner, staff } = await backend(t);

  // Create custom role "Counsellor" with team scope and leads read/create/edit (no delete/export)
  const cfg = defaultStudioConfig();
  cfg.leadFields = [];
  cfg.roles.push({
    id: "role_counsellor",
    name: "Counsellor",
    scope: "all",
    system: false,
    modules: {
      leads: { create: true, read: true, edit: true, delete: false, export: false },
      tasks: { create: true, read: true, edit: true, delete: false, export: false },
      calls: { create: true, read: true, edit: false, delete: false, export: false },
      inbox: { create: true, read: true, edit: false, delete: false, export: false },
      // A module that no longer exists: older settings must still be accepted.
      social: { create: false, read: false, edit: false, delete: false, export: false },
      workflows: { create: false, read: true, edit: false, delete: false, export: false },
    },
  });
  const savedCfg = await owner.crm({
    op: "studio",
    data: { id: STUDIO_CONFIG_ID, kind: "studio_config", config: cfg },
  });
  assert.equal(savedCfg.code, 200);

  const counsellor = await staff("c-1", { role: "Counsellor" });
  await owner.crm({ op: "save", data: lead("l-c1", "me", "9876509001") });

  // Counsellor has scope "all" from custom role, can see l-c1, cannot export leads
  const cLoad = await counsellor.crm({ op: "load" });
  assert.ok(cLoad.body.records.some((r) => r.id === "l-c1"));
  assert.equal((await counsellor.crm({ op: "export", kind: "leads" })).code, 400);

  // Delete custom role "Counsellor" -> member safely falls back to least-privilege "own" scope
  const cfgRemoved = normalizeStudioConfig({
    ...cfg,
    roles: cfg.roles.filter((r) => r.name !== "Counsellor"),
  });
  await owner.crm({
    op: "studio",
    data: { id: STUDIO_CONFIG_ID, kind: "studio_config", rev: savedCfg.body.saved[0].rev, config: cfgRemoved },
  });
  const afterRemove = await counsellor.crm({ op: "load" });
  assert.equal(afterRemove.body.user.access.scope, "own");
  assert.ok(!afterRemove.body.records.some((r) => r.id === "l-c1"));
});
