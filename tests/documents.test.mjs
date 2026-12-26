// Files and pages made to keep the server busy, and what a supervisor may ask. Nothing external is contacted.
import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { readFile } from "node:fs/promises";
import { fileText, readDocument } from "../server/aivoice/knowledge.mjs";
import { backend } from "./support/fixture.mjs";

test("a document that takes too long is given up, and others are served meanwhile", async () => {
  assert.deepEqual(await fileText("a.txt", Buffer.from("ನಮಸ್ಕಾರ\r\nOpen from nine")), { kind: "text", text: "ನಮಸ್ಕಾರ\nOpen from nine" });
  assert.equal(await readDocument({ html: "<head><title>x</title></head><p>Prices &amp; times</p>" }), "Prices & times");
  await assert.rejects(fileText("a.exe", Buffer.from("x")), (e) => e.safe && /PDF, Word/.test(e.message));
  let beats = 0;
  const beat = setInterval(() => beats++, 20), began = Date.now();
  await assert.rejects(readDocument({ html: "<script ".repeat(90000) }, 700), (e) => e.safe && /too long/.test(e.message));
  clearInterval(beat);
  assert.ok(Date.now() - began < 3000 && beats > 15, "the server kept working: " + beats);
});
test("the health address says only whether the CRM can work", async (t) => {
  const { port, storage } = await backend(t);
  const get = (path) => new Promise((ok, no) => http.get({ hostname: "127.0.0.1", port, path, headers: { host: "10.0.0.5" } }, async (r) => { let s = ""; for await (const c of r) s += c; ok({ code: r.statusCode, body: s }); }).on("error", no));
  assert.deepEqual(await get("/api/health/live"), { code: 200, body: '{"ok":true}' });
  assert.deepEqual(await get("/api/health/ready"), { code: 200, body: '{"ok":true}' });
  assert.equal((await get("/api/branding")).code, 403, "everything else still needs the right address");
  const prepare = storage.DB.prepare;
  storage.DB.prepare = () => ({ first: async () => { throw Error("connection refused at secret-host"); } });
  assert.deepEqual(await get("/api/health/ready"), { code: 503, body: '{"ok":false}' });
  storage.DB.prepare = prepare;
});
test("the hosted page gets the same protection as the CRM's own server", async () => {
  const [{ source, headers }] = JSON.parse(await readFile("vercel.json", "utf8")).headers, h = Object.fromEntries(headers.map((x) => [x.key, x.value]));
  assert.equal(new RegExp("^" + source + "$").test("/api/crm"), false);
  assert.equal(new RegExp("^" + source + "$").test("/"), true);
  assert.match(h["Content-Security-Policy"], /script-src 'self';.*frame-ancestors 'none'/);
  assert.equal(h["X-Frame-Options"], "DENY");
});
