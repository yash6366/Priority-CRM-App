// Runs the local AI for the voice agent: language model, meaning search and speech, on this computer only.
//
//   node --env-file=<file> tools/voice-service.mjs check [--full]   are the model files here and unchanged?
//   node --env-file=<file> tools/voice-service.mjs start            check, start everything and keep it running
//   node --env-file=<file> tools/voice-service.mjs status           what is running now
//   node --env-file=<file> tools/voice-service.mjs restart <name>   restart one part: llm, embed or speech
//   node --env-file=<file> tools/voice-service.mjs log [name]        what happened, or the end of one part's own log
//   node --env-file=<file> tools/voice-service.mjs off | on         stop or start the models, keeping this manager running
//   node --env-file=<file> tools/voice-service.mjs stop             stop everything, including this manager, until the next "start"
//   node --env-file=<file> tools/voice-service.mjs startup          Windows: does it start at sign-in? Adds "install <file>" or "uninstall"
//
// Settings: CRM_VOICE_ENGINE_TOKEN and VOICE_MODEL_KEY (secrets, required to start), VOICE_MODELS (folder of the
// model files), VOICE_LLAMA (llama-server program), VOICE_PYTHON (Python with the engine's packages),
// VOICE_PORTS (speech,llm,embed,service; default 8765,8080,8081,8764), VOICE_GPU_LAYERS (default 99; 0 uses no GPU).
// VOICE_PROFILE is "development" (default) or "production". Each has its own ports (production: 9765,9080,9081,9764),
// logs, startup task and secret; one refuses to start with the other's secret.
// VOICE_CRM_ENV=<file> also keeps the CRM server itself running, with the settings in that file, on VOICE_CRM_PORT (4310).
// Nothing is downloaded here. Programs listen on 127.0.0.1 only, and secrets are never put on a command line.
import { createHash } from "node:crypto";
import { execFile, spawn } from "node:child_process";
import { appendFileSync, createReadStream, createWriteStream, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { createServer as createSocket } from "node:net";
import { freemem, totalmem } from "node:os";
import { basename, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const home = fileURLToPath(new URL("../voice-engine/", import.meta.url)), win = process.platform === "win32";
const root = join(home, "..");
export const settings = (env = process.env) => {
  const profile = env.VOICE_PROFILE || "development";
  if (!["development", "production"].includes(profile)) throw Error('VOICE_PROFILE must be "development" or "production".');
  const live = profile === "production", [speech, llm, embed, service] = (env.VOICE_PORTS || (live ? "9765,9080,9081,9764" : "8765,8080,8081,8764")).split(",").map(Number);
  const crm = env.VOICE_CRM_ENV ? { file: resolve(env.VOICE_CRM_ENV), port: Number(env.VOICE_CRM_PORT || 4310) } : null;
  // .env.local is what the real CRM on this computer reads.
  if (crm && !live && /^\.env(\.local)?$/i.test(basename(crm.file))) throw Error("The development profile must not run the CRM with " + basename(crm.file) + ". Use VOICE_PROFILE=production, or another settings file.");
  return {
    profile, crm, task: "Priority Voice AI" + (live ? " (production)" : ""),
    models: resolve(env.VOICE_MODELS || join(home, "models")), llama: resolve(env.VOICE_LLAMA || join(home, "runtime/llama/llama-server" + (win ? ".exe" : ""))),
    python: resolve(env.VOICE_PYTHON || join(home, win ? ".venv/Scripts/python.exe" : ".venv/bin/python")), logs: resolve(env.VOICE_LOGS || join(home, "runtime/logs" + (live ? "-production" : ""))),
    token: env.CRM_VOICE_ENGINE_TOKEN || "", key: env.VOICE_MODEL_KEY || env.DEMO_MODEL_KEY || "", gpu: env.VOICE_GPU_LAYERS || "99", ports: { speech, llm, embed, service },
  };
};
export const manifest = JSON.parse(readFileSync(join(home, "models.json"), "utf8"));
const NEEDS = { llm: ["llm"], embed: ["embed"], speech: ["stt-kn", "tts-kn"], crm: [] };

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
 * `prove` makes a small real request now and then. A model that lost the graphics card, as after a driver reset, still
 * calls itself healthy while every answer fails; only a new start brings it back.
 */
export function keeper({ name, start, healthy, warm = async () => {}, prove = async () => {}, proof = 60000, log = () => {}, every = 5000, startup = 120000, misses = 3, limit = 6, rest = 600000, delays = [1000, 2000, 5000, 15000, 30000, 60000] }) {
  const s = { name, state: "starting", restarts: 0, since: Date.now(), note: "", startSeconds: null };
  let child = null, timer = null, stopped = false, fails = 0, deaths = [];
  const set = (state, note = "") => { if (s.state !== state) log(name + ": " + state + (note ? " (" + note + ")" : "")); Object.assign(s, { state, note, since: s.state === state ? s.since : Date.now() }); };
  const run = () => {
    if (stopped) return;
    fails = 0;
    const began = Date.now(), mine = (child = start());
    s.startSeconds = null;
    let gone = false, warmed = false, proven = 0;
    const died = (why) => {
      if (gone) return;
      gone = true;
      clearTimeout(timer);
      if (child === mine) child = null;
      if (stopped) return;
      if (mine.planned) return set("starting", "restart requested"), run();
      deaths = [...deaths.filter((t) => Date.now() - t < 600000), Date.now()];
      // Failing again and again needs a person, not another attempt every second. It is still tried now and then:
      // the cause may be gone, for example when another program has given back its memory.
      if (deaths.length >= limit) {
        set("failed", why + ", " + deaths.length + " times in ten minutes. It is tried again every " + Math.round(rest / 60000) + " minutes. See its log.");
        timer = setTimeout(() => { deaths = []; s.restarts++; run(); }, rest);
        return;
      }
      s.restarts++;
      set("restarting", why);
      timer = setTimeout(run, delays[Math.min(deaths.length - 1, delays.length - 1)]);
    };
    mine.once("error", (e) => died("could not start: " + e.code));
    mine.once("exit", (code) => died("stopped with code " + code));
    const look = async () => {
      if (stopped || gone) return;
      const ok = await healthy().then(async (x) => { if (x && !warmed) { await warm(); warmed = true; proven = Date.now(); } else if (x && Date.now() - proven >= proof) { await prove(); proven = Date.now(); } return x; }).catch(() => false);
      if (stopped || gone) return;
      if (ok) {
        fails = 0;
        s.startSeconds ??= Math.round((Date.now() - began) / 100) / 10;
        set("ready", s.state === "ready" ? s.note : "answered its first real request after " + s.startSeconds + " s");
      }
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

const run = (file, args) => new Promise((ok) => execFile(file, args, { windowsHide: true, timeout: 15000, maxBuffer: 8e6 }, (e, out) => ok(e ? "" : String(out))));
/** Is this port free on this computer? */
export const portFree = (port) => new Promise((ok) => { const s = createSocket(); s.once("error", () => ok(false)); s.listen(port, "127.0.0.1", () => s.close(() => ok(true))); });
/** Memory and processor use of each program with its children, the graphics card, and this computer. */
export async function resources(pids) {
  const [table, gpu] = await Promise.all([
    win ? run("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", "Get-CimInstance Win32_Process | ForEach-Object { \"$($_.ProcessId),$($_.ParentProcessId),$($_.WorkingSetSize),$($_.KernelModeTime + $_.UserModeTime)\" }"]) : run("ps", ["-eo", "pid=,ppid=,rss=,times="]),
    run("nvidia-smi", ["--query-gpu=memory.used,memory.total,utilization.gpu,temperature.gpu", "--format=csv,noheader,nounits"]),
  ]);
  const rows = table.split(/\r?\n/).map((l) => l.trim().split(win ? "," : /\s+/).map(Number)).filter((r) => r.length === 4 && r[0]);
  const family = (pid) => { const all = [pid]; for (let i = 0; i < all.length; i++) for (const r of rows) if (r[1] === all[i] && !all.includes(r[0])) all.push(r[0]); return rows.filter((r) => all.includes(r[0])); };
  const [used, total, busy, heat] = gpu.trim().split("\n")[0].split(",").map(Number);
  return {
    at: Date.now(), memory: { free: freemem(), total: totalmem() }, gpu: total ? { used, total, busy, heat } : null,
    parts: Object.fromEntries(Object.entries(pids).filter(([, p]) => p).map(([k, p]) => { const f = family(p); return [k, { memory: f.reduce((n, r) => n + r[2] * (win ? 1 : 1024), 0), seconds: Math.round(f.reduce((n, r) => n + (win ? r[3] / 1e7 : r[3]), 0)) }]; })),
  };
}

/** What the owner last asked for: "on", "off" (models) or "stopped" (everything). It outlives a crash and a restart of the computer. */
export const wish = (logs, value) => {
  const file = join(logs, "wanted.json");
  if (value) { mkdirSync(logs, { recursive: true }); writeFileSync(file, JSON.stringify({ wanted: value, at: Date.now() })); return value; }
  try { return JSON.parse(readFileSync(file, "utf8")).wanted || "on"; } catch { return "on"; }
};
/** Leaves a fingerprint of this profile's secret, and refuses one that the other profile uses. */
export function ownSecret(c, folder = resolve(c.logs, "..")) {
  const mark = (p) => join(folder, "secret-" + p + ".sha256"), mine = createHash("sha256").update("priority-voice:" + c.token).digest("hex"), other = c.profile === "production" ? "development" : "production";
  if (existsSync(mark(other)) && readFileSync(mark(other), "utf8").trim() === mine) throw Error("This secret is already used for " + other + ". Create a separate CRM_VOICE_ENGINE_TOKEN for " + c.profile + ".");
  mkdirSync(folder, { recursive: true });
  writeFileSync(mark(c.profile), mine);
}
async function start(c, auto) {
  // Windows asks again every few minutes. After a "stop" the answer stays no until a person starts it.
  if (auto && wish(c.logs) === "stopped") return console.log("Stopped by the owner. Use start.");
  const wrong = [];
  if (c.token.length < 32) wrong.push("Set CRM_VOICE_ENGINE_TOKEN to the same secret of at least 32 characters as the CRM.");
  if (c.key.length < 12) wrong.push("Set VOICE_MODEL_KEY to a secret of at least 12 characters. The CRM's model connection uses the same key.");
  if (!existsSync(c.llama)) wrong.push("The llama-server program was not found at " + c.llama + ". Set VOICE_LLAMA.");
  if (!existsSync(c.python)) wrong.push("Python for the voice engine was not found at " + c.python + ". Set VOICE_PYTHON.");
  if (!existsSync(c.models)) wrong.push("The model folder does not exist: " + c.models + ". Set VOICE_MODELS or download the models with voice-engine/fetch_models.py.");
  if (c.crm && !existsSync(c.crm.file)) wrong.push("The CRM settings file was not found: " + c.crm.file + ". Check VOICE_CRM_ENV.");
  if (c.crm && !existsSync(join(root, "dist/server.mjs"))) wrong.push("The CRM is not built yet. Run npm run build.");
  if (wrong.length) throw Error(wrong.join("\n"));
  ownSecret(c);
  console.log("Checking model files in " + c.models);
  mkdirSync(c.logs, { recursive: true });
  const bearer = { Authorization: "Bearer " + c.key }, get = async (port, path, headers) => { const r = await fetch("http://127.0.0.1:" + port + path, { headers, signal: AbortSignal.timeout(4000) }); return r.ok && (await r.json()); };
  const ask = async (port, path, body) => { const r = await fetch("http://127.0.0.1:" + port + path, { method: "POST", headers: { ...bearer, "Content-Type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(90000) }); if (!r.ok) throw Error("HTTP " + r.status); await r.arrayBuffer(); };
  // A long, a middling and a short request, as in a conversation.
  const talk = (n) => ask(c.ports.llm, "/v1/chat/completions", { model: "local", max_tokens: 8, messages: [{ role: "user", content: "ನಮಸ್ಕಾರ. The team works Monday to Saturday. ".repeat(n) }] });
  // Never during a conversation: it would wait behind this request.
  const quiet = (f) => async () => { if (!(await get(c.ports.speech, "/health", { Authorization: "Bearer " + c.token }).catch(() => null))?.active) await f(); };
  const launch = (name, file, args, env = {}, cwd = home) => () => {
    const out = createWriteStream(join(c.logs, name + ".log"), { flags: "a" }), base = Object.fromEntries(["PATH", "Path", "SystemRoot", "TEMP", "TMP", "HOME", "USERPROFILE", "LOCALAPPDATA", "APPDATA", "ProgramData", "windir", "LD_LIBRARY_PATH"].filter((k) => process.env[k]).map((k) => [k, process.env[k]]));
    // Each program gets only its own secret.
    const child = spawn(file, args, { cwd, env: { ...base, ...env }, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
    child.stdout.pipe(out, { end: false }); child.stderr.pipe(out, { end: false });
    child.once("exit", () => out.end());
    return child;
  };
  const file = (name) => join(c.models, name, Object.keys(manifest[name].files).find((f) => f.endsWith(".gguf")));
  // What happened, in order. Only states of programs: no conversation, name or secret is ever written here.
  const events = [], diary = join(c.logs, "service.log");
  const log = (x) => { events.push({ at: Date.now(), text: x }); if (events.length > 200) events.shift(); const l = new Date().toISOString().slice(0, 19) + " " + x; console.log(l); try { appendFileSync(diary, l + "\n"); } catch { /* The disk may be full; the service goes on. */ } };
  const parts = {
    // Three slots: the conversation, choosing facts and taking notes each keep what they have already read.
    llm: { start: launch("llm", c.llama, ["-m", file("llm"), "--host", "127.0.0.1", "--port", String(c.ports.llm), "--reasoning", "off", "-ngl", c.gpu, "-c", "24576", "-np", "3"], { LLAMA_API_KEY: c.key }), healthy: () => get(c.ports.llm, "/health", bearer), warm: async () => { for (const n of [80, 20, 1]) await talk(n); }, prove: quiet(() => ask(c.ports.llm, "/v1/chat/completions", { model: "local", max_tokens: 1, messages: [{ role: "user", content: "." }] })) },
    embed: { start: launch("embed", c.llama, ["-m", file("embed"), "--embeddings", "--pooling", "cls", "--host", "127.0.0.1", "--port", String(c.ports.embed), "-ngl", c.gpu, "-c", "8192", "-b", "8192", "-ub", "8192", "-np", "1"], { LLAMA_API_KEY: c.key }), healthy: () => get(c.ports.embed, "/health", bearer), warm: () => ask(c.ports.embed, "/v1/embeddings", { model: "bge-m3", input: ["ನಮಸ್ಕಾರ", "The office is open. ".repeat(40)] }), prove: quiet(() => ask(c.ports.embed, "/v1/embeddings", { model: "bge-m3", input: ["."] })) },
    speech: { start: launch("speech", c.python, ["-m", "uvicorn", "main:app", "--host", "127.0.0.1", "--port", String(c.ports.speech)], { ENGINE_TOKEN: c.token, ENGINE_MODELS: c.models, PYTHONUTF8: "1", NO_COLOR: "1", HF_HUB_OFFLINE: "1" }), healthy: async () => (await get(c.ports.speech, "/health", { Authorization: "Bearer " + c.token })).ok },
  };
  // The CRM reads its own settings file. This manager never does, so it never holds the CRM's secrets.
  if (c.crm) parts.crm = { start: launch("crm", process.execPath, ["--env-file=" + c.crm.file, "dist/server.mjs"], { PORT: String(c.crm.port), NODE_ENV: "production" }, root), healthy: async () => (await fetch("http://127.0.0.1:" + c.crm.port + "/", { signal: AbortSignal.timeout(4000) })).status < 500 };
  const models = Object.keys(parts).filter((k) => k !== "crm");
  const running = {}, off = {}, note = join(c.logs, "running.json");
  let report = {}, wanted = true, measured = null, measuring = null, turn = Promise.resolve();
  /** Ends a program left behind when this manager was ended by force. It must answer to our secret and be the program we started. */
  const leftover = async (name) => {
    let old = {};
    try { old = JSON.parse(readFileSync(note, "utf8")); } catch { /* Nothing was left. */ }
    const pid = old[name];
    if (!Number.isInteger(pid) || !(await parts[name].healthy().catch(() => false))) return;
    const image = basename(name === "speech" ? c.python : name === "crm" ? process.execPath : c.llama).toLowerCase();
    const list = win ? await run("tasklist", ["/FI", "PID eq " + pid, "/FO", "CSV", "/NH"]) : await run("ps", ["-p", String(pid), "-o", "comm="]);
    if (!list.toLowerCase().includes(image.slice(0, 15))) return;
    log(name + ": ending a copy left from before (process " + pid + ")");
    if (win) await run("taskkill", ["/PID", String(pid), "/T", "/F"]);
    else try { process.kill(pid, "SIGKILL"); } catch { /* Already gone. */ }
    for (let i = 0; i < 25 && !(await portFree(name === "crm" ? c.crm.port : c.ports[name])); i++) await new Promise((r) => setTimeout(r, 200));
  };
  const remember = () => { try { writeFileSync(note, JSON.stringify(Object.fromEntries(Object.entries(running).map(([k, v]) => [k, v.status().pid])))); } catch { /* Only used after a crash. */ } };
  const open = async (names = Object.keys(parts)) => {
    if (names.includes("llm")) wanted = true;
    report = await verify(c.models);
    for (const x of explain(report)) log("model files: " + x);
    for (const [name, p] of Object.entries(parts)) {
      if (running[name] || !names.includes(name)) continue;
      delete off[name];
      const missing = NEEDS[name].filter((m) => !report[m].ok), fail = (text) => { off[name] = { name, state: "failed", note: text, restarts: 0, pid: null, startSeconds: null, since: Date.now() }; log(name + ": failed (" + text + ")"); };
      // A part whose files are missing or damaged is left off; the others still run.
      if (missing.length) { fail("Its model files are missing or damaged: " + missing.join(", ")); continue; }
      await leftover(name);
      const port = name === "crm" ? c.crm.port : c.ports[name];
      if (!(await portFree(port))) { fail("Port " + port + " is used by another program. Close it, then restart this part."); continue; }
      running[name] = keeper({ name, ...p, start: () => { const child = p.start(); setTimeout(remember, 200).unref(); return child; }, log });
    }
  };
  const close = async (why, names = models) => {
    wanted = false;
    if (why) log("models stopped: " + why);
    await Promise.all(Object.entries(running).filter(([name]) => names.includes(name)).map(async ([name, k]) => { await k.stop(); delete running[name]; off[name] = { name, state: "stopped", note: "", restarts: 0, pid: null, startSeconds: null, since: Date.now() }; }));
    remember();
  };
  // Start and stop never overlap, whoever asks.
  const next = (f) => (turn = turn.then(f, f));
  const measure = () => (measuring ||= resources(Object.fromEntries(Object.entries(running).map(([k, v]) => [k, v.status().pid]))).then((r) => { measured = r; }).catch(() => {}).finally(() => { measuring = null; }));
  const status = () => {
    // Measuring takes a second, so the last figures are given and new ones are fetched for the next look.
    if (wanted && (!measured || Date.now() - measured.at > 10000)) measure();
    return { on: wanted, profile: c.profile, models: Object.fromEntries(Object.entries(report).map(([k, r]) => [k, { ok: r.ok, revision: r.revision, problems: r.problems.slice(0, 3) }])), parts: Object.keys(parts).map((k) => running[k]?.status() || off[k] || { name: k, state: "starting", note: "checking its files", restarts: 0, pid: null, startSeconds: null, since: Date.now() }), resources: measured, events: events.slice(-40) };
  };
  const stop = async () => { server.close(); await next(() => close("the manager was stopped", Object.keys(parts))); process.exit(0); };
  const server = createServer((req, res) => {
    const say = (code, body) => { res.writeHead(code, { "Content-Type": "application/json" }); res.end(JSON.stringify(body)); };
    // A web page can reach this address too, but never knows the secret.
    if (req.headers.authorization !== "Bearer " + c.token || req.headers.origin) return say(401, { error: "Not allowed." });
    const { pathname, searchParams } = new URL(req.url, "http://localhost"), name = searchParams.get("name");
    if (req.method === "GET" && pathname === "/status") return say(200, status());
    if (req.method === "POST" && pathname === "/stop") return wish(c.logs, "stopped"), say(200, { ok: true }), void stop();
    if (req.method === "POST" && pathname === "/off") return wish(c.logs, "off"), say(200, { ok: true }), void next(() => close("asked by the owner"));
    if (req.method === "POST" && pathname === "/on") return wish(c.logs, "on"), say(200, { ok: true }), log("start asked by the owner"), void next(() => open());
    if (req.method === "POST" && pathname === "/restart") {
      if (!Object.hasOwn(parts, name)) return say(404, { error: "Unknown part." });
      if (!wanted && name !== "crm") return say(409, { error: "The local AI is stopped. Start it first." });
      log(name + ": restart asked by the owner");
      if (running[name]) running[name].restart();
      else next(() => open([name])); // It could not start before; its files and port are looked at again.
      return say(200, { ok: true });
    }
    say(404, { error: "Not found." });
  });
  // The address of this manager is taken first: a second copy ends here, before it can start anything.
  await new Promise((ok) => {
    server.once("error", (e) => { console.error(e.code === "EADDRINUSE" ? "The service is already running on port " + c.ports.service + "." : e.message); process.exit(1); });
    server.listen(c.ports.service, "127.0.0.1", ok);
  });
  process.on("SIGINT", stop); process.on("SIGTERM", stop);
  // A laptop's graphics card sleeps after some seconds of quiet, and waking it costs the caller three seconds.
  // It is kept awake while someone is talking, and only then.
  let nudging = false;
  setInterval(async () => {
    if (nudging || !wanted || running.speech?.status().state !== "ready" || running.embed?.status().state !== "ready") return;
    nudging = true;
    try { if ((await get(c.ports.speech, "/health", { Authorization: "Bearer " + c.token })).active) await ask(c.ports.embed, "/v1/embeddings", { model: "bge-m3", input: ["."] }); } catch { /* The next look tries again. */ } finally { nudging = false; }
  }, 2500).unref();
  // A part that could not start because its port or files were not ready is looked at again by itself.
  setInterval(() => { const left = Object.keys(parts).filter((k) => !running[k] && off[k]?.state === "failed" && (wanted || k === "crm")); if (left.length) next(() => open(left)); }, 300000).unref();
  if (!auto) wish(c.logs, "on");
  log("service started" + (auto ? " by Windows" : "") + ", " + c.profile);
  if (wish(c.logs) === "off") {
    wanted = false;
    for (const k of models) off[k] = { name: k, state: "stopped", note: "", restarts: 0, pid: null, startSeconds: null, since: Date.now() };
    log("the models stay off: the owner stopped them");
    await next(() => open(Object.keys(parts).filter((k) => k === "crm")));
  } else await next(() => open());
}
/** The Windows startup task. It starts the service at sign-in, and again within five minutes if the manager itself ended. */
export const taskScript = (what) => ({
  show: "$t = Get-ScheduledTask -TaskName $env:VS_TASK -ErrorAction SilentlyContinue; if (-not $t) { 'none' } else { [string]$t.State + '|' + $t.Actions[0].Arguments + '|' + [bool]($t.Triggers | Where-Object { $_.Repetition.Interval }) }",
  remove: "Unregister-ScheduledTask -TaskName $env:VS_TASK -Confirm:$false -ErrorAction Stop",
  install: [
    "$ErrorActionPreference = 'Stop'", "$me = $env:USERDOMAIN + '\\' + $env:USERNAME",
    "$action = New-ScheduledTaskAction -Execute ($env:SystemRoot + '\\System32\\conhost.exe') -Argument $env:VS_ARGS -WorkingDirectory $env:VS_FOLDER",
    "$settings = New-ScheduledTaskSettingsSet -ExecutionTimeLimit 0 -MultipleInstances IgnoreNew -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable",
    "$triggers = @((New-ScheduledTaskTrigger -AtLogOn -User $me), (New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(1) -RepetitionInterval (New-TimeSpan -Minutes 5)))",
    "Register-ScheduledTask -TaskName $env:VS_TASK -Action $action -Settings $settings -Trigger $triggers -Principal (New-ScheduledTaskPrincipal -UserId $me -LogonType Interactive -RunLevel Limited) -Force | Out-Null",
  ].join("; "),
})[what];
const windows = (c, script, env = {}) => new Promise((ok, no) => execFile("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", script], { windowsHide: true, timeout: 60000, env: { ...process.env, VS_TASK: c.task, ...env } }, (e, out, err) => (e ? no(Error("Windows refused: " + String(err).split("\n")[0].trim())) : ok(String(out).trim()))));
async function startup(c, what, file) {
  if (!win) throw Error("This is for Windows. On another system use its own service manager with: start --auto");
  const shell = (script, env) => windows(c, script, env);
  if (what === "install") {
    if (!file || !existsSync(resolve(file))) throw Error("Name the settings file: startup install <file>");
    if (/"/.test(file)) throw Error("The settings file has an unusable name.");
    // Values travel as environment variables, so nothing in a path can become a command.
    await shell(taskScript("install"), { VS_FOLDER: resolve(root), VS_ARGS: '--headless "' + process.execPath + '" --env-file="' + resolve(file) + '" tools/voice-service.mjs start --auto' });
  } else if (what === "uninstall") await shell(taskScript("remove"));
  else if (what) throw Error("Use startup, startup install <file> or startup uninstall.");
  const now = await shell(taskScript("show"));
  if (now === "none") return console.log("Off. It does not start with Windows.");
  const [state, args, again] = now.split("|");
  console.log("On: " + c.task + " (" + state + "). Starts at Windows sign-in" + (again === "True" && args.includes("--auto") ? ", and again within five minutes if it ends by itself." : ". It does not come back by itself; use startup install <file> once to add that."));
}
async function main([command, name, file]) {
  const c = settings(), call = async (method, path) => { try { const r = await fetch("http://127.0.0.1:" + c.ports.service + path, { method, headers: { Authorization: "Bearer " + c.token }, signal: AbortSignal.timeout(5000) }); return await r.json(); } catch { throw Error("The service is not running."); } };
  if (command === "check") {
    const report = await verify(c.models, { full: name === "--full" });
    for (const [k, r] of Object.entries(report)) console.log((r.ok ? "ok      " : "PROBLEM ") + k.padEnd(14) + " version " + r.revision.slice(0, 12) + (r.ok ? "" : "\n        " + r.problems.slice(0, 5).join("\n        ")));
    if (explain(report).length) process.exitCode = 1;
  } else if (command === "start") await start(c, name === "--auto");
  else if (command === "startup") await startup(c, name, file);
  else if (command === "status") {
    const s = await call("GET", "/status");
    for (const p of s.parts || []) console.log(p.name.padEnd(8) + p.state + (p.pid ? ", process " + p.pid : "") + (p.restarts ? ", restarted " + p.restarts + " times" : "") + (p.note ? ". " + p.note : ""));
    if (s.error) throw Error(s.error);
    if (s.resources?.gpu) console.log("Graphics memory " + s.resources.gpu.used + " of " + s.resources.gpu.total + " MB. Free memory " + Math.round(s.resources.memory.free / 1048576) + " MB.");
  } else if (command === "log") {
    const path = join(c.logs, (["llm", "embed", "speech", "crm"].includes(name) ? name : "service") + ".log");
    console.log(existsSync(path) ? readFileSync(path, "utf8").split("\n").slice(-40).join("\n") : "Nothing has been written yet.");
  } else if (["restart", "stop", "on", "off"].includes(command)) {
    // Remembered even when the manager is not running, or Windows would start it again.
    if (command === "stop") wish(c.logs, "stopped");
    if (command === "on") {
      wish(c.logs, "on");
      // After a "stop" nothing is there to answer. The startup task then starts it without a window.
      if (await portFree(c.ports.service)) return win ? (await windows(c, "$ErrorActionPreference = 'Stop'; Start-ScheduledTask -TaskName $env:VS_TASK"), console.log("Starting through Windows.")) : console.log("The service is not running. Use start.");
    }
    const r = await call("POST", "/" + command + (command === "restart" ? "?name=" + encodeURIComponent(name || "") : ""));
    console.log(r.error || "Done.");
  } else console.log("Use check, start, status, log, restart <llm|embed|speech|crm>, off, on, stop or startup.");
}
if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) main(process.argv.slice(2)).catch((e) => { console.error(e.message); process.exitCode = 1; });
