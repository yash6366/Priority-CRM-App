// Checks the telephone line itself, without any AI: real SIP calls through the lab exchanges, with measured sound.
//   node tools/sip-lab.mjs up && node tools/sip-lab-line.mjs
// It uses the same adapter as the CRM. The far end is a program, so this proves the line, not a conversation.
import http from "node:http";
import https from "node:https";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { dir, NUMBERS, origin, ports, ringIn } from "./sip-lab.mjs";

process.env.CRM_VOICE_PRIVATE_HOSTS = "127.0.0.1:" + ports.ari;
const { adapters } = await import("../server/aivoice/telephony.mjs");
const { accept } = await import("../server/aivoice/websocket.mjs");
const { formats, outlet } = await import("../server/aivoice/media.mjs");

const line = adapters.asterisk, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), began = Date.now();
const connection = { config: { url: "http://127.0.0.1:" + ports.ari, user: "crm", trunk: "line", endpoint: "PJSIP/{number}@{trunk}", context: "priority-ai" }, secret: { password: readFileSync(join(dir, "ari-password"), "utf8") } };
const events = [], calls = new Map(), customers = new Map();
const until = async (f, ms, what) => { for (const end = Date.now() + ms; Date.now() < end; await sleep(10)) { const v = f(); if (v) return v; } throw Error("Waited in vain for " + what); };

/** One side of the sound: keeps what arrives with its time. */
function side(ws) {
  const x = { ws, out: outlet(ws, formats.raw.gap), got: [], format: "", closed: 0 };
  ws.onmessage = (m) => { if (typeof m === "string") x.format ||= m; else x.got.push([Date.now(), m]); };
  ws.onclose = () => { x.closed = Date.now(); };
  return x;
}
const crm = https.createServer({ key: readFileSync(join(dir, "key.pem")), cert: readFileSync(join(dir, "ca.pem")) }, async (q, r) => {
  let body = "";
  for await (const v of q) body += v;
  const url = new URL(q.url, origin), b = Object.fromEntries(new URLSearchParams(body)), call = url.searchParams.get("call") || b.call;
  if (url.pathname.endsWith("/transfer")) { events.push({ at: Date.now(), call, status: "asked for transfer" }); return r.end(calls.get(call)?.person ? line.answer({ dial: calls.get(call).person, from: "+918000000001", config: connection.config }) : ""); }
  if (url.pathname.endsWith("/answer")) { events.push({ at: Date.now(), call: "in", status: "incoming", from: b.from, to: b.to }); return r.end(line.answer({ mediaUrl: "wss://crm.lab/api/media/voice/in/token-in" })); }
  events.push({ at: Date.now(), call, ...line.parse(b) });
  r.end();
});
crm.on("upgrade", (q, socket, head) => {
  const u = new URL(q.url, origin), id = u.searchParams.get("call");
  if (u.searchParams.get("token") !== "token-" + id) return socket.destroy();
  const ws = accept(q, socket, head);
  if (ws) calls.set(id, Object.assign(calls.get(id) || {}, { agent: side(ws) }));
});
const phone = http.createServer((q, r) => r.end());
phone.on("upgrade", (q, socket, head) => { const u = new URL(q.url, "http://x"), ws = accept(q, socket, head); if (ws) customers.set(u.searchParams.get("number"), Object.assign(side(ws), { from: (u.searchParams.get("from") || "").replace(/\D/g, "") })); });
await Promise.all([[crm, ports.crm], [phone, ports.customer]].map(([s, p]) => new Promise((ok, bad) => s.once("error", bad).listen(p, "127.0.0.1", ok))));

const place = async (id, number, x = {}) => {
  calls.set(id, { ...calls.get(id), ...x });
  const at = Date.now();
  const placed = await line.place({ ...connection, to: "+" + number, from: "+918000000001", callId: id, hookUrl: origin + "/api/hooks/voice/lab?call=" + id, mediaUrl: "wss://crm.lab/api/media/voice/" + id + "/token-" + id, seconds: 60, ring: x.ring || 20 });
  if (placed !== "pv-" + id) throw Error("The exchange did not accept the call.");
  return at;
};
const event = (id, status, ms = 15000) => until(() => events.find((e) => e.call === id && e.status === status), ms, id + " " + status);

/** Speech-like noise (300 to 3000 Hz) that never repeats, so its place in a recording can be found exactly. */
function probe(seconds, seed) {
  const n = seconds * 8000, out = Buffer.alloc(n * 2);
  let a = seed, low = 0, high = 0;
  for (let i = 0; i < n; i++) {
    a = (Math.imul(a, 1103515245) + 12345) & 0x7fffffff;
    const w = a / 0x3fffffff - 1;
    low += 0.7 * (w - low);
    high += 0.2 * (low - high);
    out.writeInt16LE(Math.round((low - high) * 9000), i * 2);
  }
  return out;
}
const play = (x, pcm) => { for (let i = 0; i < pcm.length; i += 1600) x.out.send(pcm.subarray(i, i + 1600)); return Date.now(); };
/** Finds the probe in what arrived: how late, and how alike (1 is identical). */
function find(x, pcm, sentAt) {
  const all = Buffer.concat(x.got.map(([, b]) => b)), y = new Int16Array(all.buffer.slice(all.byteOffset, all.byteOffset + (all.length & ~1))), p = new Int16Array(pcm.buffer.slice(pcm.byteOffset, pcm.byteOffset + pcm.length));
  const n = 4000, from = 1000;
  const alike = (at, len) => { let s = 0, e = 0, f = 0; for (let i = 0; i < len; i++) { const u = p[from + i], v = y[at + i] || 0; s += u * v; e += u * u; f += v * v; } return e && f ? s / Math.sqrt(e * f) : 0; };
  let best = 0, where = -1;
  for (let at = 0; at + n < y.length; at++) { const c = alike(at, 400); if (c > best) { best = c; where = at; } }
  if (where < 0) return { alike: 0 };
  let bytes = 0, when = 0;
  const start = (where - from) * 2;
  for (const [t, b] of x.got) { bytes += b.length; if (bytes > start) { when = t; break; } }
  return { alike: +alike(where, p.length - from - 400).toFixed(3), lateMs: when - sentAt };
}
const results = [], check = (name, ok, detail) => { results.push({ name, ok: !!ok, detail }); console.log((ok ? "ok   " : "FAIL ") + name + "  " + detail); };
const attempt = async (name, f) => { try { await f(); } catch (e) { check(name, false, e.message); } };

await Promise.all([
  attempt("Conversation", async () => {
    const number = "919800000001", at = await place("talk", number);
    const ringing = await event("talk", "ringing"), answered = await event("talk", "in_progress");
    check("Ringing and answered are reported", true, `ringing after ${ringing.at - at} ms, answered after ${answered.at - at} ms`);
    const agent = await until(() => calls.get("talk")?.agent, 5000, "the agent's sound"), customer = await until(() => customers.get(number), 5000, "the customer's sound");
    check("The customer sees the agency's number", customer.from === "918000000001", customer.from);
    await sleep(700);
    const one = probe(2, 11), two = probe(2, 77), a = play(agent, one), b = play(customer, two);
    await sleep(3200);
    const there = find(customer, one, a), back = find(agent, two, b);
    check("Sound from agent to customer", there.alike > 0.95, JSON.stringify(there));
    check("Sound from customer to agent, at the same time", back.alike > 0.95, JSON.stringify(back));
    // Interruption: six seconds are waiting to be played, then the customer starts speaking.
    play(agent, probe(6, 5));
    await sleep(1000);
    const stop = Date.now();
    agent.out.clear();
    agent.ws.send(formats.raw.clear());
    await sleep(1500);
    const loud = customer.got.filter(([, m]) => { for (let i = 0; i + 1 < m.length; i += 2) if (Math.abs(m.readInt16LE(i)) > 300) return true; return false; }).at(-1)[0];
    check("The agent falls silent when interrupted", loud - stop < 400, `${loud - stop} ms after the order, with 5 s still waiting`);
    agent.ws.close();
    const asked = await event("talk", "asked for transfer", 5000), done = await event("talk", "completed", 5000);
    check("Hanging up reaches the customer and reports the length", done.at >= asked.at && done.seconds >= 6 && done.seconds <= 12, done.seconds + " s");
    await until(() => customer.closed, 3000, "the customer's line to close");
  }),
  attempt("Busy", async () => { const at = await place("busy", "9198000000" + NUMBERS.busy), e = await event("busy", "busy"); check("Busy is reported", !e.invalid, e.at - at + " ms"); }),
  attempt("Unknown number", async () => { const at = await place("unknown", "9198000000" + NUMBERS.unknown), e = await event("unknown", "failed"); check("A number that does not exist is reported as such", e.invalid, `${e.at - at} ms, ${e.error}`); }),
  attempt("No answer", async () => { const at = await place("silent", "9198000000" + NUMBERS.silent, { ring: 6 }), e = await event("silent", "no_answer", 20000); check("No answer is reported when the ringing time is over", e.at - at < 9000, e.at - at + " ms, ringing time 6000 ms"); }),
  attempt("Transfer", async () => {
    await place("pass", "919800000002", { person: "+919800000003" });
    const agent = await until(() => calls.get("pass")?.agent, 15000, "the agent's sound"), customer = await until(() => customers.get("919800000002"), 5000, "the customer's sound");
    await sleep(500);
    agent.ws.close();
    const person = await until(() => customers.get("919800000003"), 10000, "the colleague's telephone");
    await sleep(700);
    const voice = probe(2, 31), at = play(person, voice);
    await sleep(2800);
    const heard = find(customer, voice, at);
    check("After a transfer the customer hears the colleague", heard.alike > 0.95, JSON.stringify(heard));
    customer.ws.close();
    await event("pass", "completed", 5000);
  }),
  attempt("Customer hangs up", async () => {
    await place("leave", "919800000004");
    const agent = await until(() => calls.get("leave")?.agent, 15000, "the agent's sound"), customer = await until(() => customers.get("919800000004"), 5000, "the customer's sound");
    await sleep(500);
    const at = Date.now();
    customer.ws.close();
    await until(() => agent.closed, 5000, "the agent's line to close");
    check("A customer who hangs up ends the agent's side", true, agent.closed - at + " ms");
    await event("leave", "completed", 5000);
  }),
]);
await attempt("Incoming", async () => {
  ringIn(origin + "/api/hooks/voice/lab");
  const agent = await until(() => calls.get("in")?.agent, 10000, "the agent's sound"), customer = await until(() => customers.get("incoming"), 5000, "the caller's sound"), e = events.find((v) => v.status === "incoming");
  check("An incoming call reaches the CRM with both numbers", e.from === "919800000009" && e.to === "918000000001", e.from + " to " + e.to);
  await sleep(500);
  const voice = probe(2, 41), at = play(agent, voice);
  await sleep(2700);
  const heard = find(customer, voice, at);
  check("The incoming caller hears the agent", heard.alike > 0.95, JSON.stringify(heard));
  customer.ws.close();
  await event("in", "completed", 5000);
});
await attempt("Many", async () => {
  const each = await Promise.all(Array.from({ length: 8 }, async (_, i) => {
    const id = "many" + i, number = "91981000001" + i;
    await place(id, number);
    const agent = await until(() => calls.get(id)?.agent, 15000, id), customer = await until(() => customers.get(number), 5000, number);
    const voice = probe(8, 100 + i), at = play(agent, voice);
    await sleep(8800);
    const heard = find(customer, voice, at), kept = !agent.closed && !customer.closed;
    agent.ws.close();
    return { ...heard, kept };
  }));
  check("Eight calls at once, eight seconds of speech each", each.every((x) => x.kept && x.alike > 0.95), "worst likeness " + Math.min(...each.map((x) => x.alike)) + ", latest " + Math.max(...each.map((x) => x.lateMs || 0)) + " ms");
});
let quality = "";
try { quality = readFileSync(join(dir, "sound", "919800000001-rtcp.txt"), "utf8").trim(); } catch { /* Not written. */ }
console.log("Line quality measured by the exchange: " + (quality || "not available"));
writeFileSync(join(dir, "line-check.json"), JSON.stringify({ at: new Date(began).toISOString(), seconds: Math.round((Date.now() - began) / 1000), quality, results, events: events.map((e) => ({ ...e, at: e.at - began })) }, null, 2));
const bad = results.filter((r) => !r.ok).length;
console.log(`${results.length - bad} of ${results.length} passed in ${Math.round((Date.now() - began) / 1000)} s`);
process.exit(bad ? 1 : 0);
