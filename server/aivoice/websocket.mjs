// Minimal server-side WebSocket (RFC 6455) for provider audio streams. No compression.
import { createHash } from "node:crypto";
const MAX_FRAME = 1000000;
export function accept(req, socket, head = Buffer.alloc(0)) {
  const key = req.headers["sec-websocket-key"];
  if (req.method !== "GET" || !/websocket/i.test(req.headers.upgrade || "") || req.headers["sec-websocket-version"] !== "13" || !/^[A-Za-z0-9+/]{22}==$/.test(key || "")) {
    socket.end("HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n");
    return null;
  }
  socket.write("HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: " + createHash("sha1").update(key + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11").digest("base64") + (String(req.headers["sec-websocket-protocol"] || "").split(",").some((p) => p.trim() === "media") ? "\r\nSec-WebSocket-Protocol: media" : "") + "\r\n\r\n");
  socket.setNoDelay(true);
  socket.setTimeout(60000, () => socket.destroy());
  const ws = { onmessage: null, onclose: null, open: true };
  const frame = (op, data) => {
    if (!ws.open || socket.destroyed) return;
    const n = data.length;
    const h = n < 126 ? Buffer.from([0x80 | op, n]) : n < 65536 ? Buffer.from([0x80 | op, 126, n >> 8, n & 255]) : Buffer.alloc(10);
    if (n >= 65536) {
      h[0] = 0x80 | op;
      h[1] = 127;
      h.writeBigUInt64BE(BigInt(n), 2);
    }
    socket.write(Buffer.concat([h, data]));
  };
  ws.send = (data) => (typeof data === "string" ? frame(1, Buffer.from(data)) : frame(2, data));
  const closed = () => {
    if (!ws.open) return;
    ws.open = false;
    ws.onclose?.();
  };
  ws.close = () => {
    frame(8, Buffer.from([3, 232]));
    closed();
    socket.end();
  };
  let buf = head, parts = [], type = 0;
  const read = () => {
    while (buf.length >= 2 && ws.open) {
      const fin = buf[0] & 0x80, op = buf[0] & 15, masked = buf[1] & 0x80;
      let n = buf[1] & 127, at = 2;
      if (n === 126) {
        if (buf.length < 4) return;
        n = buf.readUInt16BE(2);
        at = 4;
      } else if (n === 127) {
        if (buf.length < 10) return;
        n = Number(buf.readBigUInt64BE(2));
        at = 10;
      }
      // Clients must mask, and audio messages are small.
      if (!masked || n > MAX_FRAME || buf[0] & 0x70) return socket.destroy();
      if (buf.length < at + 4 + n) return;
      const mask = buf.subarray(at, at + 4), data = Buffer.from(buf.subarray(at + 4, at + 4 + n));
      for (let i = 0; i < n; i++) data[i] ^= mask[i & 3];
      buf = buf.subarray(at + 4 + n);
      if (op === 8) return ws.close();
      if (op === 9) frame(10, data);
      if (op > 2) continue;
      if (op) type = op;
      parts.push(data);
      if (parts.reduce((s, p) => s + p.length, 0) > MAX_FRAME) return socket.destroy();
      if (fin) {
        const all = Buffer.concat(parts);
        parts = [];
        ws.onmessage?.(type === 1 ? all.toString("utf8") : all);
      }
    }
  };
  socket.on("data", (d) => {
    buf = Buffer.concat([buf, d]);
    read();
  });
  socket.on("error", () => socket.destroy());
  // HTTP sockets stay half open, so a caller that vanishes would otherwise go unnoticed until the timeout.
  socket.on("end", () => socket.destroy());
  socket.on("close", closed);
  // Let the caller attach handlers before any buffered frame is delivered.
  queueMicrotask(read);
  return ws;
}
