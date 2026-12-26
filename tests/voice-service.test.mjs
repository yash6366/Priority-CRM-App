// The local model service: files are checked before use, and a program that stops is started again.
import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawn, spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { keeper, manifest, verify } from "../tools/voice-service.mjs";
import { until } from "./support/stream.mjs";

test("missing, incomplete, damaged and unchanged model files are told apart", async (t) => {
  const folder = mkdtempSync(join(tmpdir(), "voice-models-"));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const body = "model weights", list = { ears: { revision: "r1", files: { "a.bin": { size: body.length, sha256: createHash("sha256").update(body).digest("hex") } } } };
  const check = async (o) => (await verify(folder, { list, names: ["ears"], ...o })).ears;
  assert.match((await check()).problems[0], /missing/);
  mkdirSync(join(folder, "ears"));
  writeFileSync(join(folder, "ears", "a.bin"), "model");
  assert.match((await check()).problems[0], /incomplete/);
  writeFileSync(join(folder, "ears", "a.bin"), "modem weights");
  assert.match((await check()).problems[0], /damaged/);
  writeFileSync(join(folder, "ears", "a.bin"), body + "");
  assert.equal((await check({ full: true })).ok, true);
  for (const [name, m] of Object.entries(manifest)) for (const [file, f] of Object.entries(m.files)) assert.ok(/^[0-9a-f]{64}$/.test(f.sha256) && f.size >= 0 && !file.includes(".."), name + "/" + file);
});
test("a stopped program returns, is ready only after its first real answer, and is given up after repeated failures", async (t) => {
  let warmed = 0;
  const wait = () => spawn(process.execPath, ["-e", "setInterval(()=>{},1000)"], { windowsHide: true });
  const good = keeper({ name: "good", start: wait, healthy: async () => true, warm: async () => { warmed++; }, every: 20, delays: [20] });
  t.after(() => good.stop());
  await until(() => good.status().state === "ready", "first start");
  const pid = good.status().pid;
  process.kill(pid);
  await until(() => good.status().state === "ready" && good.status().pid !== pid, "recovery");
  assert.deepEqual([good.status().restarts, warmed], [1, 2]);
  const bad = keeper({ name: "bad", start: () => spawn(process.execPath, ["-e", "process.exit(3)"], { windowsHide: true }), healthy: async () => false, every: 20, delays: [5], limit: 3 });
  t.after(() => bad.stop());
  await until(() => bad.status().state === "failed", "giving up");
  assert.match(bad.status().note, /code 3, 3 times/);
});
test("starting without a secret or models explains what to do and starts nothing", () => {
  const r = spawnSync(process.execPath, ["tools/voice-service.mjs", "start"], { env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, VOICE_MODELS: "no-such-folder", VOICE_PORTS: "1,2,3,4" }, encoding: "utf8" });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /CRM_VOICE_ENGINE_TOKEN[\s\S]*model folder does not exist/);
});
