import test from "node:test";
import assert from "node:assert/strict";
import { backend } from "./support/fixture.mjs";
import { STUDIO_CONFIG_ID, defaultStudioConfig } from "../app/config-studio.mjs";

test("workspace recording retention removes expired review data and its private audio", async (t) => {
  const { owner, storage } = await backend(t);
  const config = defaultStudioConfig();
  config.security.retentionDays = 30;
  const saved = await owner.crm({ op: "studio", data: { id: STUDIO_CONFIG_ID, kind: "studio_config", config } });
  assert.equal(saved.code, 200, JSON.stringify(saved.body));
  const key = "audio/retention-call/expired.m4a";
  await storage.BUCKET.put(key, Buffer.from("private recording"));
  const now = Date.now();
  await storage.DB.prepare("INSERT INTO call_reviews VALUES(?,?,?,?)").bind("retention-call", 1, JSON.stringify({ transcript: "private transcript", audio: { key } }), now - 31 * 86400000).run();
  await storage.DB.prepare("UPDATE maintenance SET updated=? WHERE job='recording-retention'").bind(now - 86400001).run();
  await owner.crm({ op: "load" });
  assert.equal(await storage.DB.prepare("SELECT call_id FROM call_reviews WHERE call_id=?").bind("retention-call").first(), null);
  assert.equal(await storage.BUCKET.get(key), null);
  const actions = await owner.crm({ op: "load" });
  assert.ok(actions.body.actions.some((a) => a.what.includes("Applied call-review retention")));
});
