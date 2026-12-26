// Rehearsal of the update from the live version (before businesses) with data in every kind of table, the way back, and
// two more borders between businesses. Fictional data in an embedded database.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { backup, backupVersion, restore } from "../server/backup.mjs";
import { openStorage } from "../server/storage.mjs";
import { accounts } from "../server/accounts.mjs";
import { inBusiness, twoBusinesses } from "./support/businesses.mjs";
import { consent, lead, ok, wav } from "./support/voice.mjs";

const poolFor = (pg) => {
  const query = async (input, params = []) => { const { text, values } = typeof input === "string" ? { text: input, values: params } : input, r = await pg.query(text, values); return { rows: r.rows, rowCount: r.affectedRows ?? r.rows.length }; };
  return { query, connect: async () => ({ query, release() {} }), end: async () => {} };
};
const LIVE = (await readdir("drizzle")).filter((f) => /^00(0\d|1[0-3]).*\.sql$/.test(f)).sort();
/** The live version's tables with two voice workspaces, people, customers and their history. */
async function live(t) {
  const pg = new PGlite(), s = await openStorage({ poolOverride: poolFor(pg), upgrade: LIVE });
  t.after(() => pg.close());
  const auth = accounts(s, { business: "QA business", workflows: [] });
  // Today's sign-in code needs a column these old tables do not have. It is only lent for making the account.
  await pg.query("ALTER TABLE accounts ADD COLUMN temporary_until bigint");
  await auth.execute({ action: "setup", name: "QA business", owner: "Test owner", email: "owner@example.invalid", services: ["Repairs"], password: "owner-password-123" }, "");
  await pg.query("ALTER TABLE accounts DROP COLUMN temporary_until");
  await pg.query("INSERT INTO passes VALUES('someone','digest','mina@example.invalid',1)");
  const put = (table, row) => pg.query(`INSERT INTO ${table}(${Object.keys(row).join(",")}) VALUES(${Object.keys(row).map((_, i) => "$" + (i + 1)).join(",")})`, Object.values(row).map((v) => (v && typeof v === "object" && !(v instanceof Uint8Array) ? JSON.stringify(v) : v)));
  const record = (id, kind, data) => put("records", { id, kind, data: JSON.stringify(data), rev: 3, updated: 1000 });
  await put("voice_workspaces", { id: "ws_second", name: "Second", created_at: 1, updated_at: 1 });
  await record("m-main", "member", { name: "Mina", email: "mina@example.invalid", role: "Sales", enabled: true });
  await record("m-second", "member", { name: "Suma", email: "suma@example.invalid", role: "Manager", enabled: true, workspace: "ws_second" });
  await record("l-main", "lead", { ...lead("l-main", "+919800000001", { owner: "m-main" }), normalized: "919800000001", custom: { Area: "Hebbal" } });
  await record("l-second", "lead", { ...lead("l-second", "+919800000001", { owner: "m-second", workspace: "ws_second" }), normalized: "919800000001" });
  await record("t-main", "task", { title: "Call", lead: "l-main", owner: "m-main", due: 5, done: false });
  await record("n-second", "note", { body: "Private", lead: "l-second", author: "m-second" });
  await record("x-gone", "note", { body: "Its workspace no longer exists", workspace: "ws_gone" });
  await put("channels", { name: "WhatsApp", account: "12345678", label: "Shop", secret: "sealed", verified: 1 });
  await put("actions", { id: "a1", actor: "me", what: "Did something", at: 1, state: "saved" });
  await put("call_reviews", { call_id: "t-main", version: 1, data: JSON.stringify({ transcript: "Hello" }), updated: 1 });
  await put("media", { name: "sound", bytes: new Uint8Array([0, 1, 2, 255]) });
  for (const [ws, l] of [["main", "l-main"], ["ws_second", "l-second"]]) {
    await put("voice_agents", { id: "ag-" + ws, workspace_id: ws, name: "Asha", created_by: "me", created_at: 1, updated_at: 1 });
    await put("voice_consents", { id: "co-" + ws, workspace_id: ws, lead_id: l, phone: "919800000001", kind: "call", status: "granted", source: "Form", evidence: "Ticked the box", recorded_by: "me", recorded_at: 1 });
    await put("voice_calls", { id: "ca-" + ws, workspace_id: ws, agent_id: "ag-" + ws, lead_id: l, mode: "simulation", direction: "outbound", provider_type: "simulation", phone: "919800000001", status: "completed", outcome: "qualified", started_at: 1, created_by: "me", updated_at: 1 });
  }
  return { pg, s };
}
const all = async (pg) => {
  const out = {};
  for (const { t } of (await pg.query("SELECT table_name AS t FROM information_schema.tables WHERE table_schema='public' AND table_type='BASE TABLE' ORDER BY 1")).rows) if (!["migrations", "sync_changes"].includes(t)) out[t] = (await pg.query(`SELECT * FROM "${t}"`)).rows.sort((a, b) => (JSON.stringify(a) < JSON.stringify(b) ? -1 : 1));
  return out;
};

test("the update keeps every row and relation, gives each its business, and can be undone from a backup", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "crm-upgrade-")), file = join(dir, "before.pcb"), password = "rehearsal password";
  t.after(() => rm(dir, { recursive: true, force: true }));
  const { pg } = await live(t), before = await all(pg);
  // Exactly what the owner does: a backup with the new program that leaves the old tables alone, then the update.
  await backup(await openStorage({ poolOverride: poolFor(pg), upgrade: false }), file, password);
  assert.deepEqual(await all(pg), before, "making the backup changed nothing");
  const s = await openStorage({ poolOverride: poolFor(pg) }), after = await all(pg);

  assert.equal(after.passes, undefined, "one-time codes are gone");
  assert.ok(after.accounts.every((a) => a.temporary_until === null), "nobody is locked by the update");
  for (const [table, rows] of Object.entries(before).filter(([t]) => t !== "passes")) {
    assert.equal(after[table].length, rows.length, table);
    for (const [i, row] of rows.entries()) {
      const now = after[table].find((r) => (row.id !== undefined ? r.id === row.id : JSON.stringify(Object.values(r)[0]) === JSON.stringify(Object.values(row)[0]))) || after[table][i];
      for (const [k, v] of Object.entries(row)) if (!(table === "voice_workspaces" && k === "name")) assert.deepEqual(now[k], v, table + "." + k);
    }
  }
  const where = Object.fromEntries(after.records.map((r) => [r.id, r.business_id]));
  assert.deepEqual([where["m-main"], where["l-main"], where["t-main"], where["m-second"], where["l-second"], where["n-second"], where["x-gone"]], ["main", "main", "main", "ws_second", "ws_second", "ws_second", "main"]);
  assert.equal(after.channels[0].business_id, "main");
  assert.equal(after.voice_workspaces.find((w) => w.id === "main").name, "Priority Ads Agency");
  assert.ok((await accounts(s, { business: "x", workflows: [] }).execute({ action: "login", email: "owner@example.invalid", password: "owner-password-123" }, "")).token, "the owner signs in as before");
  assert.equal((await pg.query("SELECT count(*)::int AS n FROM lead_lifecycle")).rows[0].n, 2, "existing customers appear in the new lead views");
  await assert.rejects(pg.query("UPDATE records SET data=(data::jsonb||'{\"owner\":\"m-second\"}')::text WHERE id='l-main'"), /another business/);

  // The way back: the old tables from the backup in a new database; and from there the update works again.
  const other = new PGlite();
  t.after(() => other.close());
  const old = await openStorage({ poolOverride: poolFor(other), upgrade: await backupVersion(file, password) });
  await restore(old, file, password);
  const back = await all(other);
  for (const table of ["sessions", "passes"]) assert.equal(back[table].length, 0);
  assert.deepEqual({ ...back, sessions: before.sessions, passes: before.passes, rate_limits: before.rate_limits, voice_workers: before.voice_workers }, before);
  await openStorage({ poolOverride: poolFor(other) });
  assert.equal((await other.query("SELECT business_id AS b FROM records WHERE id='l-second'")).rows[0].b, "ws_second");
});

test("WhatsApp messages reach the business the number is linked to, once, and join the known customer", async (t) => {
  const s = await twoBusinesses(t, { external: true }), a = await s.join(s.academy, "a-admin", "Business Admin"), b = await s.join(s.bakery, "b-admin", "Business Admin"), real = globalThis.fetch;
  let events = [];
  const seen = [];
  globalThis.fetch = async (url, o = {}) => {
    const u = new URL(url);
    seen.push(u.hostname);
    if (u.hostname === "graph.facebook.com") return Response.json({ id: u.pathname.split("/").pop(), display_phone_number: "+91 90000 00000", verified_name: "Shop" });
    if (u.hostname === "receiver.example.workers.dev") return Response.json(o.method === "POST" ? { ok: true } : { events });
    throw Error("Unexpected request to " + u.hostname);
  };
  t.after(() => { globalThis.fetch = real; });
  const link = (c, asset) => c.crm({ op: "connect", data: { channel: "WhatsApp", asset, token: "invented-access-token", relay: "https://receiver.example.workers.dev", readKey: "r".repeat(40) } });
  ok(await link(a, "11111111"));
  assert.match((await link(b, "11111111")).body.error, /already linked to another business/);
  ok(await link(b, "22222222"));
  ok(await a.crm({ op: "save", data: lead("known", "+919811111111", { name: "Meera" }) }));
  events = [{ remote: "919811111111", name: "Meera", mid: "w1", body: "Is the course open?", created: Date.now() - 5000 }, { remote: "919811111112", name: "Ravi", mid: "w2", body: "Hello", created: Date.now() - 4000 }];
  const sync = (c, account) => c.crm({ op: "sync", channel: "WhatsApp", account });
  ok(await sync(a, "11111111"));
  ok(await sync(a, "11111111"));
  const rows = await s.sql("SELECT id,business_id AS b,kind,data::jsonb->>'lead' AS lead,data::jsonb->>'permission' AS permission,data::jsonb->>'normalized' AS phone FROM records WHERE kind IN ('lead','msg')");
  assert.ok(rows.every((r) => r.b === s.academy));
  assert.equal(rows.filter((r) => r.kind === "msg").length, 2, "the same messages again add nothing");
  assert.equal(rows.filter((r) => r.kind === "lead").length, 2);
  assert.ok(rows.some((r) => r.kind === "msg" && r.lead === "known"), "the known customer keeps one record");
  assert.equal(rows.find((r) => r.phone === "919811111112").permission, "Unknown", "a message is no permission to be called");
  assert.equal((await s.sql("SELECT count(*)::int AS n FROM voice_call_queue"))[0].n, 0);
  const intake = ok(await a.leads("intake")).enquiries;
  assert.deepEqual(intake.filter((e) => e.source === "whatsapp").map((e) => e.status).sort(), ["created", "repeat"]);
  assert.equal(ok(await b.leads("intake")).enquiries.length, 0);
  assert.ok((await sync(b, "11111111")).code === 400, "another business cannot read this number");
  assert.ok(!seen.some((h) => !["graph.facebook.com", "receiver.example.workers.dev"].includes(h)));
});

test("recordings and phone calls stay in their business; the app learns when a business is closed to it", async (t) => {
  const s = await twoBusinesses(t), a = await s.join(s.academy, "a-admin", "Business Admin"), b = await s.join(s.bakery, "b-admin", "Business Admin"), then = Date.now() - 3 * 3600000;
  ok(await a.crm({ op: "save", data: lead("st", "+919811111111") }));
  ok(await a.crm({ op: "save", data: { id: "c1", kind: "call", lead: "st", outcome: "Answered", note: "", minutes: 2, direction: "Outgoing", at: then } }));
  assert.equal(JSON.parse((await s.sql("SELECT data FROM records WHERE id='c1'"))[0].data).created, then, "a call sent later keeps the time it happened");
  ok(await a.crm({ op: "save", data: { id: "c2", kind: "call", lead: "st", outcome: "Answered", note: "", minutes: 2, direction: "Outgoing", at: Date.now() + 9e8 } }));
  assert.ok(JSON.parse((await s.sql("SELECT data FROM records WHERE id='c2'"))[0].data).created <= Date.now(), "never in the future");
  ok(await consent(a, "st", ["call", "recording"]));
  const agent = await s.agent(a, "Asha"), key = "voice/x/rec.wav";
  const [{ id: agreed }] = await s.sql("SELECT id FROM voice_consents WHERE kind='recording'");
  await s.storage.DB.prepare("INSERT INTO voice_calls(id,workspace_id,agent_id,lead_id,mode,direction,provider_type,phone,status,started_at,created_by,updated_at) VALUES('vc_r',?,?,'st','simulation','outbound','simulation','919811111111','completed',1,'t',1)").bind(s.academy, agent).run();
  await s.storage.BUCKET.put(key, wav());
  await s.storage.DB.prepare("INSERT INTO voice_recordings(id,workspace_id,call_id,consent_id,object_key,mime,ext,bytes,source,created_by,created_at,expires_at) VALUES('vr_r',?,'vc_r',?,?,'audio/wav','wav',1000,'upload','t',1,?)").bind(s.academy, agreed, key, Date.now() + 1e9).run();
  { const r = await a.voice("recording_audio", { id: "vc_r" }); assert.equal(r.code, 200, JSON.stringify(r.body).slice(0, 200)); }
  for (const action of ["recording_audio", "recording_download", "recording_delete"]) for (const extra of [{}, { workspace: s.academy }]) assert.equal((await b.voice(action, { id: "vc_r", ...extra })).code, 400, action);
  assert.equal((await b.voice("call_get", { id: "vc_r" })).code, 400);
  assert.ok(await s.storage.BUCKET.get(key));

  const no = await b.crm({ op: "load", business: s.academy });
  assert.deepEqual([no.code, no.body.code], [400, "business_unavailable"]);
  const [m] = await s.sql("SELECT rev,data FROM records WHERE id='b-admin'");
  ok(await inBusiness(s.owner, s.bakery).crm({ op: "save", data: { ...JSON.parse(m.data), id: "b-admin", kind: "member", rev: m.rev, enabled: false } }));
  assert.notEqual((await b.crm({ op: "load" })).code, 200, "a membership that ended closes the business at once");
});
