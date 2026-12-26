// The complete backup: made from one CRM, restored into an empty one, and used there. Fictional data.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { backup, restore } from "../server/backup.mjs";
import { openStorage } from "../server/storage.mjs";
import { accounts } from "../server/accounts.mjs";
import { inBusiness, twoBusinesses } from "./support/businesses.mjs";
import { consent, lead, ok } from "./support/voice.mjs";
import { runQueue } from "../server/aivoice/calls.mjs";

const PASSWORD = "a long backup password";
async function empty(t) {
  const pg = new PGlite(), query = async (input, params = []) => { const { text, values } = typeof input === "string" ? { text: input, values: params } : input, r = await pg.query(text, values); return { rows: r.rows, rowCount: r.affectedRows ?? r.rows.length }; };
  const storage = await openStorage({ poolOverride: { query, connect: async () => ({ query, release() {} }), end: () => pg.close() } });
  t.after(() => storage.close());
  return storage;
}
const rowsOf = async (s, sql) => (await s.DB.prepare(sql).all()).results;
const everything = async (s) => {
  const out = {};
  for (const { t } of await rowsOf(s, "SELECT table_name AS t FROM information_schema.tables WHERE table_schema='public' AND table_type='BASE TABLE' ORDER BY table_name"))
    if (!["sessions", "passes", "rate_limits", "voice_workers"].includes(t)) out[t] = (await rowsOf(s, `SELECT * FROM "${t}"`)).map((r) => JSON.stringify(r)).sort();
  return out;
};

test("a complete backup brings back two businesses exactly, and only into an empty CRM", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "crm-backup-")), file = join(dir, "one.pcb");
  t.after(() => rm(dir, { recursive: true, force: true }));
  const s = await twoBusinesses(t), a = inBusiness(s.owner, s.academy);
  await s.join(s.academy, "a-one", "Sales");
  const agent = await s.agent(a, "Asha"), { id } = ok(await a.voice("campaign_save", { data: { name: "Practice", agent, mode: "simulation", config: { retries: 0 } } }));
  ok(await a.voice("campaign_demo", { id }));
  ok(await a.voice("campaign_action", { id, rev: ok(await a.voice("campaign_get", { id })).campaign.rev, do: "start" }));
  await runQueue(await s.env(), { workspace: s.academy });
  ok(await s.owner.crm({ op: "save", data: { ...lead("odd", "+919800000009"), name: "ಮೀರಾ \"quoted\"\\ line\nnext ? $1" } }));
  ok(await consent(s.owner, "odd"));
  await s.storage.BUCKET.put("sound", Buffer.from([0, 255, 10, 13, 34, 92]));
  const before = await everything(s.storage);
  assert.ok(before.handovers.length && before.voice_calls.length && before.media.length, "there is something to lose");

  const made = await backup(s.storage, file, PASSWORD);
  assert.equal(made.rows, Object.entries(before).filter(([k]) => k !== "migrations").reduce((n, [, r]) => n + r.length, 0));
  const raw = await readFile(file);
  for (const secret of ["owner@example.invalid", "ಮೀರಾ", "records"]) assert.equal(raw.includes(Buffer.from(secret)), false, "nothing readable in the file");
  await assert.rejects(backup(s.storage, file, PASSWORD), /already exists/);
  await assert.rejects(backup(s.storage, join(dir, "two.pcb"), "short"), /12 characters/);

  const target = await empty(t), clean = await everything(target);
  await assert.rejects(restore(target, file, "another password"), /could not be opened/);
  const bad = Buffer.from(raw); bad[bad.length >> 1] ^= 1;
  await writeFile(join(dir, "bad.pcb"), bad);
  await assert.rejects(restore(target, join(dir, "bad.pcb"), PASSWORD), /could not be opened/);
  await writeFile(join(dir, "cut.pcb"), raw.subarray(0, raw.length - 500));
  await assert.rejects(restore(target, join(dir, "cut.pcb"), PASSWORD), /could not be opened/);
  assert.deepEqual(await everything(target), clean, "a failed attempt changes nothing");

  const back = await restore(target, file, PASSWORD);
  assert.equal(back.rows, made.rows);
  assert.deepEqual(await everything(target), before);
  await assert.rejects(restore(target, file, PASSWORD), /already holds data/);

  // It is a working CRM: people can sign in, the rules between businesses hold and new changes get the next number.
  const auth = accounts(target, { business: "QA business", workflows: [] });
  assert.ok((await auth.execute({ action: "login", email: "owner@example.invalid", password: "owner-password-123" }, "")).token);
  const top = Number((await rowsOf(target, "SELECT max(seq) AS n FROM sync_changes"))[0].n);
  await target.DB.prepare("UPDATE records SET data=data WHERE id='odd'").run();
  assert.ok(Number((await rowsOf(target, "SELECT max(seq) AS n FROM sync_changes"))[0].n) > top, "changes are recorded again");
  await assert.rejects(target.DB.prepare("UPDATE handovers SET business_id=?").bind(s.bakery).run(), "the checks between businesses are back on");
});
