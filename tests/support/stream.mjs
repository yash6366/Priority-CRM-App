// A caller for live audio tests.
import http from "node:http";
import { randomBytes } from "node:crypto";
import { toMulaw } from "../../server/aivoice/media.mjs";

export const tone = (ms, level = 8000) => { const n = ms * 8, b = Buffer.alloc(n * 2); for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(level * Math.sin(i / 2)), i * 2); return b; };
/** Small masked WebSocket client, because the test must set its own Host header. */
export const connect = (port, path, headers = {}) => new Promise((done, bad) => {
  const q = http.request({ hostname: "127.0.0.1", port, path, headers: { host: "crm.test", connection: "Upgrade", upgrade: "websocket", "sec-websocket-version": "13", "sec-websocket-key": randomBytes(16).toString("base64"), ...headers } });
  q.on("response", (r) => { r.resume(); done({ code: r.statusCode }); });
  q.on("error", bad);
  q.on("upgrade", (res, socket) => {
    const messages = [], sound = [];
    let buf = Buffer.alloc(0), closed = false;
    socket.on("error", () => {});
    socket.on("close", () => { closed = true; });
    socket.on("data", (d) => {
      buf = Buffer.concat([buf, d]);
      for (;;) {
        if (buf.length < 2) return;
        let n = buf[1] & 127, at = 2;
        if (n === 126) { if (buf.length < 4) return; n = buf.readUInt16BE(2); at = 4; }
        if (buf.length < at + n) return;
        if ((buf[0] & 15) === 1) messages.push(JSON.parse(buf.subarray(at, at + n).toString()));
        else if ((buf[0] & 15) === 2) sound.push(Buffer.from(buf.subarray(at, at + n)));
        buf = buf.subarray(at + n);
      }
    });
    const send = (o) => { const p = Buffer.from(JSON.stringify(o)), m = randomBytes(4), h = p.length < 126 ? Buffer.from([0x81, 0x80 | p.length]) : Buffer.from([0x81, 0xfe, p.length >> 8, p.length & 255]); const x = Buffer.from(p); for (let i = 0; i < x.length; i++) x[i] ^= m[i & 3]; if (!socket.destroyed) socket.write(Buffer.concat([h, m, x])); };
    const audio = (pcm) => { for (let i = 0; i < pcm.length; i += 320) send({ event: "media", media: { payload: toMulaw(pcm.subarray(i, i + 320)).toString("base64") } }); };
    done({ code: res.statusCode, send, messages, sound, talk: () => { audio(tone(500)); audio(Buffer.alloc(8 * 900 * 2)); }, audio, isClosed: () => closed, end: () => socket.destroy() });
  });
  q.end();
});
export const until = async (f, what, ms = 8000) => { const end = Date.now() + ms; for (;;) { const v = await f(); if (v) return v; if (Date.now() > end) throw Error("Timed out: " + what); await new Promise((r) => setTimeout(r, 25)); } };
