import test from "node:test";
import assert from "node:assert/strict";
import { backend, lead } from "./support/fixture.mjs";
import { resolve, policy } from "../server/access.mjs";

const ids = async (c) => (await c.crm({ op: "load" })).body.records.map((r) => r.id);
const get = async (c, id) => (await c.crm({ op: "load" })).body.records.find((r) => r.id === id);
const task = (id, owner, leadId = "") => ({ id, kind: "task", title: "Call back " + id, due: Date.now() + 3600000, done: false, lead: leadId, owner });
const deny = (flags) => Object.fromEntries(Object.entries(flags).map(([m, v]) => [m, { create: true, read: true, edit: true, delete: true, export: true, ...v }]));

test("unconfigured sales members default to least-privilege own scope while managers keep full access", async (t) => {
  const { owner, staff } = await backend(t);
  const a = await staff("staff-a");
  const b = await staff("staff-b");
  const mgr = await staff("mgr-1", { role: "Manager" });
  await owner.crm({ op: "save", data: lead("lead-a", "staff-a", "9876500001") });
  assert.ok(!(await ids(b)).includes("lead-a"), "unconfigured Sales member must not see another rep's lead");
  assert.ok((await ids(mgr)).includes("lead-a"), "Manager preserves full access");
  const user = (await b.crm({ op: "load" })).body.user;
  assert.equal(user.memberId, "staff-b");
  assert.equal(user.access.scope, "own");
  assert.equal(user.access.modules.leads.export, false);
  assert.equal((await b.crm({ op: "export", kind: "leads" })).code, 400);
  assert.equal((await mgr.crm({ op: "export", kind: "leads" })).code, 200);
  assert.ok(a);
});

test("own scope: reads, edits, deletes and creations are limited to the employee's records", async (t) => {
  const { owner, staff } = await backend(t);
  const a = await staff("staff-a", { access: { scope: "own" } });
  await staff("staff-b");
  for (const [id, o, ph] of [["lead-a", "staff-a", "9876500001"], ["lead-b", "staff-b", "9876500002"], ["lead-owner", "me", "9876500003"]])
    assert.equal((await owner.crm({ op: "save", data: lead(id, o, ph) })).code, 200);
  await owner.crm({ op: "save", data: task("task-a", "staff-a", "lead-a") });
  await owner.crm({ op: "save", data: task("task-b", "staff-b", "lead-b") });
  await owner.crm({ op: "save", data: task("task-on-a-lead", "staff-b", "lead-a") });
  await owner.crm({ op: "save", data: { id: "note-b", kind: "note", lead: "lead-b", body: "Private to B's customer" } });
  await owner.crm({ op: "save", data: { id: "call-b", kind: "call", lead: "lead-b", outcome: "Connected", note: "", minutes: 1, direction: "Outgoing" } });

  const seen = await ids(a);
  assert.ok(seen.includes("lead-a"));
  assert.ok(seen.includes("task-a"));
  assert.ok(seen.includes("task-on-a-lead"), "follow-ups on the employee's own customer stay visible");
  for (const hidden of ["lead-b", "lead-owner", "task-b", "note-b", "call-b"]) assert.ok(!seen.includes(hidden), hidden + " must be hidden");
  assert.ok(seen.includes("staff-b"), "team member names stay available for assignment labels");

  // Editing or deleting a colleague's record by id is refused even though the client never received it.
  const lb = await get(owner, "lead-b"), tb = await get(owner, "task-b");
  assert.equal((await a.crm({ op: "save", data: { ...lb, stage: "Lost" } })).code, 400);
  assert.equal((await a.crm({ op: "remove", id: tb.id, rev: tb.rev })).code, 400);
  assert.equal((await a.crm({ op: "save", data: { id: "note-x", kind: "note", lead: "lead-b", body: "x" } })).code, 400);
  assert.equal((await a.crm({ op: "save", data: { id: "call-x", kind: "call", lead: "lead-b", outcome: "x", note: "", minutes: 0, direction: "Outgoing" } })).code, 400);
  // New records must be assigned inside scope.
  assert.equal((await a.crm({ op: "save", data: lead("lead-new-other", "staff-b", "9876500009") })).code, 400);
  assert.equal((await a.crm({ op: "save", data: lead("lead-new-own", "staff-a", "9876500010") })).code, 200);
  assert.equal((await a.crm({ op: "save", data: task("task-new-other", "staff-b") })).code, 400);
  assert.equal((await a.crm({ op: "batch", rows: [lead("imp-1", "staff-b", "9876500011")] })).code, 400);

  // Legitimate workflow: edit, note, call, complete and hand over an own lead.
  const la = await get(a, "lead-a");
  const edited = await a.crm({ op: "save", data: { ...la, stage: "Qualified" } });
  assert.equal(edited.code, 200, JSON.stringify(edited.body));
  const note = await a.crm({ op: "save", data: { id: "note-a", kind: "note", lead: "lead-a", body: "Asked for a quote" } });
  assert.equal(note.code, 200, JSON.stringify(note.body));
  assert.equal(note.body.saved[0].author.length > 0, true);
  assert.equal(note.body.saved[0].authorName, "staff-a");
  assert.equal((await a.crm({ op: "save", data: { id: "call-a", kind: "call", lead: "lead-a", outcome: "Connected", note: "", minutes: 2, direction: "Outgoing" } })).code, 200);
  const ta = await get(a, "task-a");
  assert.equal((await a.crm({ op: "save", data: { ...ta, done: true } })).code, 200);
  const handover = await a.crm({ op: "save", data: { ...edited.body.saved[0], owner: "staff-b" } });
  assert.equal(handover.code, 200, "reassigning an own lead to a colleague is an edit");
  assert.ok(!(await ids(a)).includes("lead-a"), "after hand-over the lead leaves the employee's scope");
  assert.equal((await a.crm({ op: "save", data: { ...(await get(owner, "lead-new-own")), owner: "nobody" } })).code, 400, "unknown assignee rejected");
});

test("team scope shares records between members of the same team only", async (t) => {
  const { owner, staff } = await backend(t);
  const a = await staff("staff-a", { access: { scope: "team", team: "North" } });
  await staff("staff-b", { access: { scope: "team", team: "North" } });
  await staff("staff-c", { access: { scope: "team", team: "South" } });
  await owner.crm({ op: "save", data: lead("lead-b", "staff-b", "9876500002") });
  await owner.crm({ op: "save", data: lead("lead-c", "staff-c", "9876500003") });
  const seen = await ids(a);
  assert.ok(seen.includes("lead-b"));
  assert.ok(!seen.includes("lead-c"));
  assert.equal((await a.crm({ op: "save", data: lead("lead-new-b", "staff-b", "9876500004") })).code, 200);
  assert.equal((await a.crm({ op: "save", data: lead("lead-new-c", "staff-c", "9876500005") })).code, 400);
});

test("module permissions: read-only, no delete, no export, hidden module", async (t) => {
  const { owner, staff } = await backend(t);
  const a = await staff("staff-a", { access: { scope: "all", modules: deny({ leads: { create: false, edit: false, delete: false, export: false }, tasks: { delete: false }, social: { read: false } }) } });
  await owner.crm({ op: "save", data: lead("lead-1", "me", "9876500001") });
  await owner.crm({ op: "save", data: task("task-1", "staff-a", "lead-1") });
  await owner.crm({ op: "save", data: { id: "post-1", kind: "post", channel: "Facebook", body: "Draft", image: "", due: null } });
  const seen = await ids(a);
  assert.ok(seen.includes("lead-1"));
  assert.ok(!seen.includes("post-1"), "social module hidden");
  const l = await get(a, "lead-1");
  assert.equal((await a.crm({ op: "save", data: { ...l, stage: "Won" } })).code, 400);
  assert.equal((await a.crm({ op: "save", data: lead("lead-2", "staff-a", "9876500002") })).code, 400);
  assert.equal((await a.crm({ op: "export", kind: "leads" })).code, 400);
  const tk = await get(a, "task-1");
  assert.equal((await a.crm({ op: "save", data: { ...tk, done: true } })).code, 200);
  const t2 = await get(a, "task-1");
  assert.equal((await a.crm({ op: "remove", id: t2.id, rev: t2.rev })).code, 400);
  assert.equal((await a.crm({ op: "save", data: { id: "post-2", kind: "post", channel: "Facebook", body: "x", image: "", due: null } })).code, 400);
  // Archiving a lead counts as delete.
  const b = await staff("staff-b", { access: { scope: "all", modules: deny({ leads: { delete: false } }) } });
  const l2 = await get(b, "lead-1");
  assert.equal((await b.crm({ op: "save", data: { ...l2, archived: true } })).code, 400);
  assert.equal((await b.crm({ op: "save", data: { ...l2, stage: "Contacted" } })).code, 200);
});

test("workflow definitions and operational work items obey module enablement, read and scope", () => {
  const member = { id: "staff-a", role: "Sales", enabled: true, access: { scope: "own", modules: { workflows: { create: true, read: true, edit: true, delete: false, export: false } } } };
  const access = resolve(false, member);
  const gate = policy(access, new Map(), "user-a");
  assert.equal(gate.visible({ id: "board-a", kind: "workflow" }), true, "readable workflow definition is available");
  assert.equal(gate.visible({ id: "item-a", kind: "workitem", owner: "staff-a" }), true, "own operational item is available");
  assert.equal(gate.visible({ id: "item-b", kind: "workitem", owner: "staff-b" }), false, "another employee's operational item is hidden");

  const noRead = resolve(false, { ...member, access: { scope: "all", modules: { workflows: { create: false, read: false, edit: false, delete: false, export: false } } } });
  const noReadGate = policy(noRead, new Map(), "user-a");
  assert.equal(noReadGate.visible({ id: "board-a", kind: "workflow" }), false);
  assert.equal(noReadGate.visible({ id: "item-a", kind: "workitem", owner: "staff-a" }), false);

  const disabled = policy(resolve(false, { ...member, access: undefined }), new Map(), "user-a", { workflows: { enabled: false } });
  assert.equal(disabled.visible({ id: "board-a", kind: "workflow" }), false, "disabled workflow module hides its definition");
  assert.equal(disabled.visible({ id: "item-a", kind: "workitem", owner: "staff-a" }), false, "disabled workflow module hides operational entries");
});

test("call review capabilities use least-privilege defaults and explicit grants", () => {
  const sales = resolve(false, { id: "staff-a", role: "Sales" });
  assert.equal(sales.modules.calls.read, true);
  for (const action of ["listen", "transcript", "aiReview", "download"]) assert.equal(sales.modules.calls[action], false, action + " is denied by default");
  const granted = resolve(false, { id: "staff-a", role: "Sales", access: { scope: "own", modules: { calls: { create: true, read: true, edit: true, delete: false, export: false, listen: true, transcript: true, aiReview: false, download: false } } } });
  assert.equal(granted.modules.calls.listen, true);
  assert.equal(granted.modules.calls.transcript, true);
  assert.equal(granted.modules.calls.aiReview, false);
  assert.equal(granted.modules.calls.download, false);
});

test("call review API redacts transcript and rejects direct audio/AI requests until explicitly granted", async (t) => {
  const { owner, staff } = await backend(t);
  const rep = await staff("call-rep");
  await owner.crm({ op: "save", data: lead("call-lead", "call-rep", "9876501099") });
  await owner.crm({ op: "save", data: { id: "call-private", kind: "call", lead: "call-lead", outcome: "Connected", note: "", minutes: 2, direction: "Outgoing" } });
  await owner.request("/api/voice", { action: "text", id: "call-private", version: 0, text: "Kannada ಮಾತು; follow up tomorrow", consent: true });

  const hidden = await rep.request("/api/voice", { action: "read", id: "call-private" });
  assert.equal(hidden.code, 200);
  assert.equal(hidden.body.transcript, "");
  assert.equal(hidden.body.permissions.transcript, false);
  assert.match((await rep.request("/api/voice", { action: "audio", id: "call-private" })).body.error, /allow listening/);
  assert.match((await rep.request("/api/voice", { action: "download", id: "call-private" })).body.error, /allow downloading/);
  assert.match((await rep.request("/api/voice", { action: "approve", id: "call-private", version: 1 })).body.error, /allow AI call review/);

  const member = await (async () => (await owner.crm({ op: "load" })).body.records.find((r) => r.id === "call-rep"))();
  const saved = await owner.crm({
    op: "save",
    data: {
      ...member,
      access: {
        scope: "own",
        modules: {
          calls: { create: true, read: true, edit: true, delete: false, export: false, transcript: true, listen: false, aiReview: false, download: false },
        },
      },
    },
  });
  assert.equal(saved.code, 200, JSON.stringify(saved.body));
  const allowed = await rep.request("/api/voice", { action: "read", id: "call-private" });
  assert.equal(allowed.body.transcript, "Kannada ಮಾತು; follow up tomorrow");
  const ownerState = await owner.crm({ op: "load" });
  assert.ok(ownerState.body.actions.some((a) => a.what.includes("Viewed call transcript · call-private")), "sensitive transcript reads are audited");
});

test("export returns only leads in scope and is audited", async (t) => {
  const { owner, staff } = await backend(t);
  // Exporting is granted by name. A partial access setting no longer hands it out.
  const a = await staff("staff-a", { access: { scope: "own", modules: { leads: { create: true, read: true, edit: true, delete: false, export: true } } } });
  await owner.crm({ op: "save", data: lead("lead-a", "staff-a", "9876500001") });
  await owner.crm({ op: "save", data: lead("lead-x", "me", "9876500002") });
  const out = await a.crm({ op: "export", kind: "leads" });
  assert.equal(out.code, 200);
  assert.deepEqual(out.body.records.map((r) => r.id), ["lead-a"]);
  const actions = (await owner.crm({ op: "load" })).body.actions.map((x) => x.what);
  assert.ok(actions.some((w) => w === "Exported 1 leads"));
});

test("workflow records respect scope and module flags", async (t) => {
  const { owner, staff } = await backend(t);
  const { readFile } = await import("node:fs/promises");
  const config = JSON.parse(await readFile(new URL("../workflow-templates/00-blank-workflow.json", import.meta.url), "utf8"));
  assert.equal((await owner.crm({ op: "studio", data: { id: "wf", kind: "workflow", config } })).code, 200);
  await staff("staff-b");
  const a = await staff("staff-a", { access: { scope: "own" } });
  const item = (id, o) => ({ id, kind: "workitem", board: "wf", title: id, contact: "", stage: config.stages[0], due: null, amount: 0, values: {}, lead: "", owner: o });
  assert.equal((await owner.crm({ op: "studio", data: item("w-b", "staff-b") })).code, 200);
  assert.ok(!(await ids(a)).includes("w-b"));
  const wb = await get(owner, "w-b");
  assert.equal((await a.crm({ op: "studio", data: { ...wb, stage: config.stages[1] } })).code, 400);
  assert.equal((await a.crm({ op: "studio", data: item("w-a", "staff-a") })).code, 200);
  assert.equal((await a.crm({ op: "studio", data: item("w-x", "staff-b") })).code, 400);
});

test("owner keeps full access; member access configuration is owner-only", async (t) => {
  const { owner, staff } = await backend(t);
  const a = await staff("staff-a", { access: { scope: "own" } });
  const user = (await owner.crm({ op: "load" })).body.user;
  assert.equal(user.memberId, "me");
  assert.equal(user.access.scope, "all");
  const self = await get(a, "staff-a");
  assert.equal((await a.crm({ op: "save", data: { ...self, access: { scope: "all" } } })).code, 400);
  assert.equal((await owner.crm({ op: "save", data: { ...self, access: { scope: "bogus" } } })).code, 400);
});

test("policy unit: read flag gates the module and team membership requires a team name", () => {
  const members = [{ id: "a", enabled: true, access: { scope: "team", team: "" } }, { id: "b", enabled: true, access: { scope: "team", team: "" } }];
  const a = resolve(false, { id: "a", access: { scope: "team", team: "", modules: { calls: { create: true, read: false, edit: true, delete: true, export: true } } } }, members);
  assert.deepEqual(a.teamIds, ["a"], "blank team never groups everyone together");
  assert.equal(a.modules.calls.create, false, "no read means no other action");
  const p = policy(a, new Map([["l1", "a"], ["l2", "b"]]), "user-a");
  assert.equal(p.visible({ kind: "lead", owner: "a" }), true);
  assert.equal(p.visible({ kind: "lead", owner: "b" }), false);
  assert.equal(p.visible({ kind: "call", lead: "l1", loggedBy: "x" }), false);
  assert.equal(p.visible({ kind: "msg", lead: "l1" }), true);
  assert.equal(p.visible({ kind: "blueprint" }), false);
});
