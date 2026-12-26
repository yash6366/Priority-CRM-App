// Several businesses in one CRM: who may open what, and that nothing crosses from one to the other.
// Fictional people and an in-memory database. Nothing is dialled and no outside service is contacted.
import test from "node:test";
import assert from "node:assert/strict";
import { inBusiness, twoBusinesses } from "./support/businesses.mjs";
import { consent, lead, ok } from "./support/voice.mjs";
import { STUDIO_CONFIG_ID } from "../app/config-studio.mjs";
import { liveQuery } from "../server/businesses.mjs";

const refused = (r, pattern) => { assert.equal(r.code, 400, JSON.stringify(r.body).slice(0, 300)); if (pattern) assert.match(r.body.error, pattern); };
const kinds = (r, kind) => r.records.filter((x) => x.kind === kind);

test("the Super Admin creates businesses; each starts with its own settings and nobody else can", async (t) => {
  const s = await twoBusinesses(t);
  const list = ok(await s.owner.crm({ op: "businesses", action: "list" })).businesses;
  assert.deepEqual(list.map((b) => b.name), ["Priority Ads Agency", "Test Academy", "Test Bakery"]);
  refused(await s.owner.crm({ op: "businesses", action: "create", data: { name: "test academy", services: ["x"] } }), /exists/);
  const admin = await s.join(s.academy, "ac-admin", "Business Admin");
  refused(await admin.crm({ op: "businesses", action: "list" }), /Super Admin/);
  refused(await admin.crm({ op: "businesses", action: "create", data: { name: "Mine", services: ["x"] } }), /Super Admin/);
  const seen = ok(await admin.crm({ op: "start" }));
  assert.deepEqual(kinds(seen, "studio_config").map((r) => r.config.branding.companyName), ["Test Academy"]);
  assert.deepEqual(kinds(seen, "profile").map((r) => r.config.services[0]), ["Digital marketing course"]);
  assert.equal(seen.user.admin, true);
  assert.deepEqual(seen.user.businesses.map((b) => [b.id, b.role]), [[s.academy, "Business Admin"]]);
  // Changing one business leaves the others alone.
  const cfg = kinds(seen, "studio_config")[0];
  cfg.config.pipelines[0].stages[0].name = "New student";
  ok(await admin.crm({ op: "studio", data: { id: cfg.id, kind: cfg.kind, rev: cfg.rev, config: cfg.config } }));
  const bakery = ok(await inBusiness(s.owner, s.bakery).crm({ op: "load" }));
  assert.equal(kinds(bakery, "studio_config")[0].config.pipelines[0].stages[0].name, "New");
  const main = kinds(ok(await s.owner.crm({ op: "load" })), "studio_config");
  assert.deepEqual(main.map((r) => r.id), [STUDIO_CONFIG_ID], "the view of everything keeps the settings installed apps know");
});

test("one sign-in works in two businesses with a different role in each", async (t) => {
  const s = await twoBusinesses(t), email = "both@example.invalid";
  const academy = await s.join(s.academy, "both-a", "Manager", { email });
  ok(await inBusiness(s.owner, s.bakery).crm({ op: "save", data: { id: "both-b", kind: "member", name: "Both", email, role: "Telecaller", enabled: true } }));
  const bakery = inBusiness(academy, s.bakery);
  const [a, b] = [ok(await academy.crm({ op: "start" })).user, ok(await bakery.crm({ op: "start" })).user];
  assert.deepEqual([a.role, a.memberId, a.access.scope], ["Manager", "both-a", "all"]);
  assert.deepEqual([b.role, b.memberId, b.access.scope], ["Telecaller", "both-b", "own"]);
  assert.equal(a.businesses.length, 2);
  // Rights of one business do not reach into the other.
  ok(await inBusiness(s.owner, s.bakery).crm({ op: "save", data: lead("cake", "+919800000001") }));
  assert.equal(kinds(ok(await bakery.crm({ op: "load" })), "lead").length, 0, "own records only, as a telecaller");
  refused(await academy.crm({ op: "save", data: lead("bad", "+919800000002", { owner: "both-b" }) }), /team member/);
  // Leaving one business keeps the other, without signing out.
  const row = (await s.sql("SELECT data,rev FROM records WHERE id='both-b'"))[0];
  ok(await inBusiness(s.owner, s.bakery).crm({ op: "save", data: { ...JSON.parse(row.data), rev: row.rev, enabled: false } }));
  refused(await bakery.crm({ op: "load" }), /not a member/);
  assert.equal(ok(await academy.crm({ op: "load" })).user.businesses.length, 1);
  refused(await inBusiness(academy, "main").crm({ op: "load" }), /not a member/);
  refused(await inBusiness(academy, "ws_does_not_exist").crm({ op: "load" }), /not a member/);
});

test("a business admin manages only the own team and cannot make admins or take over accounts", async (t) => {
  const s = await twoBusinesses(t);
  const admin = await s.join(s.academy, "ac-admin", "Business Admin"), other = await s.join(s.bakery, "bk-admin", "Business Admin");
  const seller = await s.join(s.academy, "ac-rep", "Sales", {}, admin);
  assert.equal(ok(await seller.crm({ op: "load" })).user.role, "Sales");
  const member = (id, extra) => ({ id, kind: "member", name: id, email: id + "@example.invalid", role: "Sales", enabled: true, ...extra });
  refused(await admin.crm({ op: "save", data: member("boss", { role: "Business Admin" }) }), /Super Admin/);
  const self = (await s.sql("SELECT data,rev FROM records WHERE id='ac-admin'"))[0];
  refused(await admin.crm({ op: "save", data: { ...JSON.parse(self.data), rev: self.rev, name: "Changed" } }), /Super Admin/);
  refused(await seller.crm({ op: "save", data: member("pal") }), /owner/);
  // The bakery's people are out of reach: not readable, not editable, no passwords.
  const rep = (await s.sql("SELECT data,rev FROM records WHERE id='ac-rep'"))[0];
  refused(await other.crm({ op: "save", data: { ...JSON.parse(rep.data), rev: rep.rev, role: "Manager" } }));
  refused(await other.crm({ op: "remove", id: "ac-rep", rev: rep.rev }));
  refused(await other.auth({ action: "temporary", id: "ac-rep" }), /Only the admin/);
  // Somebody of another business cannot be added by a Business Admin, also not under another spelling or by an edit.
  for (const email of ["ac-rep@example.invalid", "AC-Rep@Example.invalid"]) refused(await other.crm({ op: "save", data: member("trap", { email, enabled: false }) }), /ask the Super Admin/);
  const own = ok(await other.crm({ op: "save", data: member("bk-new") })).saved[0];
  refused(await other.crm({ op: "save", data: { ...own, email: "ac-rep@example.invalid" } }), /ask the Super Admin/);
  // The Super Admin may. Even then the Business Admin has no way to set that person's password, but can still edit the entry.
  const shared = ok(await inBusiness(s.owner, s.bakery).crm({ op: "save", data: member("trap", { email: "ac-rep@example.invalid" }) })).saved[0];
  ok(await other.crm({ op: "save", data: { ...shared, role: "Telecaller" } }));
  refused(await other.auth({ action: "temporary", id: "trap" }), /another business/);
  // The same trick against the account of the Super Admin.
  refused(await other.crm({ op: "save", data: member("trap2", { email: "owner@example.invalid" }) }), /owner already/);
});

test("the Super Admin appoints an admin, who builds the own team; everyone sets their own password", async (t) => {
  const s = await twoBusinesses(t);
  // Appointing works for any business without opening it first.
  const row = { id: "new-admin", kind: "member", name: "Asha", email: "asha@example.invalid", role: "Business Admin", enabled: true };
  ok(await s.owner.crm({ op: "save", business: s.bakery, data: row }));
  assert.deepEqual(ok(await s.owner.crm({ op: "businesses", action: "list" })).businesses.map((b) => [b.id, b.admins.map((a) => a.email)]).find(([id]) => id === s.bakery), [s.bakery, ["asha@example.invalid"]]);
  const admin = await s.join(s.bakery, "bk-boss", "Business Admin"), seller = await s.join(s.bakery, "bk-rep", "Sales", {}, admin);
  // The admin decides what the employee may use, and it applies at once.
  const rep = (await s.sql("SELECT data,rev FROM records WHERE id='bk-rep'"))[0], flags = (on) => ({ create: on, read: on, edit: on, delete: false, export: false });
  ok(await admin.crm({ op: "save", data: { ...JSON.parse(rep.data), rev: rep.rev, access: { scope: "own", team: "", modules: { leads: flags(true), tasks: flags(false), calls: flags(false), inbox: flags(false), workflows: flags(false) } } } }));
  const seen = ok(await seller.crm({ op: "load" })).user.access.modules;
  assert.deepEqual([seen.leads.read, seen.tasks.read, seen.calls.read], [true, false, false]);
  assert.ok(ok(await admin.auth({ action: "temporary", id: "bk-rep" })).password, "the admin resets the employee");
  refused(await admin.auth({ action: "temporary", id: "new-admin" }), /Only the admin/);
  refused(await admin.crm({ op: "businesses", action: "list" }), /Super Admin/);
});

test("records of one business cannot be read, changed or linked from the other", async (t) => {
  const s = await twoBusinesses(t);
  const a = await s.join(s.academy, "ac-admin", "Business Admin"), b = await s.join(s.bakery, "bk-admin", "Business Admin");
  ok(await a.crm({ op: "save", data: lead("student", "+919811111111", { name: "Secret Student" }) }));
  ok(await a.crm({ op: "save", data: { id: "n1", kind: "note", lead: "student", body: "private note" } }));
  ok(await a.crm({ op: "save", data: { id: "t1", kind: "task", title: "private task", due: Date.now() + 1e6, done: false, lead: "student", owner: "ac-admin" } }));
  ok(await consent(a, "student"));
  const knowledge = ok(await a.voice("knowledge_save", { data: { title: "Fees", kind: "faq", content: "The secret academy fee is 9999 rupees for the course." } }));
  const agent = await s.agent(a, "Asha");
  // The same person may be a customer of both businesses. These stay two separate records.
  ok(await b.crm({ op: "save", data: lead("student-b", "+919811111111") }));
  const [row] = await s.sql("SELECT rev FROM records WHERE id='student'");
  for (const x of [
    { op: "save", data: { ...lead("student", "+919811111111"), rev: row.rev } },
    { op: "save", data: { id: "n2", kind: "note", lead: "student", body: "x" } },
    { op: "save", data: { id: "t2", kind: "task", title: "x", due: Date.now(), done: false, lead: "student", owner: "bk-admin" } },
    { op: "save", data: lead("x1", "+919822222222", { owner: "ac-admin" }) },
    { op: "save", data: lead("x2", "+919822222223", { workspace: s.academy }) },
    { op: "remove", id: "t1", rev: 1 },
    { op: "ai", action: "summarize_lead", leadId: "student" },
    { op: "leads", action: "lead", id: "student" },
    { op: "voice", action: "read", id: "student" },
    { op: "aivoice", action: "agent_get", id: agent },
    { op: "aivoice", action: "knowledge_get", id: knowledge.id },
    { op: "aivoice", action: "consent_grant", lead: "student", data: { kinds: ["call"], source: "x", evidence: "xxxxx" } },
    { op: "aivoice", action: "call_place", data: { lead: "student", agent, mode: "simulation", nonce: "n" } },
  ]) refused(await b.crm(x));
  const text = [];
  for (const x of [{ op: "start" }, { op: "load" }, { op: "export", kind: "leads" }, { op: "android_sync", snapshot: true }, { op: "notifications" }, { op: "config_export" }, { op: "import_history" }, { op: "automation_history" }, { op: "leads", action: "queue" }, { op: "leads", action: "intake" }, { op: "leads", action: "handovers" }, { op: "leads", action: "report" }, { op: "aivoice", action: "options" }, { op: "aivoice", action: "agents" }, { op: "aivoice", action: "knowledge" }, { op: "aivoice", action: "knowledge_search", q: "academy fee" }, { op: "aivoice", action: "consents" }, { op: "aivoice", action: "calls" }, { op: "ai", action: "employee_insights" }])
    text.push(JSON.stringify((await b.crm(x)).body));
  for (const secret of ["Secret Student", "private note", "private task", "9999", "ac-admin", "Asha", s.academy]) assert.ok(!text.some((v) => v.includes(secret)), secret + " leaked: " + text.find((v) => v.includes(secret))?.slice(0, 300));
  // Naming the other business does not help either.
  refused(await b.crm({ op: "load", business: s.academy }), /not a member/);
  refused(await b.crm({ op: "backup" }), /owner/);
  assert.ok(!JSON.stringify(ok(await b.voice("agents", { workspace: s.academy }))).includes("Asha"));
});

test("the database refuses what crosses two businesses, even past the server", async (t) => {
  const s = await twoBusinesses(t), a = await s.join(s.academy, "ac-admin", "Business Admin");
  ok(await a.crm({ op: "save", data: lead("student", "+919811111111") }));
  const put = (id, kind, data) => s.storage.DB.prepare("INSERT INTO records(id,kind,data,updated) VALUES(?,?,?,1)").bind(id, kind, JSON.stringify(data)).run();
  await assert.rejects(put("t9", "task", { lead: "student", owner: "me", workspace: s.bakery }), /another business/);
  await assert.rejects(put("l9", "lead", { name: "x", owner: "ac-admin", workspace: s.bakery }), /another business/);
  await assert.rejects(s.storage.DB.prepare("UPDATE records SET data=(data::jsonb || jsonb_build_object('workspace',?::text))::text WHERE id='student'").bind(s.bakery).run(), /cannot move/);
  await assert.rejects(put("m9", "member", { email: "AC-ADMIN@example.invalid", enabled: true, workspace: s.academy }), /unique|duplicate/i);
  await assert.rejects(s.storage.DB.prepare("INSERT INTO handovers(id,business_id,lead_id,event_key,reason,created_at,updated_at) VALUES('h',?,'student','k','qualified',1,1)").bind(s.bakery).run(), /another business/);
  await assert.rejects(put("z9", "lead", { workspace: "ws_gone" }), /foreign key/i);
  await put("n9", "note", { lead: "student", body: "x" });
  assert.equal((await s.sql("SELECT business_id FROM records WHERE id='n9'"))[0].business_id, s.academy, "a note follows its customer");
});

test("a deactivated business is closed for its people and its calls, and opens again unchanged", async (t) => {
  const s = await twoBusinesses(t), a = await s.join(s.academy, "ac-admin", "Business Admin");
  const b = ok(await s.owner.crm({ op: "businesses", action: "list" })).businesses.find((x) => x.id === s.academy);
  ok(await s.owner.crm({ op: "businesses", action: "update", id: b.id, rev: b.rev, data: { status: "suspended" } }));
  refused(await a.crm({ op: "load" }), /suspended/);
  refused(await s.owner.crm({ op: "businesses", action: "update", id: "main", rev: 1, data: { status: "suspended" } }), /first business/);
  ok(await s.owner.crm({ op: "businesses", action: "update", id: b.id, rev: b.rev + 1, data: { status: "active" } }));
  ok(await a.crm({ op: "load" }));
});

test("phone sync starts again when another business is opened and never mixes them", async (t) => {
  const s = await twoBusinesses(t), email = "both@example.invalid";
  const a = await s.join(s.academy, "both-a", "Manager", { email });
  ok(await inBusiness(s.owner, s.bakery).crm({ op: "save", data: { id: "both-b", kind: "member", name: "Both", email, role: "Manager", enabled: true } }));
  const b = inBusiness(a, s.bakery);
  ok(await a.crm({ op: "save", data: lead("student", "+919811111111") }));
  ok(await b.crm({ op: "save", data: lead("cake", "+919822222222") }));
  const first = ok(await a.crm({ op: "android_sync" }));
  assert.deepEqual(kinds(first, "lead").map((r) => r.id), ["student"]);
  const other = ok(await b.crm({ op: "android_sync", cursor: first.cursor }));
  assert.equal(other.reset, true, "the cursor of one business is worth nothing in the other");
  assert.deepEqual(kinds(other, "lead").map((r) => r.id), ["cake"]);
  const delta = ok(await a.crm({ op: "android_sync", cursor: first.cursor }));
  assert.equal(delta.reset, false);
  assert.ok(!JSON.stringify(delta.records).includes("cake"));
});

test("passwords are longer, guessing is limited per person, and sign-ins are recorded", async (t) => {
  const s = await twoBusinesses(t);
  ok(await s.owner.crm({ op: "save", data: { id: "p1", kind: "member", name: "P", email: "p1@example.invalid", role: "Sales", enabled: true } }));
  const { password } = ok(await s.owner.auth({ action: "temporary", id: "p1" })), c = s.client();
  ok(await c.auth({ action: "login", email: "p1@example.invalid", password }));
  refused(await c.auth({ action: "password", current: password, password: "short1" }), /10/);
  ok(await c.auth({ action: "password", current: password, password: "long-enough-1" }));
  let last;
  for (let i = 0; i < 11; i++) last = await s.client().auth({ action: "login", email: "p1@example.invalid", password: "wrong-" + i });
  assert.equal(last.code, 429);
  assert.match(last.body.error, /this account/);
  const log = (await s.sql("SELECT what FROM actions WHERE actor='p1@example.invalid'")).map((r) => r.what);
  assert.ok(log.includes("Sign-in refused: wrong password"));
});

test("live updates carry one business only, and nothing at all when the business is unknown", async (t) => {
  const s = await twoBusinesses(t);
  ok(await inBusiness(s.owner, s.academy).crm({ op: "save", data: lead("student", "+919811111111") }));
  ok(await inBusiness(s.owner, s.bakery).crm({ op: "save", data: lead("cake", "+919822222222") }));
  const leads = async (business, owner) => (await s.sql(liveQuery(business, owner))).filter((r) => r.kind === "lead").map((r) => r.id).sort();
  assert.deepEqual(await leads(s.academy, false), ["student"]);
  assert.deepEqual(await leads(s.bakery, false), ["cake"]);
  assert.deepEqual(await leads(null, true), ["cake", "student"], "the Super Admin's view of everything");
  assert.throws(() => liveQuery(null, false), /Choose a business/);
  assert.throws(() => liveQuery("x' OR '1'='1", true), /Choose a business/);
});

test("a temporary password works for 24 hours; then the account locks until the admin of the business unlocks it", async (t) => {
  const s = await twoBusinesses(t), mail = "tp@example.invalid", login = (c, password) => c.auth({ action: "login", email: mail, password });
  const admin = await s.join(s.academy, "tp-admin", "Business Admin"), other = await s.join(s.bakery, "tp-other", "Business Admin");
  ok(await admin.crm({ op: "save", data: { id: "tp", kind: "member", name: "Tara", email: mail, role: "Sales", enabled: true } }));
  const state = async (c) => ok(await c.auth({ action: "team" })).people.tp;
  assert.deepEqual(await state(admin), { state: "none", until: null });
  assert.equal(await state(other), undefined, "nothing about people of another business");
  const first = ok(await admin.auth({ action: "temporary", id: "tp" })), one = s.client();
  assert.match(first.password, /^[a-z2-9]{4}-[a-z2-9]{4}-[a-z2-9]{4}$/);
  assert.ok(Math.abs(first.until - Date.now() - 24 * 3600000) < 60000);
  ok(await login(one, first.password));
  // It works, and every screen knows that an own password is missing.
  assert.equal(ok(await one.crm({ op: "load" })).user.temporaryUntil, first.until);
  assert.equal((await state(admin)).state, "temporary");
  refused(await one.auth({ action: "password", current: first.password, password: first.password }), /different/);
  // The 24 hours are over: signed out everywhere, and the right password no longer helps.
  await s.sql("UPDATE accounts SET temporary_until=" + (Date.now() - 1) + " WHERE email='" + mail + "'");
  assert.equal((await one.crm({ op: "load" })).code, 401);
  const refusal = await login(s.client(), first.password);
  assert.equal(refusal.body.code, "account_locked");
  assert.match(refusal.body.error, /ask your admin/i);
  assert.doesNotMatch((await login(s.client(), "a wrong password")).body.error, /locked/, "a stranger learns nothing");
  assert.equal((await state(admin)).state, "locked");
  const notices = (c) => c.crm({ op: "load" }).then((r) => ok(r).records.filter((x) => x.kind === "notification" && x.title === "Account locked"));
  assert.equal((await notices(admin)).length, 1, "told once");
  assert.equal((await notices(other)).length, 0);
  // Only the own admin, or the Super Admin, unlocks.
  refused(await other.auth({ action: "temporary", id: "tp" }), /Only the admin/);
  refused(await one.auth({ action: "team" }));
  const second = ok(await admin.auth({ action: "temporary", id: "tp" })), two = s.client();
  assert.notEqual(second.password, first.password);
  refused(await login(s.client(), first.password), /incorrect/);
  ok(await login(two, second.password));
  ok(await two.auth({ action: "password", current: second.password, password: "my own password" }));
  assert.equal(ok(await two.crm({ op: "load" })).user.temporaryUntil, null);
  assert.deepEqual(await state(admin), { state: "own", until: null });
  ok(await login(s.client(), "my own password"));
  // The old ways are gone.
  for (const action of ["issue", "activate"]) refused(await admin.auth({ action, id: "tp", code: "x", email: mail, password: "long-enough-1" }), /Unknown account action/);
  assert.equal((await s.sql("SELECT to_regclass('passes') AS t"))[0].t, null);
  // Somebody without a business admin is unlocked by the Super Admin.
  ok(await s.owner.crm({ op: "save", business: "main", data: { id: "solo", kind: "member", name: "Solo", email: "solo@example.invalid", role: "Sales", enabled: true } }));
  const solo = ok(await s.owner.auth({ action: "temporary", id: "solo" }));
  await s.sql("UPDATE accounts SET temporary_until=1 WHERE email='solo@example.invalid'");
  refused(await s.client().auth({ action: "login", email: "solo@example.invalid", password: solo.password }), /locked/);
  assert.equal((await notices(s.owner)).filter((n) => n.recipient === "me").length, 1);
});
