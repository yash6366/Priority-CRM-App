// Speech-to-text, language model and text-to-speech adapters. No vendor is built in as a default:
// the workspace owner adds and approves each connection.
//
// Contract, version 1. Every adapter states: label, paid, fields (its settings form) and, where they apply,
// `batch`/`live` (finished audio, or live conversation through the voice engine), `languages` (null when the
// provider does not publish a list we could check), `note` and `ready(env)`, which explains why it cannot run.
// An adapter without a function here (transcribe, speak, chat, embed) runs only inside the voice engine.
import { check } from "../meta.mjs";
import { localTranscribe } from "../local-ai.mjs";
import { call as http, safeUrl } from "./net.mjs";

const field = (key, label, extra = {}) => ({ key, label, required: true, pattern: "^[^\\s]{1,256}$", ...extra });
const url = (fallback, help) => field("url", "Service address", { fallback, pattern: "^https?://.{3,200}$", help });
const model = (help) => field("model", "Model", { pattern: "^[\\w./:@-]{1,120}$", help });
const key = field("key", "API key", { secret: true, required: false });
const needKey = field("key", "API key", { secret: true });
const pick = (name, label, options, extra = {}) => field(name, label, { options, fallback: options[0], ...extra });
const engineReady = (env) => (env.VOICE_ENGINE ? null : "The voice engine is not running for this installation. See the voice engine guide.");
const INDIAN = ["kn", "en", "hi", "te", "ta", "ml", "mr"];
const endpoint = async (c, path) => (await safeUrl(c.url)).href.replace(/\/+$/, "") + path;
const auth = (s) => (s.key ? { Authorization: "Bearer " + s.key } : {});

export const aiAdapters = {
  llm: {
    ollama: {
      label: "Ollama (own server)", paid: false, live: true, fields: [url("http://127.0.0.1:11434", "The administrator must allow this host in CRM_VOICE_PRIVATE_HOSTS."), model("An installed model, for example qwen2.5:7b")],
      async chat({ config }, messages, { text = false, max = 300, timeout = 20000 } = {}) {
        const r = (await http(await endpoint(config, "/api/chat"), { method: "POST", timeout, headers: { "Content-Type": "application/json" }, body: JSON.stringify({ model: config.model, stream: false, ...(text ? {} : { format: "json" }), options: { temperature: text ? 0 : 0.2, num_predict: max }, messages }) })).json();
        return r.message?.content || "";
      },
    },
    openai_compatible: {
      label: "OpenAI or a compatible service", paid: true, live: true, fields: [url("", "Base address ending in /v1"), model("Model name used by that service"), key],
      async chat({ config, secret }, messages, { text = false, max, timeout = 20000 } = {}) {
        const r = (await http(await endpoint(config, "/chat/completions"), { method: "POST", timeout, headers: { "Content-Type": "application/json", ...auth(secret) }, body: JSON.stringify({ model: config.model, messages, ...(text ? { temperature: 0 } : { response_format: { type: "json_object" } }), ...(max ? { max_tokens: max } : {}) }) })).json();
        return r.choices?.[0]?.message?.content || "";
      },
    },
    own_model: {
      label: "Own model server (OpenAI format)", paid: false, live: true, fields: [url("http://127.0.0.1:8080/v1", "For example llama.cpp or vLLM. The administrator must allow this host in CRM_VOICE_PRIVATE_HOSTS."), model("Model name; llama.cpp accepts any"), key],
      note: "Runs on your own computer or server. Nothing is sent to an outside company.",
      chat: (io, messages, options) => aiAdapters.llm.openai_compatible.chat(io, messages, options),
    },
    gemini: {
      label: "Google Gemini", paid: true, live: true, fields: [model("Model name from Google AI Studio"), needKey],
      chat: ({ config, secret }, messages) => aiAdapters.llm.openai_compatible.chat({ config: { ...config, url: "https://generativelanguage.googleapis.com/v1beta/openai" }, secret }, messages),
    },
  },
  stt: {
    engine_kannada: {
      label: "Kannada recognition in the voice engine", paid: false, live: true, languages: ["kn"], fields: [], ready: engineReady,
      note: "Runs on your own server. Made for Kannada; its authors say it was not trained on mixed Kannada-English.",
    },
    engine_whisper: {
      label: "Whisper in the voice engine", paid: false, live: true, fields: [], ready: engineReady,
      note: "Runs on your own server. Better for English than for Kannada in the small size.",
    },
    sarvam: {
      label: "Sarvam AI", paid: true, live: true, languages: INDIAN,
      fields: [pick("model", "Model", ["saaras:v4"]), pick("mode", "Output", ["codemix", "transcribe", "verbatim", "translit"], { help: "codemix keeps English words in English letters." }), needKey],
      note: "Sarvam keeps data indefinitely unless its retention setting is changed to zero days in your Sarvam account.",
    },
    local_whisper: {
      label: "Whisper on this server", paid: false, batch: true, fields: [],
      note: "Suited to finished recordings. It is usually too slow for live conversation.",
      ready: (env) => (env.LOCAL_AI ? null : "Set CRM_LOCAL_AI and the Whisper model on a dedicated server first."),
      transcribe: ({ env }, audio, info) => {
        check(env.LOCAL_AI, "Local Whisper is not configured on this server.");
        return localTranscribe(env.LOCAL_AI, audio, info);
      },
    },
    openai_compatible: {
      label: "OpenAI-compatible transcription", paid: true, live: true, batch: true, fields: [url("", "Base address ending in /v1"), model("Transcription model"), key],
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
    engine_kannada: {
      label: "Kannada voice in the voice engine", paid: false, live: true, languages: ["kn"], ready: engineReady,
      fields: [pick("voice", "Voice", ["male", "female"], { help: "Both are free and may be used in business with credit. The female recordings belong to IISc Bangalore. IISc publishes no signed consent of the speaker, so ask it before calling customers." })],
      note: "Runs on your own server. English words are spoken with a Kannada accent.",
    },
    sarvam: {
      label: "Sarvam AI", paid: true, live: true, languages: INDIAN,
      fields: [pick("model", "Model", ["bulbul:v4-flash", "bulbul:v3"]), field("voice", "Voice", { pattern: "^[\\w -]{1,60}$", help: "A voice name from Sarvam's current list" }), needKey],
      note: "Sarvam keeps data indefinitely unless its retention setting is changed to zero days in your Sarvam account.",
    },
    elevenlabs: {
      label: "ElevenLabs", paid: true, live: true,
      fields: [model("A model that lists Kannada, for example eleven_v3_conversational"), field("voice", "Voice ID", { pattern: "^[A-Za-z0-9]{10,40}$" }), needKey],
      note: "Not every ElevenLabs model speaks Kannada. Check the model before approving it.",
    },
    openai_compatible: {
      label: "OpenAI-compatible speech", paid: true, live: true, batch: true, fields: [url("", "Base address ending in /v1"), model("Speech model"), field("voice", "Voice", { pattern: "^[\\w .-]{1,80}$" }), key],
      // Raw 24 kHz 16-bit PCM keeps the media bridge free of audio decoders.
      async speak({ config, secret }, text, { voice, speed = 1 }) {
        const r = await http(await endpoint(config, "/audio/speech"), { method: "POST", timeout: 20000, max: 8000000, headers: { "Content-Type": "application/json", ...auth(secret) }, body: JSON.stringify({ model: config.model, voice: voice || config.voice, input: text, speed, response_format: "pcm" }) });
        return { pcm: r.body, rate: 24000 };
      },
    },
    wav_server: {
      label: "Own speech server (WAV)", paid: false, live: true, batch: true, fields: [url("", "Receives {text, language, voice, speed} and returns 16-bit mono WAV"), key],
      async speak({ config, secret }, text, { voice, speed = 1, language }) {
        const r = await http(await endpoint(config, ""), { method: "POST", timeout: 20000, max: 8000000, headers: { "Content-Type": "application/json", ...auth(secret) }, body: JSON.stringify({ text, language, voice, speed }) });
        return readWav(r.body);
      },
    },
  },
  embedding: {
    ollama: {
      label: "Ollama embeddings (own server)", paid: false, fields: [url("http://127.0.0.1:11434", "The administrator must allow this host in CRM_VOICE_PRIVATE_HOSTS."), model("An embedding model, for example bge-m3")],
      async embed({ config }, input) {
        return (await http(await endpoint(config, "/api/embed"), { method: "POST", timeout: 60000, max: 30000000, headers: { "Content-Type": "application/json" }, body: JSON.stringify({ model: config.model, input }) })).json().embeddings;
      },
    },
    own_model: {
      label: "Own embedding server (OpenAI format)", paid: false, fields: [url("http://127.0.0.1:8081/v1", "For example llama.cpp with bge-m3. The administrator must allow this host in CRM_VOICE_PRIVATE_HOSTS."), model("Model name, for example bge-m3"), key],
      note: "Finds passages by meaning, across languages, on your own computer or server.",
      embed: (io, input) => aiAdapters.embedding.openai_compatible.embed(io, input),
    },
    openai_compatible: {
      label: "OpenAI-compatible embeddings", paid: true, fields: [url("", "Base address ending in /v1"), model("Embedding model"), key],
      async embed({ config, secret }, input) {
        const r = (await http(await endpoint(config, "/embeddings"), { method: "POST", timeout: 30000, max: 30000000, headers: { "Content-Type": "application/json", ...auth(secret) }, body: JSON.stringify({ model: config.model, input }) })).json();
        return r.data?.sort((a, b) => a.index - b.index).map((d) => d.embedding);
      },
    },
  },
};
/** What the voice engine needs to open one connection. Sent only to the engine, for one conversation. */
export async function forEngine(kind, p) {
  const config = { ...p.config };
  if (config.url) config.url = await endpoint(config, "");
  if (p.row.type === "gemini") config.url = "https://generativelanguage.googleapis.com/v1beta/openai";
  if (kind === "llm" && p.row.type === "ollama") config.url += "/v1";
  return { type: p.row.type, config, key: p.secret.key || "" };
}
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
  Object.entries(aiAdapters).flatMap(([kind, list]) => Object.entries(list).map(([type, a]) => ({ kind, type, label: a.label, paid: a.paid, fields: a.fields, note: a.note || "", live: !!a.live, batch: !!a.batch, languages: a.languages || null, contract: 1 })));
