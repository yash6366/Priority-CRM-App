// Runs the local AI for the voice agent: language model, meaning search and speech, on this computer only.
//
//   node --env-file=<file> tools/voice-service.mjs check [--full]   are the model files here and unchanged?
//   node --env-file=<file> tools/voice-service.mjs start            check, start everything and keep it running
//   node --env-file=<file> tools/voice-service.mjs status           what is running now
//   node --env-file=<file> tools/voice-service.mjs restart <name>   restart one part: llm, embed or speech
//   node --env-file=<file> tools/voice-service.mjs stop
//
// Settings: CRM_VOICE_ENGINE_TOKEN and VOICE_MODEL_KEY (secrets, required to start), VOICE_MODELS (folder of the
// model files), VOICE_LLAMA (llama-server program), VOICE_PYTHON (Python with the engine's packages),
// VOICE_PORTS (speech,llm,embed,service; default 8765,8080,8081,8764), VOICE_GPU_LAYERS (default 99; 0 uses no GPU).
// Nothing is downloaded here. Programs listen on 127.0.0.1 only, and secrets are never put on a command line.
import { createHash } from "node:crypto";
import { spawn } from "node:child_process";
import { createReadStream, createWriteStream, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const home = fileURLToPath(new URL("../voice-engine/", import.meta.url)), win = process.platform === "win32";
const settings = (env = process.env) => {
  const [speech, llm, embed, service] = (env.VOICE_PORTS || "8765,8080,8081,8764").split(",").map(Number);
  return {
    models: resolve(env.VOICE_MODELS || join(home, "models")), llama: resolve(env.VOICE_LLAMA || join(home, "runtime/llama/llama-server" + (win ? ".exe" : ""))),
    python: resolve(env.VOICE_PYTHON || join(home, win ? ".venv/Scripts/python.exe" : ".venv/bin/python")), logs: resolve(env.VOICE_LOGS || join(home, "runtime/logs")),
    token: env.CRM_VOICE_ENGINE_TOKEN || "", key: env.VOICE_MODEL_KEY || env.DEMO_MODEL_KEY || "", gpu: env.VOICE_GPU_LAYERS || "99", ports: { speech, llm, embed, service },
  };
};
export const manifest = JSON.parse(readFileSync(join(home, "models.json"), "utf8"));
const NEEDS = { llm: ["llm"], embed: ["embed"], speech: ["stt-kn", "tts-kn"] };

const sum = (path) => new Promise((ok, no) => { const h = createHash("sha256"); createReadStream(path, { highWaterMark: 1 << 20 }).on("data", (b) => h.update(b)).on("end", () => ok(h.digest("hex"))).on("error", no); });
/**
 * Compares the files with models.json. Checksums are remembered with the file's size and time, so an unchanged file
 * is read once; `full` reads everything again. Returns { name: { ok, revision, problems } }.
 */
export async function verify(folder, { full = false, names = Object.keys(manifest), list = manifest } = {}) {
  const memo = join(folder, ".verified.json"), out = {};
  let known = {};
  try { known = JSON.parse(readFileSync(memo, "utf8")); } catch { /* First check. */ }
  for (const name of names) {
    const problems = [];
    for (const [file, want] of Object.entries(list[name].files)) {
      const path = join(folder, name, file), label = name + "/" + file;
      const s = existsSync(path) && statSync(path);
      if (!s) { problems.push(label + " is missing"); continue; }
      if (s.size !== want.size) { problems.push(label + " is incomplete or a different version (" + s.size + " of " + want.size + " bytes)"); continue; }
      const mark = s.size + ":" + s.mtimeMs;
      if (full || known[label]?.mark !== mark) known[label] = { mark, sha256: await sum(path) };
      if (known[label].sha256 !== want.sha256) problems.push(label + " is damaged or a different version (checksum does not match)");
    }
    out[name] = { ok: !problems.length, revision: list[name].revision, problems };
  }
  if (existsSync(folder)) try { writeFileSync(memo, JSON.stringify(known)); } catch { /* A read-only folder is checked in full each time. */ }
  return out;
}
const explain = (report) => Object.entries(report).filter(([, r]) => !r.ok).map(([name, r]) => name + ": " + r.problems.slice(0, 3).join("; ") + (r.problems.length > 3 ? "; and " + (r.problems.length - 3) + " more" : ""));

/**
 * Keeps one program running. A program that stops or stops answering is started again, more slowly each time.
 * `warm` runs once after every start: a model answers its health check long before its first real answer is quick.
 */
export function keeper({ name, start, healthy, warm = async () => {}, log = () => {}, every = 5000, startup = 120000, misses = 3, limit = 6, delays = [1000, 2000, 5000, 15000, 30000, 60000] }) {
  const s = { name, state: "starting", restarts: 0, since: Date.now(), note: "" };
  let child = null, timer = null, stopped = false, fails = 0, deaths = [];
  const set = (state, note = "") => { if (s.state !== state) log(name + ": " + state + (note ? " (" + note + ")" : "")); Object.assign(s, { state, note, since: s.state === state ? s.since : Date.now() }); };
  const run = () => {
    if (stopped) return;
    fails = 0;
    const began = Date.now(), mine = (child = start());
    let gone = false, warmed = false;
    const died = (why) => {
      if (gone) return;
      gone = true;
      clearTimeout(timer);
      if (child === mine) child = null;
      if (stopped) return;
      if (mine.planned) return set("starting", "restart requested"), run();
      deaths = [...deaths.filter((t) => Date.now() - t < 600000), Date.now()];
      // Failing again and again needs a person, not another attempt every second.
      if (deaths.length >= limit) return set("failed", why + ", " + deaths.length + " times in ten minutes. See its log, then use restart.");
      s.restarts++;
      set("restarting", why);
      timer = setTimeout(run, delays[Math.min(deaths.length - 1, delays.length - 1)]);
    };
    mine.once("error", (e) => died("could not start: " + e.code));
    mine.once("exit", (code) => died("stopped with code " + code));
    const look = async () => {
      if (stopped || gone) return;
      const ok = await healthy().then(async (x) => { if (x && !warmed) { await warm(); warmed = true; } return x; }).catch(() => false);
      if (stopped || gone) return;
      if (ok) fails = 0, set("ready");
      else if (s.state === "ready" || Date.now() - began > startup) {
        if (++fails >= misses) { log(name + ": not answering, stopping it"); mine.kill("SIGKILL"); return; }
      }
      timer = setTimeout(look, s.state === "ready" ? every : Math.min(every, 1000));
    };
    timer = setTimeout(look, Math.min(every, 1000));
  };
  run();
  return {
    status: () => ({ ...s, pid: child?.pid || null }),
    restart() { deaths = []; if (child) { child.planned = true; child.kill("SIGKILL"); } else { clearTimeout(timer); set("starting", "restart requested"); run(); } },
    stop() { stopped = true; clearTimeout(timer); const c = child; if (!c) return Promise.resolve(); return new Promise((ok) => { c.once("exit", ok); c.kill(); setTimeout(() => c.kill("SIGKILL"), 5000).unref(); }); },
  };
}

async function start(c) {
  const wrong = [];
  if (c.token.length < 32) wrong.push("Set CRM_VOICE_ENGINE_TOKEN to the same secret of at least 32 characters as the CRM.");
  if (c.key.length < 12) wrong.push("Set VOICE_MODEL_KEY to a secret of at least 12 characters. The CRM's model connection uses the same key.");
  if (!existsSync(c.llama)) wrong.push("The llama-server program was not found at " + c.llama + ". Set VOICE_LLAMA.");
  if (!existsSync(c.python)) wrong.push("Python for the voice engine was not found at " + c.python + ". Set VOICE_PYTHON.");
  if (!existsSync(c.models)) wrong.push("The model folder does not exist: " + c.models + ". Set VOICE_MODELS or download the models with voice-engine/fetch_models.py.");
  if (wrong.length) throw Error(wrong.join("\n"));
  console.log("Checking model files in " + c.models);
  const report = await verify(c.models), bad = explain(report);
  for (const x of bad) console.error("Problem: " + x);
  mkdirSync(c.logs, { recursive: true });
  const bearer = { Authorization: "Bearer " + c.key }, get = async (port, path, headers) => { const r = await fetch("http://127.0.0.1:" + port + path, { headers, signal: AbortSignal.timeout(4000) }); return r.ok && (await r.json()); };
  const ask = async (port, path, body) => { const r = await fetch("http://127.0.0.1:" + port + path, { method: "POST", headers: { ...bearer, "Content-Type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(90000) }); if (!r.ok) throw Error("HTTP " + r.status); await r.arrayBuffer(); };
  // A long, a middling and a short request, as in a conversation.
  const talk = (n) => ask(c.ports.llm, "/v1/chat/completions", { model: "local", max_tokens: 8, messages: [{ role: "user", content: "ನಮಸ್ಕಾರ. The team works Monday to Saturday. ".repeat(n) }] });
  const launch = (name, file, args, env = {}, cwd = home) => () => {
    const out = createWriteStream(join(c.logs, name + ".log"), { flags: "a" }), base = Object.fromEntries(["PATH", "Path", "SystemRoot", "TEMP", "TMP", "HOME", "USERPROFILE", "LOCALAPPDATA", "APPDATA", "ProgramData", "windir", "LD_LIBRARY_PATH"].filter((k) => process.env[k]).map((k) => [k, process.env[k]]));
    // Each program gets only its own secret.
    const child = spawn(file, args, { cwd, env: { ...base, ...env }, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
    child.stdout.pipe(out, { end: false }); child.stderr.pipe(out, { end: false });
    child.once("exit", () => out.end());
    return child;
  };
  const file = (name) => join(c.models, name, Object.keys(manifest[name].files).find((f) => f.endsWith(".gguf")));
  const log = (x) => console.log(new Date().toISOString().slice(0, 19) + " " + x);
  const parts = {
    llm: { start: launch("llm", c.llama, ["-m", file("llm"), "--host", "127.0.0.1", "--port", String(c.ports.llm), "--reasoning", "off", "-ngl", c.gpu, "-c", "8192", "-np", "1"], { LLAMA_API_KEY: c.key }), healthy: () => get(c.ports.llm, "/health", bearer), warm: async () => { for (const n of [80, 20, 1]) await talk(n); } },
    embed: { start: launch("embed", c.llama, ["-m", file("embed"), "--embeddings", "--pooling", "cls", "--host", "127.0.0.1", "--port", String(c.ports.embed), "-ngl", c.gpu, "-c", "8192", "-b", "8192", "-ub", "8192", "-np", "1"], { LLAMA_API_KEY: c.key }), healthy: () => get(c.ports.embed, "/health", bearer), warm: () => ask(c.ports.embed, "/v1/embeddings", { model: "bge-m3", input: ["ನಮಸ್ಕಾರ", "The office is open. ".repeat(40)] }) },
    speech: { start: launch("speech", c.python, ["-m", "uvicorn", "main:app", "--host", "127.0.0.1", "--port", String(c.ports.speech)], { ENGINE_TOKEN: c.token, ENGINE_MODELS: c.models, PYTHONUTF8: "1", NO_COLOR: "1", HF_HUB_OFFLINE: "1" }), healthy: async () => (await get(c.ports.speech, "/health", { Authorization: "Bearer " + c.token })).ok },
  };
  const running = {}, off = {};
  for (const [name, p] of Object.entries(parts)) {
    const missing = NEEDS[name].filter((m) => !report[m].ok);
    // A part whose files are missing or damaged is left off; the others still run.
    if (missing.length) off[name] = { name, state: "failed", note: "Its model files are missing or damaged: " + missing.join(", "), restarts: 0, pid: null };
    else running[name] = keeper({ name, ...p, log });
  }
  const status = () => ({ models: Object.fromEntries(Object.entries(report).map(([k, r]) => [k, { ok: r.ok, revision: r.revision, problems: r.problems.slice(0, 3) }])), parts: [...Object.values(running).map((k) => k.status()), ...Object.values(off)] });
  const stop = async () => { server.close(); await Promise.all(Object.values(running).map((k) => k.stop())); process.exit(0); };
  const server = createServer((req, res) => {
    const say = (code, body) => { res.writeHead(code, { "Content-Type": "application/json" }); res.end(JSON.stringify(body)); };
    // A web page can reach this address too, but never knows the secret.
    if (req.headers.authorization !== "Bearer " + c.token || req.headers.origin) return say(401, { error: "Not allowed." });
    const { pathname, searchParams } = new URL(req.url, "http://localhost");
    if (req.method === "GET" && pathname === "/status") return say(200, status());
    if (req.method === "POST" && pathname === "/stop") return say(200, { ok: true }), void stop();
    if (req.method === "POST" && pathname === "/restart") {
      const k = Object.hasOwn(running, searchParams.get("name")) && running[searchParams.get("name")];
      if (!k) return say(404, { error: "Unknown part, or its model files are missing." });
      return k.restart(), say(200, { ok: true });
    }
    say(404, { error: "Not found." });
  });
  server.on("error", (e) => { console.error(e.code === "EADDRINUSE" ? "The service is already running on port " + c.ports.service + "." : e.message); process.exit(1); });
  server.listen(c.ports.service, "127.0.0.1");
  process.on("SIGINT", stop); process.on("SIGTERM", stop);
}
async function main([command, name]) {
  const c = settings(), call = async (method, path) => { try { const r = await fetch("http://127.0.0.1:" + c.ports.service + path, { method, headers: { Authorization: "Bearer " + c.token }, signal: AbortSignal.timeout(5000) }); return await r.json(); } catch { throw Error("The service is not running."); } };
  if (command === "check") {
    const report = await verify(c.models, { full: name === "--full" });
    for (const [k, r] of Object.entries(report)) console.log((r.ok ? "ok      " : "PROBLEM ") + k.padEnd(14) + " version " + r.revision.slice(0, 12) + (r.ok ? "" : "\n        " + r.problems.slice(0, 5).join("\n        ")));
    if (explain(report).length) process.exitCode = 1;
  } else if (command === "start") await start(c);
  else if (command === "status") {
    const s = await call("GET", "/status");
    for (const p of s.parts || []) console.log(p.name.padEnd(8) + p.state + (p.pid ? ", process " + p.pid : "") + (p.restarts ? ", restarted " + p.restarts + " times" : "") + (p.note ? ". " + p.note : ""));
    if (s.error) throw Error(s.error);
  } else if (command === "restart" || command === "stop") {
    const r = await call("POST", command === "stop" ? "/stop" : "/restart?name=" + encodeURIComponent(name || ""));
    console.log(r.error || "Done.");
  } else console.log("Use check, start, status, restart <llm|embed|speech> or stop.");
}
if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) main(process.argv.slice(2)).catch((e) => { console.error(e.message); process.exitCode = 1; });
