// The live audio path: a fake Twilio stream, mocked speech recognition and speech output.
import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { randomBytes } from "node:crypto";
import { backend } from "./support/fixture.mjs";
import { consent, enableVoice, lead, ok, publishedAgent, workingTime } from "./support/voice.mjs";
import { runQueue } from "../server/aivoice/calls.mjs";
import { formats, fromMulaw, listener, resample, toMulaw } from "../server/aivoice/media.mjs";
process.env.CRM_VOICE_PRIVATE_HOSTS = "speech.example.com";

const tone = (ms, level = 8000) => { const n = ms * 8, b = Buffer.alloc(n * 2); for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(level * Math.sin(i / 2)), i * 2); return b; };
/** Small masked WebSocket client, because the test must set its own Host header. */
const connect = (port, path) => new Promise((done, bad) => {
  const q = http.request({ hostname: "127.0.0.1", port, path, headers: { host: "crm.test", connection: "Upgrade", upgrade: "websocket", "sec-websocket-version": "13", "sec-websocket-key": randomBytes(16).toString("base64") } });
  q.on("response", (r) => { r.resume(); done({ code: r.statusCode }); });
  q.on("error", bad);
  q.on("upgrade", (res, socket) => {
    const messages = [];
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
        buf = buf.subarray(at + n);
      }
    });
    const send = (o) => { const p = Buffer.from(JSON.stringify(o)), m = randomBytes(4), h = p.length < 126 ? Buffer.from([0x81, 0x80 | p.length]) : Buffer.from([0x81, 0xfe, p.length >> 8, p.length & 255]); const x = Buffer.from(p); for (let i = 0; i < x.length; i++) x[i] ^= m[i & 3]; if (!socket.destroyed) socket.write(Buffer.concat([h, m, x])); };
    const audio = (pcm) => { for (let i = 0; i < pcm.length; i += 320) send({ event: "media", media: { payload: toMulaw(pcm.subarray(i, i + 320)).toString("base64") } }); };
    done({ code: res.statusCode, send, messages, talk: () => { audio(tone(500)); audio(Buffer.alloc(8 * 900 * 2)); }, audio, isClosed: () => closed, end: () => socket.destroy() });
  });
  q.end();
});
const until = async (f, what, ms = 8000) => { const end = Date.now() + ms; for (;;) { const v = await f(); if (v) return v; if (Date.now() > end) throw Error("Timed out: " + what); await new Promise((r) => setTimeout(r, 25)); } };

test("audio helpers keep the signal and split speech from silence", () => {
  const pcm = tone(100), back = fromMulaw(toMulaw(pcm));
  let worst = 0;
  for (let i = 0; i < pcm.length; i += 2) worst = Math.max(worst, Math.abs(pcm.readInt16LE(i) - back.readInt16LE(i)));
  assert.ok(worst < 300);
  assert.equal(resample(Buffer.alloc(4800), 24000, 8000).length, 1600);
  const hear = listener(), events = [], all = Buffer.concat([Buffer.alloc(8000), tone(500), Buffer.alloc(16000)]);
  for (let i = 0; i < all.length; i += 320) { const e = hear(all.subarray(i, i + 320)); if (e) events.push(Object.keys(e)[0]); }
  assert.deepEqual(events, ["speech", "audio"]);
});

test("self-hosted stream formats follow their modules", () => {
  const pcm = tone(100);
  assert.equal(formats.raw.play("", pcm).length % 320, 0, "Asterisk drops partial frames");
  assert.equal(formats.raw.clear(), "FLUSH_MEDIA");
  assert.ok(formats.raw.read("MEDIA_START connection_id:x").start);
  const m = JSON.parse(formats.freeswitch.play("", pcm));
  assert.deepEqual([m.type, m.data.audioDataType, m.data.sampleRate, Buffer.from(m.data.audioData, "base64").equals(pcm)], ["streamAudio", "raw", 8000, true]);
  assert.equal(formats.freeswitch.clear(), null);
});

async function liveCall(t, said) {
  const b = await backend(t, { external: true, dedicated: true }), { owner } = b, real = globalThis.fetch, seen = { spoken: [], hangups: 0, transfers: [], twiml: "" };
  const json = (v) => new Response(JSON.stringify(v));
  globalThis.fetch = async (url, o = {}) => {
    url = String(url);
    if (url.endsWith("/audio/speech")) { seen.spoken.push(JSON.parse(o.body).input); return new Response(Buffer.alloc(24000 * 2 * (seen.speechSeconds ?? 0.1))); }
    if (url.endsWith("/audio/transcriptions")) return json({ text: said.shift() ?? "" });
    const body = new URLSearchParams(String(o.body || ""));
    if (url.endsWith("/Calls.json")) { seen.twiml = body.get("Twiml"); return json({ sid: "CA" + "1".repeat(32) }); }
    if (/\/Calls\/CA/.test(url)) { if (body.get("Status") === "completed") seen.hangups++; if (body.get("Twiml")) seen.transfers.push(body.get("Twiml")); return json({}); }
    return json({ status: "active" });
  };
  t.after(() => { globalThis.fetch = real; });
  await enableVoice(owner);
  const agent = await publishedAgent(owner, "Asha", { transfer: { to: "", phone: "+918000000099", note: "" } });
  let w = ok(await owner.voice("workspace_get"));
  ok(await owner.voice("workspace_limits", { rev: w.rev, data: { limits: { ...w.settings.limits, monthlySpendMinor: 100000 } } }));
  const save = async (kind, type, settings) => { const id = ok(await owner.voice("provider_save", { data: { kind, type, name: kind, settings, costPerMinuteMinor: 100 } })).id; if (kind === "telephony") ok(await owner.voice("provider_test", { id })); ok(await owner.voice("provider_approve", { id, spendLimitMinor: 50000, confirm: true })); ok(await owner.voice("provider_enable", { id })); return id; };
  const speech = { url: "https://speech.example.com/v1", model: "m", voice: "v" };
  const providers = { telephony: await save("telephony", "twilio", { sid: "AC" + "a".repeat(32), token: "fake" }), stt: await save("stt", "openai_compatible", speech), tts: await save("tts", "openai_compatible", speech), llm: "" };
  ok(await owner.voice("number_save", { data: { provider: providers.telephony, number: "+918000000001", authorised: true, note: "Fictional", outbound: true, inbound: false } }));
  const rev = async () => ok(await owner.voice("workspace_get")).rev;
  ok(await owner.voice("workspace_settings", { rev: await rev(), data: { providers } }));
  ok(await owner.voice("language_check", { rev: await rev(), data: { language: "English", enabled: true, tested: true, evidence: "Test fixture: mocked speech services only" } }));
  ok(await owner.voice("live_approve", { rev: await rev(), data: { compliance: { registration: true, callerId: true, consent: true, hours: true }, confirm: "APPROVE REAL CALLS", note: "Mocked test" } }));
  ok(await owner.crm({ op: "save", data: lead("p1", "+919800000001") }));
  ok(await consent(owner, "p1"));
  ok(await owner.voice("call_place", { data: { lead: "p1", agent, mode: "live", nonce: "n", confirm: "PLACE REAL CALL" } }));
  // Start the clock at the present so the duration limit behaves as in a real call.
  await runQueue(await b.env(), { now: workingTime() });
  await b.storage.DB.prepare("UPDATE voice_calls SET started_at=?").bind(Date.now()).run();
  const path = new URL(seen.twiml.match(/url="([^"]+)"/)[1]).pathname;
  const call = async () => ok(await owner.voice("calls")).calls[0];
  return { ...b, seen, path, call };
}

test("a live conversation is heard, answered, saved and handed to a person", async (t) => {
  const s = await liveCall(t, ["I need repairs for my office", "I want to talk to a real person"]);
  assert.equal((await connect(s.port, s.path.slice(0, -3) + "abc")).code, 403);
  const [key, id] = s.path.split("/").reverse(), ws = await connect(s.port, `/api/media/voice?call=${id}&token=${key}`);
  assert.equal(ws.code, 101, "values may also arrive as parameters, as Asterisk sends them");
  assert.equal((await connect(s.port, s.path)).code, 403, "the stream address works once");
  ws.send({ event: "start", start: { streamSid: "MZ1", callSid: "CA" + "1".repeat(32) } });
  await until(() => s.seen.spoken.length === 1, "greeting");
  await until(() => ws.messages.some((m) => m.event === "media" && m.streamSid === "MZ1"), "greeting audio");
  await new Promise((r) => setTimeout(r, 150));
  ws.talk();
  await until(() => s.seen.spoken.length === 2, "first reply");
  await new Promise((r) => setTimeout(r, 150));
  ws.talk();
  const c = await until(async () => { const v = await s.call(); return v.handoff === "transferred" && v; }, "transfer");
  assert.match(s.seen.transfers[0], /\+918000000099/);
  assert.equal(c.status, "in_progress", "the provider, not the bridge, decides when the call ended");
  const d = ok(await s.owner.voice("call_get", { id: c.id }));
  assert.equal(d.transcript.source, "speech recognition");
  assert.ok(d.transcript.turns.some((v) => v.text === "I need repairs for my office"));
  assert.equal(d.metrics.turns, 2);
  assert.ok(await until(async () => ws.isClosed(), "close"));
  const { complete, context } = await import("../server/aivoice/calls.mjs");
  await complete(context(await s.env()), c.id, { status: "completed", seconds: 45 });
  const ended = await s.call();
  assert.deepEqual([ended.outcome, ended.handoff], ["handoff", "transferred"]);
});

test("the customer can interrupt, and a dropped line still saves the conversation", async (t) => {
  const s = await liveCall(t, ["Please do not call me again"]);
  s.seen.speechSeconds = 5;
  const ws = await connect(s.port, s.path);
  ws.send({ event: "start", start: { streamSid: "MZ1", callSid: "CA" + "1".repeat(32) } });
  await until(() => ws.messages.some((m) => m.event === "media"), "greeting");
  await new Promise((r) => setTimeout(r, 100));
  ws.talk();
  await until(() => ws.messages.some((m) => m.event === "clear"), "speech stopped when the customer spoke");
  await until(() => s.seen.spoken.length >= 2, "goodbye");
  ws.end();
  const c = await until(async () => { const v = await s.call(); return v && (await s.storage.DB.prepare("SELECT metrics->'result' AS r FROM voice_calls").first()).r && v; }, "saved");
  // The provider's final status closes the call and applies the result to the CRM.
  const { complete, context } = await import("../server/aivoice/calls.mjs");
  await until(async () => complete(context(await s.env()), c.id, { status: "completed", seconds: 20 }), "completion");
  const person = ok(await s.owner.crm({ op: "load" })).records.find((r) => r.id === "p1");
  assert.equal(person.permission, "Opted out");
  assert.equal(ok(await s.owner.voice("consents", { lead: "p1" })).suppressed, true);
  assert.equal(ok(await s.owner.voice("billing")).months[0].minutes, 1);
});
