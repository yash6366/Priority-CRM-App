// Stands in for the speech worker: it speaks the same protocol but hears and says only what a test tells it.
// It proves the CRM's side of the connection, not speech quality.
import http from "node:http";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { accept } from "../../server/aivoice/websocket.mjs";
import { until } from "./stream.mjs";

export async function fakeEngine(t, { installed = { "stt:engine_kannada": true, "tts:engine_kannada": true } } = {}) {
  const token = "engine-token-for-tests-0123456789abcdef", talks = [], self = { talks, installed, refuse: false };
  const right = (req) => req.headers.authorization === "Bearer " + token;
  const server = http.createServer((req, res) => {
    res.writeHead(right(req) ? 200 : 401, { "Content-Type": "application/json" });
    res.end(JSON.stringify(right(req) ? { ok: true, active: 0, limit: 2, installed: self.installed, version: "test" } : {}));
  });
  server.on("upgrade", (req, socket, head) => {
    if (!right(req) || self.refuse) return socket.destroy();
    const ws = accept(req, socket, head), waiting = new Map(), talk = { setup: null, heard: 0, closed: false, stopped: false };
    const send = (m) => ws.send(JSON.stringify(m));
    talk.send = send;
    talk.ask = (type, data = {}) => new Promise((ok) => { const request = randomBytes(8).toString("hex"); waiting.set(request, ok); send({ type, request, ...data }); });
    talk.speak = (text) => { ws.send(Buffer.alloc(4800, 1)); send({ type: "transcript", who: "agent", text, final: true, at: Date.now() }); };
    /** The customer says something and the model wants to answer with `reply`. Returns what is really spoken. */
    talk.turn = async (text, reply = "") => {
      send({ type: "transcript", who: "customer", text, final: true, at: Date.now() });
      const v = await talk.ask("turn", { text });
      if (v.say) { talk.speak(v.say); if (v.end) talk.end(v.reason || "finished"); return { ...v, spoken: v.say }; }
      if (!reply) return v;
      const c = await talk.ask("check", { text: reply }), spoken = c.ok ? reply : c.say;
      talk.speak(spoken);
      send({ type: "latency", totalMs: 900, from: "user_stopped", parts: [] });
      return { ...v, spoken, allowed: c.ok };
    };
    talk.end = (reason = "finished", usage = { sttSeconds: 60, llmIn: 1000, llmOut: 100, ttsCharacters: 500 }) => { send({ type: "usage", usage }); send({ type: "ended", reason }); };
    talk.drop = () => socket.destroy();
    ws.onclose = () => { talk.closed = true; };
    ws.onmessage = (m) => {
      if (typeof m !== "string") return void (talk.heard += m.length);
      const x = JSON.parse(m);
      if (x.type === "answer") return waiting.get(x.request)?.(x.result);
      if (x.type === "stop") { talk.stopped = true; return talk.end("stopped"); }
      if (x.v === 1) { talk.setup = x; talks.push(talk); send({ type: "state", state: "listening" }); talk.speak(x.greeting); }
    };
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => { server.closeAllConnections(); server.close(); });
  self.config = { url: "http://127.0.0.1:" + server.address().port, token };
  self.next = (n = 1) => until(() => talks.length >= n && talks[n - 1], "engine conversation " + n);
  return self;
}
