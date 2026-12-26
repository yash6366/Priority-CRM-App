// Live audio bridge: provider stream <-> speech recognition <-> dialogue engine <-> speech output.
// Runs only on a dedicated host, because serverless functions cannot hold a call open.

import { completeLate, connection, context, session, speechFor } from "./calls.mjs";
import { converse } from "./live.mjs";
import { aiBlock, recordAi } from "./usage.mjs";
import { hookProvider, inbound, transferTarget } from "./hooks.mjs";
import * as engine from "./engine.mjs";
import { LANGUAGE_CODES } from "../../app/voice-config.mjs";
import { digest } from "./store.mjs";
import { accept } from "./websocket.mjs";

/* ---- audio: 16-bit mono PCM inside, provider encodings at the edge ---- */
const decodeTable = Int16Array.from({ length: 256 }, (_, i) => {
  const u = ~i & 255, t = (((u & 15) << 3) + 132) << ((u >> 4) & 7);
  return u & 128 ? 132 - t : t - 132;
});
export function fromMulaw(b) {
  const out = Buffer.alloc(b.length * 2);
  for (let i = 0; i < b.length; i++) out.writeInt16LE(decodeTable[b[i]], i * 2);
  return out;
}
export function toMulaw(pcm) {
  const out = Buffer.alloc(pcm.length >> 1);
  for (let i = 0; i < out.length; i++) {
    let s = pcm.readInt16LE(i * 2);
    const sign = s < 0 ? 128 : 0;
    s = Math.min(Math.abs(s), 32635) + 132;
    let e = 7;
    for (let m = 0x4000; e > 0 && !(s & m); m >>= 1) e--;
    out[i] = ~(sign | (e << 4) | ((s >> (e + 3)) & 15)) & 255;
  }
  return out;
}
export function resample(pcm, from, to) {
  if (from === to) return pcm;
  const n = Math.floor(((pcm.length >> 1) * to) / from), out = Buffer.alloc(n * 2), r = from / to, last = (pcm.length >> 1) - 1;
  for (let i = 0; i < n; i++) {
    // Average the covered span when reducing the rate; interpolate when raising it.
    const a = i * r;
    let v;
    if (r > 1) {
      let sum = 0, c = 0;
      for (let j = Math.floor(a); j < Math.min(last + 1, Math.max(Math.floor(a) + 1, Math.floor(a + r))); j++, c++) sum += pcm.readInt16LE(j * 2);
      v = c ? sum / c : 0;
    } else {
      const j = Math.floor(a), x = pcm.readInt16LE(j * 2);
      v = x + (pcm.readInt16LE(Math.min(last, j + 1) * 2) - x) * (a - j);
    }
    out.writeInt16LE(Math.round(v), i * 2);
  }
  return out;
}
export function wav(pcm, rate) {
  const h = Buffer.alloc(44);
  h.write("RIFF", 0);
  h.writeUInt32LE(36 + pcm.length, 4);
  h.write("WAVEfmt ", 8);
  h.writeUInt32LE(16, 16);
  h.writeUInt16LE(1, 20);
  h.writeUInt16LE(1, 22);
  h.writeUInt32LE(rate, 24);
  h.writeUInt32LE(rate * 2, 28);
  h.writeUInt16LE(2, 32);
  h.writeUInt16LE(16, 34);
  h.write("data", 36);
  h.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([h, pcm]);
}
const loudness = (pcm) => {
  let s = 0;
  const n = pcm.length >> 1;
  for (let i = 0; i < n; i++) s += pcm.readInt16LE(i * 2) ** 2;
  return n ? Math.sqrt(s / n) : 0;
};
/** Splits caller audio into utterances. Emits {speech:true} when talking starts and {audio} when it stops. */
export function listener({ rate = 8000, quietMs = 700, minMs = 250, maxMs = 20000 } = {}) {
  let floor = 150, parts = [], spoken = 0, quiet = 0, active = false, before = [];
  return (pcm) => {
    const ms = (pcm.length / 2 / rate) * 1000, level = loudness(pcm), loud = level > Math.max(300, floor * 3);
    if (!loud) floor = floor * 0.95 + level * 0.05;
    if (!active) {
      before = [...before, pcm].slice(-10);
      spoken = loud ? spoken + ms : 0;
      if (spoken < 100) return null;
      active = true;
      quiet = 0;
      parts = before;
      before = [];
      return { speech: true };
    }
    parts.push(pcm);
    if (loud) {
      spoken += ms;
      quiet = 0;
    } else quiet += ms;
    if (quiet < quietMs && spoken + quiet < maxMs) return null;
    const audio = Buffer.concat(parts), long = spoken >= minMs;
    active = false;
    parts = [];
    spoken = quiet = 0;
    return long ? { audio } : null;
  };
}

/** Provider stream formats. Each turns messages into {start|audio|stop} and produces play/clear messages. */
export const formats = {
  twilio: {
    rate: 8000,
    read: (m) => { const x = JSON.parse(m); return x.event === "start" ? { start: { stream: x.start.streamSid, id: x.start.callSid } } : x.event === "media" ? { audio: fromMulaw(Buffer.from(x.media.payload, "base64")) } : x.event === "stop" ? { stop: true } : {}; },
    play: (s, pcm) => JSON.stringify({ event: "media", streamSid: s, media: { payload: toMulaw(pcm).toString("base64") } }),
    clear: (s) => JSON.stringify({ event: "clear", streamSid: s }),
  },
  plivo: {
    rate: 8000,
    read: (m) => { const x = JSON.parse(m); return x.event === "start" ? { start: { stream: x.start?.streamId || x.streamId, id: x.start?.callId } } : x.event === "media" ? { audio: fromMulaw(Buffer.from(x.media.payload, "base64")) } : x.event === "stop" ? { stop: true } : {}; },
    play: (s, pcm) => JSON.stringify({ event: "playAudio", media: { contentType: "audio/x-mulaw", sampleRate: 8000, payload: toMulaw(pcm).toString("base64") } }),
    clear: (s) => JSON.stringify({ event: "clearAudio", streamId: s }),
  },
  exotel: {
    rate: 8000,
    read: (m) => { const x = JSON.parse(m); return x.event === "start" ? { start: { stream: x.stream_sid || x.start.stream_sid, id: x.start.call_sid, from: x.start.from, to: x.start.to } } : x.event === "media" ? { audio: Buffer.from(x.media.payload, "base64") } : x.event === "stop" ? { stop: true } : {}; },
    play: (s, pcm) => JSON.stringify({ event: "media", stream_sid: s, media: { payload: pcm.toString("base64") } }),
    clear: (s) => JSON.stringify({ event: "clear", stream_sid: s }),
  },
  // Asterisk chan_websocket: signed 16-bit frames in multiples of 320 bytes, text for control.
  // It loses sound, or drops the call, when frames arrive back to back, so they are spread out (measured with tools/sip-lab-line.mjs).
  raw: {
    rate: 8000,
    gap: 20,
    read: (m) => (typeof m === "string" ? (/MEDIA_START|"start"/.test(m) ? { start: {} } : /HANGUP|"stop"/.test(m) ? { stop: true } : {}) : { audio: m }),
    play: (s, pcm) => pcm,
    clear: () => "FLUSH_MEDIA",
  },
  // mod_audio_stream takes a whole reply as base64 and has no command to stop one that is playing.
  freeswitch: {
    rate: 8000,
    whole: true,
    read: (m) => (typeof m === "string" ? {} : { audio: m }),
    play: (s, pcm) => JSON.stringify({ type: "streamAudio", data: { audioDataType: "raw", sampleRate: 8000, audioData: pcm.toString("base64") } }),
    clear: () => null,
  },
};

/** Sends sound no faster than the exchange can take it. `clear` forgets what has not been sent yet. */
export function outlet(ws, gap = 0) {
  if (!gap) return { send: (m) => ws.open && ws.send(m), clear: () => {} };
  let waiting = [], timer = null;
  const next = () => {
    timer = null;
    if (!ws.open) waiting = [];
    if (!waiting.length) return;
    ws.send(waiting.shift());
    timer = setTimeout(next, gap); // also after the last one, so that the next reply keeps its distance
  };
  return { send: (m) => { waiting.push(m); if (!timer) next(); }, clear: () => { waiting = []; } };
}

const live = new Map(); // call id -> bridge, for this process only
export const bridges = { count: () => live.size, close: (id) => live.get(id)?.end("Ended by a team member") };

export async function handleMedia(env, req, socket, head) {
  const refuse = (code) => socket.end(`HTTP/1.1 ${code} ${code === 403 ? "Forbidden" : "Not Found"}\r\nConnection: close\r\n\r\n`);
  const url = new URL(req.url, "http://x"), [, , , area, ...rest] = url.pathname.split("/");
  // Asterisk can add per-call values only as parameters of a fixed address.
  const [a, b] = rest.length ? rest : [url.searchParams.get("call"), url.searchParams.get("token")];
  const ctx = context(env);
  if (!env.EXTERNAL || !a || !b) return refuse(404);
  if (area === "voice") {
    const call = await ctx.s.one("SELECT * FROM voice_calls WHERE id=? AND mode='live' AND media_hash=? AND status IN ('placing','ringing','in_progress','unknown')", a, digest(b));
    if (!call) return refuse(403);
    const c = await connection(ctx, call);
    // One stream per call: the address stops working once it is used.
    if (!(await ctx.s.run("UPDATE voice_calls SET media_hash=NULL WHERE id=? AND media_hash=?", call.id, digest(b)))) return refuse(403);
    const ws = accept(req, socket, head);
    if (ws) await bridge(ctx, ws, formats[c.row.type] || formats.raw, call);
    return;
  }
  if (area === "hook") {
    const p = await hookProvider(ctx, a, b);
    if (!p || p.row.type !== "exotel" || !p.row.enabled) return refuse(403);
    const ws = accept(req, socket, head);
    if (!ws) return;
    // Exotel's applet has one fixed address, so the call is identified by its start message.
    const early = [];
    ws.onmessage = async (m) => {
      early.push(m);
      let start;
      try {
        start = formats.exotel.read(m).start;
      } catch {
        return ws.close();
      }
      if (!start) return early.length > 20 && ws.close();
      ws.onmessage = (x) => early.push(x);
      let call = await ctx.s.one("SELECT * FROM voice_calls WHERE provider_id=? AND provider_call_id=? AND mode='live'", p.row.id, String(start.id || ""));
      if (!call) call = (await inbound(ctx, p, start)).call;
      if (!call || !["placing", "ringing", "in_progress", "unknown"].includes(call.status)) return ws.close();
      await bridge(ctx, ws, formats.exotel, call, early);
    };
    return;
  }
  refuse(404);
}

const saveTurns = (ctx, w, call, talk) => ctx.s.run("INSERT INTO voice_transcripts(call_id,workspace_id,turns,language,source,expires_at,updated_at) VALUES(?,?,?,?,?,?,?) ON CONFLICT(call_id) DO UPDATE SET turns=excluded.turns,updated_at=excluded.updated_at", call.id, call.workspace_id, JSON.stringify(talk.turns), talk.lang, "speech recognition", Date.now() + w.settings.recording.transcriptDays * 86400000, Date.now());
/** Stores the result of a finished conversation, then transfers or hangs up. */
async function settle(ctx, ws, call, { talk, result, metrics, save, wait }) {
  const { s } = ctx;
  try {
    await save();
    await s.run("UPDATE voice_calls SET metrics=?,updated_at=? WHERE id=?", JSON.stringify(metrics), Date.now(), call.id);
    await completeLate(ctx, call.id, result);
    if (ws.open && talk.ended) await new Promise((ok) => setTimeout(ok, wait));
    const c = await connection(ctx, call);
    const control = { ...c, id: (await s.one("SELECT provider_call_id FROM voice_calls WHERE id=?", call.id)).provider_call_id };
    const target = talk.outcome === "handoff" && c.adapter.transfer && (await transferTarget(ctx, call));
    if (target && control.id) {
      await c.adapter.transfer({ ...control, to: target.phone, from: target.from, transferUrl: ctx.env.PUBLIC_ORIGIN + "/api/hooks/voice/" + c.row.id + "/" + c.secret.hook + "/transfer?call=" + call.id });
      await s.run("UPDATE voice_calls SET handoff_status='transferred',updated_at=? WHERE id=?", Date.now(), call.id);
      await ctx.event(call, "transferred", "transferred");
    } else if (c.adapter.hangup && control.id && ws.open) await c.adapter.hangup(control);
  } catch (e) {
    // The provider's own time limit still ends the call; reconciliation closes the record.
    await ctx.event(call, "control_error", "control_error", { message: e.message }).catch(() => {});
  } finally {
    ws.close();
  }
}
const FRAME = 4800; // 100 ms at 24 kHz, which reduces evenly to a phone's 8 kHz
/** A phone call spoken by the voice engine. Everything about the call record is the same as in `bridge`. */
async function engineBridge(ctx, ws, format, call, { w, agent, lead, ready, queue }) {
  const { s } = ctx, now = () => Date.now();
  let stream = null, held = Buffer.alloc(0), tail = null, talk = null;
  const out = outlet(ws, format.gap), push = (pcm) => out.send(format.play(stream, resample(pcm, 24000, format.rate)));
  const flush = () => {
    if (held.length) push(Buffer.concat([held, Buffer.alloc(FRAME - held.length)]));
    held = Buffer.alloc(0);
  };
  await s.run("UPDATE voice_calls SET status='in_progress',answered_at=coalesce(answered_at,?),updated_at=? WHERE id=? AND status IN ('placing','ringing','unknown','in_progress')", now(), now(), call.id);
  live.set(call.id, { end: (why) => talk?.stop(why) });
  const handle = (m) => {
    let x;
    try {
      x = format.read(m);
    } catch {
      return;
    }
    if (x.start) stream = x.start.stream || stream;
    if (x.audio) talk.audio(resample(x.audio, format.rate, 16000));
    if (x.stop) talk.stop("Caller disconnected");
  };
  const early = [];
  ws.onmessage = (m) => early.push(m);
  try {
    // The greeting must carry the provider's stream name, so it is read before the engine starts speaking.
    for (const m of queue) try { stream = format.read(m).start?.stream || stream; } catch { /* handled below */ }
    talk = await converse(ctx, {
      w, agent, lead, call, conversation: call.id, phone: call.phone, language: call.language, ready,
      emit: (e) => { if (e.type === "transcript" && e.final) void saveTurns(ctx, w, call, talk.talk).catch(() => {}); },
      play: (pcm) => {
        clearTimeout(tail);
        held = Buffer.concat([held, pcm]);
        while (held.length >= FRAME) {
          push(held.subarray(0, FRAME));
          held = held.subarray(FRAME);
        }
        tail = setTimeout(flush, 150);
      },
      clear: () => {
        held = Buffer.alloc(0);
        clearTimeout(tail);
        out.clear();
        const stop = format.clear(stream);
        if (stop && ws.open) ws.send(stop);
      },
    });
    ws.onmessage = handle;
    ws.onclose = () => talk.stop("Connection closed");
    for (const m of [...queue, ...early]) handle(m);
    if (!ws.open) talk.stop("Connection closed");
    const end = await talk.done, { turns, ...rest } = end.result, { latency, usage, ...metrics } = end.metrics;
    void turns;
    void latency;
    await recordAi(ctx, { w, agent, conversation: call.id, mode: "live", ready, usage, now: now() });
    if (!end.talk.ended) await ctx.event(call, "stopped", "stopped", { reason: end.reason });
    live.delete(call.id);
    await settle(ctx, ws, call, { talk: end.talk, result: end.result, metrics: { ...metrics, speechErrors: metrics.errors, engine: true, result: rest }, save: () => saveTurns(ctx, w, call, end.talk), wait: 500 });
  } catch (e) {
    console.error("Engine call failed", { call: call.id, message: e.message });
    talk?.stop("failed");
    ws.close();
  } finally {
    clearTimeout(tail);
    live.delete(call.id);
  }
}

export async function bridge(ctx, ws, format, call, early = []) {
  const { s } = ctx, now = () => Date.now();
  const queue = [...early];
  ws.onmessage = (m) => queue.push(m);
  const w = await ctx.workspace(call.workspace_id), agent = await ctx.agent(call.agent_id, w.id, call.agent_version), lead = await ctx.crm.find(call.lead_id);
  const how = await speechFor(ctx, w, agent), speech = how.ready;
  if (how.reason || live.has(call.id)) return ws.close();
  // A provider that needs whole replies cannot be interrupted, so it stays with the built-in conversation.
  if (how.engine) {
    const blocked = await aiBlock(ctx, w, agent, speech, agent.config.limits.minutes, now());
    if (blocked) {
      await ctx.event(call, "control_error", "limit", { message: blocked });
      return ws.close();
    }
    if (!format.whole) return engineBridge(ctx, ws, format, call, { w, agent, lead, ready: speech, queue });
  }
  if (!speech.stt?.adapter.transcribe || !speech.tts?.adapter.speak) return ws.close();
  const llm = await ctx.model(agent, w), passages = await ctx.passages(agent.id);
  const talk = await session(ctx, agent, lead, call.language, call);
  const code = LANGUAGE_CODES[talk.lang], stats = { turns: [], interruptions: 0, errors: 0 };
  const out = outlet(ws, format.gap);
  let stream = null, playing = 0, turn = 0, busy = Promise.resolve(), ended = false, last = now();
  await s.run("UPDATE voice_calls SET status='in_progress',answered_at=coalesce(answered_at,?),updated_at=? WHERE id=? AND status IN ('placing','ringing','unknown','in_progress')", now(), now(), call.id);

  const save = () => saveTurns(ctx, w, call, talk);
  async function speak(text) {
    const mine = ++turn;
    let audio;
    try {
      audio = await speech.tts.adapter.speak(speech.tts, text, { voice: agent.config.voice.name, speed: agent.config.voice.speed, language: code });
    } catch (e) {
      stats.errors++;
      await ctx.event(call, "speech_error", "tts:" + mine, { message: e.message });
      return;
    }
    if (mine !== turn || ended) return;
    const pcm = resample(audio.pcm.subarray(0, audio.pcm.length & ~1), audio.rate, format.rate), size = format.rate / 5; // 100 ms
    if (format.whole) {
      ws.send(format.play(stream, pcm));
      playing = Math.max(playing, now()) + (pcm.length / 2 / format.rate) * 1000;
      return;
    }
    playing = Math.max(playing, now());
    for (let i = 0; i < pcm.length; i += size) {
      // Providers queue a limited amount of audio, so stay at most ten seconds ahead of the listener.
      while (playing - now() > 10000 && mine === turn && !ended && ws.open) await new Promise((ok) => setTimeout(ok, 200));
      if (mine !== turn || ended || !ws.open) return;
      const part = pcm.subarray(i, i + size);
      out.send(format.play(stream, part.length < size ? Buffer.concat([part, Buffer.alloc(size - part.length)]) : part));
      playing += 100;
    }
  }
  async function finish(reason) {
    if (ended) return;
    ended = true;
    clearInterval(timer);
    live.delete(call.id);
    if (!talk.ended && reason) await ctx.event(call, "stopped", "stopped", { reason });
    const r = engine.result(talk), { turns, ...rest } = r;
    const ms = stats.turns.map((x) => x.total).sort((a, b) => a - b);
    const metrics = { interruptions: stats.interruptions, speechErrors: stats.errors, turns: ms.length, medianReplyMs: ms[ms.length >> 1] || 0, slowestReplyMs: ms.at(-1) || 0, result: rest };
    await settle(ctx, ws, call, { talk, result: r, metrics, save, wait: Math.max(0, Math.min(15000, playing - now())) + 300 });
  }
  const timer = setInterval(() => {
    if (now() - call.started_at > agent.config.limits.minutes * 60000 + 30000) return void finish("Maximum duration reached");
    if (playing < now() && now() - Math.max(last, playing) > agent.config.limits.silenceSeconds * 1000) {
      last = now();
      busy = busy.then(() => !ended && answer("", now())).catch(() => {});
    }
  }, 500);
  async function answer(text, began) {
    const reply = await engine.hear(talk, text, now(), { passages, llm });
    const thought = now();
    if (reply) await speak(reply);
    if (text) stats.turns.push({ total: now() - began });
    await ctx.event(call, "turn", "turn:" + talk.turns.length, { thinkMs: thought - began, totalMs: now() - began });
    await save();
    if (talk.ended) await finish();
  }
  const hear = listener({ rate: format.rate });
  const onAudio = (pcm) => {
    const r = hear(pcm);
    if (!r) return;
    last = now();
    if (r.speech) {
      // The customer started talking over the agent: stop speaking at once.
      if (playing > now()) {
        stats.interruptions++;
        turn++;
        playing = 0;
        out.clear();
        const stop = format.clear(stream);
        if (stop) ws.send(stop);
      }
      return;
    }
    const began = now();
    busy = busy.then(async () => {
      if (ended || talk.ended) return;
      let text = "";
      try {
        text = await speech.stt.adapter.transcribe(speech.stt, wav(r.audio, format.rate), { ext: "wav", type: "audio/wav" }, code);
      } catch (e) {
        stats.errors++;
        await ctx.event(call, "speech_error", "stt:" + began, { message: e.message });
        if (stats.errors >= 3) return finish("Speech recognition failed");
      }
      await answer(text, began);
    }).catch((e) => {
      console.error("Voice turn failed", { call: call.id, message: e.message });
      return finish("Internal error");
    });
  };
  let greeted = false;
  const handle = (m) => {
    let x;
    try {
      x = format.read(m);
    } catch {
      return;
    }
    if (x.start || (x.audio && !greeted)) {
      if (x.start) stream = x.start.stream || stream;
      if (!greeted) {
        greeted = true;
        busy = busy.then(async () => {
          await speak(engine.open(talk, now(), { recorded: !!call.recording_consent_id }));
          await save();
        });
      }
    }
    if (x.audio) onAudio(x.audio);
    if (x.stop) void finish("Caller disconnected");
  };
  live.set(call.id, { end: finish });
  ws.onclose = () => void finish("Connection closed");
  ws.onmessage = handle;
  for (const m of queue) handle(m);
  if (!ws.open) void finish("Connection closed");
}


