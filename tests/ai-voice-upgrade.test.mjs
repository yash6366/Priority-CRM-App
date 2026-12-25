// The upgrade of a CRM that already holds data, and what the owner's backup contains.
import test from "node:test";
import assert from "node:assert/strict";
import { cp, mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { openStorage } from "../server/storage.mjs";
import { backend } from "./support/fixture.mjs";
import { consent, enableVoice, lead, ok, publishedAgent } from "./support/voice.mjs";

const poolFor = (pg) => {
  const query = async (input, params = []) => {
    const { text, values } = typeof input === "string" ? { text: input, values: params } : input;
    const r = await pg.query(text, values);
    return { rows: r.rows, rowCount: r.affectedRows ?? r.rows.length };
  };
  return { query, connect: async () => ({ query, release() {} }), end: async () => {} };
};

test("the AI Voice migration keeps every existing record", async (t) => {
  const old = await mkdtemp(join(tmpdir(), "crm-schema-")), pg = new PGlite();
  t.after(async () => { await pg.close(); await rm(old, { recursive: true, force: true }); });
  for (const f of await readdir("drizzle")) if (/^000[0-7].*\.sql$/.test(f)) await cp(join("drizzle", f), join(old, f));
  await openStorage({ poolOverride: poolFor(pg), migrations: old });
  for (const [id, kind, data] of [["l1", "lead", { name: "Old lead", phone: "+919800000001", normalized: "919800000001", owner: "me", stage: "New" }], ["m1", "member", { name: "Old member", email: "old@example.invalid", role: "Sales", enabled: true }], ["t1", "task", { title: "Old task", lead: "l1", owner: "m1" }]])
    await pg.query("INSERT INTO records(id,kind,data,rev,updated) VALUES($1,$2,$3,1,1)", [id, kind, JSON.stringify(data)]);
  const before = (await pg.query("SELECT id,kind,data,rev,updated FROM records ORDER BY id")).rows;
  await openStorage({ poolOverride: poolFor(pg) });
  assert.deepEqual((await pg.query("SELECT id,kind,data,rev,updated FROM records ORDER BY id")).rows, before);
  assert.deepEqual((await pg.query("SELECT id FROM voice_workspaces")).rows, [{ id: "main" }]);
  const applied = (await pg.query("SELECT count(*)::int AS n FROM migrations")).rows[0].n;
  await openStorage({ poolOverride: poolFor(pg) });
  assert.equal((await pg.query("SELECT count(*)::int AS n FROM migrations")).rows[0].n, applied, "opening again applies nothing");
});

test("the owner's backup includes AI Voice but no credentials", async (t) => {
  const { owner } = await backend(t);
  await enableVoice(owner);
  await publishedAgent(owner);
  ok(await owner.crm({ op: "save", data: lead("b1", "+919800000002") }));
  ok(await consent(owner, "b1"));
  ok(await owner.voice("provider_save", { data: { kind: "telephony", type: "exotel", name: "Exotel", settings: { sid: "testacct", region: "Mumbai", flow: "1", streaming: false, key: "very-private-key", token: "very-private-token" } } }));
  const { aiVoice } = ok(await owner.crm({ op: "backup" }));
  assert.equal(aiVoice.voice_agents.length, 1);
  assert.equal(aiVoice.voice_consents.length, 1);
  assert.equal(aiVoice.voice_providers[0].name, "Exotel");
  assert.deepEqual(Object.keys(aiVoice.voice_providers[0]).filter((k) => /secret|hash/.test(k)), []);
  assert.doesNotMatch(JSON.stringify(aiVoice), /very-private/);
});
