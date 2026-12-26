// The local model service: files are checked before use, and a program that stops is started again.
import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawn, spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { existsSync, readFileSync } from "node:fs";
import { createServer } from "node:net";
import { once } from "node:events";
import { keeper, manifest, ownSecret, settings, taskScript, verify, wish } from "../tools/voice-service.mjs";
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
test("a program that calls itself healthy but fails every real request is started again", async (t) => {
  let broken = false, asked = 0;
  const k = keeper({ name: "lost card", start: () => { broken = false; return spawn(process.execPath, ["-e", "setInterval(()=>{},1000)"], { windowsHide: true }); }, healthy: async () => true, prove: async () => { asked++; if (broken) throw Error("HTTP 500"); }, proof: 30, every: 10, delays: [10] });
  t.after(() => k.stop());
  await until(() => asked > 2, "real requests while healthy");
  const pid = k.status().pid;
  assert.equal(k.status().restarts, 0);
  broken = true;
  await until(() => k.status().state === "ready" && k.status().pid !== pid, "a new start");
  assert.equal(k.status().restarts, 1);
});
test("starting without a secret or models explains what to do and starts nothing", () => {
  const r = spawnSync(process.execPath, ["tools/voice-service.mjs", "start"], { env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, VOICE_MODELS: "no-such-folder", VOICE_PORTS: "1,2,3,4" }, encoding: "utf8" });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /CRM_VOICE_ENGINE_TOKEN[\s\S]*model folder does not exist/);
});
test("a program given up on is tried again later, not every second", async (t) => {
  let works = false, starts = 0;
  const k = keeper({ name: "later", start: () => { starts++; return spawn(process.execPath, ["-e", works ? "setInterval(()=>{},1000)" : "process.exit(1)"], { windowsHide: true }); }, healthy: async () => works, every: 20, delays: [5], limit: 2, rest: 300 });
  t.after(() => k.stop());
  await until(() => k.status().state === "failed", "giving up");
  assert.equal(starts, 2);
  works = true;
  await until(() => k.status().state === "ready", "another attempt");
  assert.equal(starts, 3);
});
test("development and production never share ports, logs, startup task or secret", (t) => {
  const dev = settings({}), live = settings({ VOICE_PROFILE: "production" });
  assert.equal(Object.values(dev.ports).filter((p) => Object.values(live.ports).includes(p)).length, 0);
  assert.notEqual(dev.logs, live.logs);
  assert.notEqual(dev.task, live.task);
  assert.throws(() => settings({ VOICE_PROFILE: "test" }), /development/);
  assert.throws(() => settings({ VOICE_CRM_ENV: ".env.local" }), /must not run the CRM/);
  assert.equal(settings({ VOICE_PROFILE: "production", VOICE_CRM_ENV: ".env.local" }).crm.port, 4310);
  const folder = mkdtempSync(join(tmpdir(), "voice-secret-"));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const token = "s".repeat(40);
  ownSecret({ profile: "development", token }, folder);
  ownSecret({ profile: "development", token }, folder);
  assert.throws(() => ownSecret({ profile: "production", token }, folder), /already used for development/);
  ownSecret({ profile: "production", token: token + "2" }, folder);
  assert.ok(!readFileSync(join(folder, "secret-development.sha256"), "utf8").includes(token));
  // Nothing from a path or name is ever written into the Windows command.
  assert.match(taskScript("install"), /IgnoreNew.*AtLogOn.*Minutes 5/s);
  assert.doesNotMatch(taskScript("install"), /[A-Z]:\\/);
});
test("the manager: one copy only, back after being killed, and a stop that lasts", async (t) => {
  const folder = mkdtempSync(join(tmpdir(), "voice-manager-")), logs = join(folder, "runtime", "logs"), ports = [];
  mkdirSync(join(folder, "models"));
  for (let i = 0; i < 5; i++) { const s = createServer().listen(0, "127.0.0.1"); await once(s, "listening"); ports.push(s.address().port); s.close(); await once(s, "close"); }
  // A stand-in for the CRM's settings: no database, so the CRM stops at once and is started again.
  writeFileSync(join(folder, "crm.env"), "CRM_ORIGIN=not-an-address\n");
  const env = { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, TEMP: process.env.TEMP, CRM_VOICE_ENGINE_TOKEN: "m".repeat(40), VOICE_MODEL_KEY: "k".repeat(20), VOICE_MODELS: join(folder, "models"), VOICE_LLAMA: process.execPath, VOICE_PYTHON: process.execPath, VOICE_LOGS: logs, VOICE_PORTS: ports.slice(0, 4).join(), VOICE_CRM_ENV: join(folder, "crm.env"), VOICE_CRM_PORT: String(ports[4]) };
  const tool = (...args) => spawn(process.execPath, ["tools/voice-service.mjs", ...args], { env, windowsHide: true, stdio: "ignore" }), once1 = (...args) => spawnSync(process.execPath, ["tools/voice-service.mjs", ...args], { env, encoding: "utf8", windowsHide: true });
  const status = async () => { try { return await (await fetch("http://127.0.0.1:" + ports[3] + "/status", { headers: { Authorization: "Bearer " + env.CRM_VOICE_ENGINE_TOKEN } })).json(); } catch { return null; } };
  const all = [];
  t.after(async () => { for (const p of all) p.kill("SIGKILL"); await new Promise((r) => setTimeout(r, 300)); rmSync(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); });
  all.push(tool("start", "--auto"));
  await until(async () => (await status())?.parts.find((p) => p.name === "crm")?.restarts > 0, "the CRM part being started again");
  const s = await status();
  assert.match(s.parts.find((p) => p.name === "llm").note, /missing or damaged/, "one part without its files does not stop the others");
  assert.equal((await fetch("http://127.0.0.1:" + ports[3] + "/status")).status, 401);
  const second = once1("start", "--auto");
  assert.equal(second.status, 1);
  assert.match(second.stderr, /already running/);
  // Killed, as after a crash. Windows starts it again.
  const gone = once(all[0], "exit");
  all[0].kill("SIGKILL");
  await gone;
  assert.equal(await status(), null);
  all.push(tool("start", "--auto"));
  await until(status, "the manager being back");
  // The owner's "off" outlives a restart of the manager; the CRM part is not affected by it.
  assert.match(once1("off").stdout, /Done/);
  const again = once(all[1], "exit");
  all[1].kill("SIGKILL");
  await again;
  all.push(tool("start", "--auto"));
  const off = await until(async () => { const x = await status(); return x?.parts.length === 4 && x; }, "the manager after off");
  assert.deepEqual([off.on, off.parts.find((p) => p.name === "speech").state], [false, "stopped"]);
  const end = once(all[2], "exit");
  assert.match(once1("stop").stdout, /Done/);
  await end;
  assert.equal(wish(logs), "stopped");
  assert.match(once1("start", "--auto").stdout, /Stopped by the owner/);
  assert.equal(await status(), null, "Windows does not undo a stop");
  assert.ok(existsSync(join(logs, "service.log")) && !readFileSync(join(logs, "service.log"), "utf8").includes(env.CRM_VOICE_ENGINE_TOKEN));
});
