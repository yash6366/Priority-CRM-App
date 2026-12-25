// Speech-to-text, language model and text-to-speech adapters. No vendor is built in as a default:
// the workspace owner adds and approves each connection.
import { check } from "../meta.mjs";
import { localTranscribe } from "../local-ai.mjs";
import { call as http, safeUrl } from "./net.mjs";

const field = (key, label, extra = {}) => ({ key, label, required: true, pattern: "^[^\\s]{1,256}$", ...extra });
const url = (fallback, help) => field("url", "Service address", { fallback, pattern: "^https?://.{3,200}$", help });
const model = (help) => field("model", "Model", { pattern: "^[\\w./:@-]{1,120}$", help });
const key = field("key", "API key", { secret: true, required: false });
const endpoint = async (c, path) => (await safeUrl(c.url)).href.replace(/\/+$/, "") + path;
const auth = (s) => (s.key ? { Authorization: "Bearer " + s.key } : {});

export const aiAdapters = {
  llm: {
    ollama: {
      label: "Ollama (own server)", paid: false, fields: [url("http://127.0.0.1:11434", "The administrator must allow this host in CRM_VOICE_PRIVATE_HOSTS."), model("An installed model, for example qwen2.5:7b")],
      async chat({ config }, messages) {
        const r = (await http(await endpoint(config, "/api/chat"), { method: "POST", timeout: 20000, headers: { "Content-Type": "application/json" }, body: JSON.stringify({ model: config.model, stream: false, format: "json", options: { temperature: 0.2, num_predict: 300 }, messages }) })).json();
        return r.message?.content || "";
      },
    },
    openai_compatible: {
      label: "OpenAI-compatible service", paid: true, fields: [url("", "Base address ending in /v1"), model("Model name used by that service"), key],
      async chat({ config, secret }, messages) {
        const r = (await http(await endpoint(config, "/chat/completions"), { method: "POST", timeout: 20000, headers: { "Content-Type": "application/json", ...auth(secret) }, body: JSON.stringify({ model: config.model, messages, response_format: { type: "json_object" } }) })).json();
        return r.choices?.[0]?.message?.content || "";
      },
    },
  },
  stt: {
    local_whisper: {
      label: "Whisper on this server", paid: false, fields: [],
      note: "Suited to finished recordings. It is usually too slow for live conversation.",
      ready: (env) => (env.LOCAL_AI ? null : "Set CRM_LOCAL_AI and the Whisper model on a dedicated server first."),
      transcribe: ({ env }, audio, info) => {
        check(env.LOCAL_AI, "Local Whisper is not configured on this server.");
        return localTranscribe(env.LOCAL_AI, audio, info);
      },
    },
    openai_compatible: {
      label: "OpenAI-compatible transcription", paid: true, fields: [url("", "Base address ending in /v1"), model("Transcription model"), key],
      async transcribe({ config, secret }, audio, info, language) {
        const f = new FormData();
        f.set("model", config.model);
        if (language) f.set("language", language);
        f.set("file", new Blob([audio], { type: info.type }), "call." + info.ext);
        return ((await http(await endpoint(config, "/audio/transcriptions"), { method: "POST", timeout: 60000, headers: auth(secret), body: f })).json().text || "").trim();
      },
    },
  },
  tts: {
    openai_compatible: {
      label: "OpenAI-compatible speech", paid: true, fields: [url("", "Base address ending in /v1"), model("Speech model"), field("voice", "Voice", { pattern: "^[\\w .-]{1,80}$" }), key],
      // Raw 24 kHz 16-bit PCM keeps the media bridge free of audio decoders.
      async speak({ config, secret }, text, { voice, speed = 1 }) {
        const r = await http(await endpoint(config, "/audio/speech"), { method: "POST", timeout: 20000, max: 8000000, headers: { "Content-Type": "application/json", ...auth(secret) }, body: JSON.stringify({ model: config.model, voice: voice || config.voice, input: text, speed, response_format: "pcm" }) });
        return { pcm: r.body, rate: 24000 };
      },
    },
    wav_server: {
      label: "Own speech server (WAV)", paid: false, fields: [url("", "Receives {text, language, voice, speed} and returns 16-bit mono WAV"), key],
      async speak({ config, secret }, text, { voice, speed = 1, language }) {
        const r = await http(await endpoint(config, ""), { method: "POST", timeout: 20000, max: 8000000, headers: { "Content-Type": "application/json", ...auth(secret) }, body: JSON.stringify({ text, language, voice, speed }) });
        return readWav(r.body);
      },
    },
  },
};
export function readWav(b) {
  check(b.length > 44 && b.toString("latin1", 0, 4) === "RIFF" && b.toString("latin1", 8, 12) === "WAVE", "The speech server did not return WAV audio.");
  let i = 12, rate = 0, ok = false;
  while (i + 8 <= b.length) {
    const id = b.toString("latin1", i, i + 4), size = b.readUInt32LE(i + 4);
    if (id === "fmt ") {
      ok = b.readUInt16LE(i + 8) === 1 && b.readUInt16LE(i + 10) === 1 && b.readUInt16LE(i + 22) === 16;
      rate = b.readUInt32LE(i + 12);
    }
    if (id === "data") {
      check(ok && rate >= 8000 && rate <= 48000, "Use 16-bit mono PCM WAV audio.");
      return { pcm: b.subarray(i + 8, Math.min(b.length, i + 8 + size)), rate };
    }
    i += 8 + size + (size % 2);
  }
  check(false, "The speech server returned incomplete audio.");
}
export const aiCatalogue = () =>
  Object.entries(aiAdapters).flatMap(([kind, list]) => Object.entries(list).map(([type, a]) => ({ kind, type, label: a.label, paid: a.paid, fields: a.fields, note: a.note || "" })));
