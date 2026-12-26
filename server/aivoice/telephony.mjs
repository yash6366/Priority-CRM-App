// Unified telephony gateway.
//
// Every provider implements the same adapter:
//   fields        settings shown in the Studio; `secret: true` values are encrypted and never returned
//   capabilities  what the provider can do here. Unsupported features are declared, not hidden
//   test          read-only connectivity check, never places a call
//   place         one outbound AI call; throws Rejected (nothing happened) or Uncertain (check manually)
//   verify        authenticates an incoming webhook
//   parse         webhook body -> { status, final, seconds, costMinor, recordingUrl, ... }
//   lookup        authoritative call state from the provider, when it has an API for it
//   hangup / transfer / answer
//
// Provider facts come from the official documentation listed in docs/voice/VOICE-TELEPHONY-GUIDE.md.
// The Exotel adapter grew out of the CRM's earlier server/telephony.mjs.
import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { check } from "../meta.mjs";
import { MAX } from "../agent.mjs";
import { Rejected, call as http, privateHosts, readLimited, safeUrl } from "./net.mjs";

const basic = (user, pass) => "Basic " + Buffer.from(user + ":" + pass).toString("base64");
const form = (values) => {
  const f = new URLSearchParams();
  for (const [k, v] of Object.entries(values)) for (const x of Array.isArray(v) ? v : [v]) if (x !== undefined && x !== null && x !== "") f.append(k, String(x));
  return f;
};
const same = (a, b) => {
  const x = Buffer.from(String(a || "")), y = Buffer.from(String(b || ""));
  return x.length > 0 && x.length === y.length && timingSafeEqual(x, y);
};
const xml = (s) => String(s).replace(/[<>&'"]/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", "'": "&apos;", '"': "&quot;" })[c]);
const e164 = (n) => "+" + String(n).replace(/\D/g, "");
const field = (key, label, extra = {}) => ({ key, label, required: true, pattern: "^[^\\s]{1,256}$", ...extra });
const caps = (on, notes = {}) => ({
  ...Object.fromEntries(["outbound", "inbound", "conversation", "statusWebhooks", "signedWebhooks", "statusLookup", "recording", "transfer", "hangup"].map((k) => [k, on.includes(k)])),
  notes,
});
const minor = (amount) => (Number.isFinite(Number(amount)) && amount !== null && amount !== "" ? Math.round(Math.abs(Number(amount)) * 100) : null);
const XML_HEAD = '<?xml version="1.0" encoding="UTF-8"?>';

const statusMap = {
  queued: "ringing", initiated: "ringing", ringing: "ringing", "in-progress": "in_progress", answered: "in_progress",
  completed: "completed", busy: "busy", "no-answer": "no_answer", timeout: "no_answer", failed: "failed", canceled: "cancelled", cancelled: "cancelled",
};
const toStatus = (s) => statusMap[String(s || "").toLowerCase()] || null;
export const finalStatus = (s) => ["completed", "busy", "no_answer", "failed", "cancelled"].includes(s);

/* ------------------------------------------------------------------ Exotel */
const exotelBase = (c) => "https://" + (c.region === "Singapore" ? "api.exotel.com" : "api.in.exotel.com") + "/v1/Accounts/" + encodeURIComponent(c.sid) + "/";
const exotelRequest = async (c, s, path, body, method) => {
  const res = await http(exotelBase(c) + path, {
    method: method || (body ? "POST" : "GET"),
    headers: { Authorization: basic(s.key, s.token), Accept: "application/json", ...(body ? { "Content-Type": "application/x-www-form-urlencoded" } : {}) },
    body: body ? form(body).toString() : undefined,
  });
  const data = res.json();
  if (data.RestException || data.Error) throw new Rejected("Exotel refused the request. Check the account, region and permissions.");
  return data;
};
const exotel = {
  label: "Exotel",
  paid: true,
  hosts: /(^|\.)(exotel\.(com|in)|amazonaws\.com)$/,
  fields: [
    field("sid", "Account SID", { pattern: "^[a-zA-Z0-9_-]{1,100}$" }),
    field("region", "Region", { options: ["Mumbai", "Singapore"] }),
    field("flow", "Voicebot flow (app) ID", { required: false, pattern: "^\\d{1,20}$", help: "Leave empty to connect calls straight to this CRM. Fill it in only to use a flow with the Voicebot applet." }),
    field("streaming", "Exotel has enabled AgentStream (Voicebot) on this account", { type: "checkbox", required: false }),
    field("key", "API key", { secret: true }),
    field("token", "API token", { secret: true }),
  ],
  capabilities: caps(["outbound", "inbound", "conversation", "statusWebhooks", "statusLookup", "recording", "hangup"], {
    conversation: "Needs AgentStream enabled on the Exotel account and an ExoPhone. Incoming calls need a flow with the Voicebot applet.",
    signedWebhooks: "Exotel does not document signed status callbacks. Each callback uses a private address and the result is confirmed with Exotel’s Call Details API.",
    transfer: "Exotel transfers calls inside its flow builder, not through this connection. The CRM alerts your team instead.",
    recording: "Recording is also controlled by the flow in Exotel. Keep it off there unless consent is recorded.",
  }),
  ready: (c) => (c.streaming ? null : "Confirm that Exotel has enabled AgentStream (Voicebot) on this account."),
  async test({ config, secret }) {
    const r = await exotelRequest(config, secret, "Balance.json");
    if (!Object.keys(r).length) throw new Rejected("Exotel returned no account details.");
    return "Account reached.";
  },
  async place({ config, secret, to, from, callId, hookUrl, mediaUrl, record, seconds, ring }) {
    const r = await exotelRequest(config, secret, "Calls/connect.json", {
      From: e164(to), CallerId: from,
      // Without a flow the audio goes to an address that is valid for this one call only.
      ...(config.flow ? { Url: `http://my.exotel.com/${config.sid}/exoml/start_voice/${config.flow}`, TimeOut: ring } : { StreamUrl: mediaUrl, StreamType: "bidirectional", Record: record ? "true" : "false", "StatusCallbackEvents[]": ["terminal", "answered"] }),
      TimeLimit: seconds, StatusCallback: hookUrl, StatusCallbackContentType: "application/json", CustomField: callId,
    });
    return /^[a-zA-Z0-9_-]{6,128}$/.test(r.Call?.Sid || "") ? r.Call.Sid : null;
  },
  verify: () => true, // Authenticated by the private hook address; `lookup` confirms the content.
  confirm: true,
  parse(b) {
    const event = b.EventType || "";
    const status = toStatus(b.Status);
    return { id: b.CallSid, reference: b.CustomField, key: [event || "status", b.Status, b.DateUpdated].join(":"), status: event === "answered" ? "in_progress" : status, final: event !== "answered" && finalStatus(status), seconds: +b.ConversationDuration || 0, recordingUrl: b.RecordingUrl || null };
  },
  async lookup({ config, secret, id }) {
    const r = (await exotelRequest(config, secret, "Calls/" + encodeURIComponent(id) + ".json?details=true")).Call;
    if (r?.Sid !== id) throw new Rejected("Exotel returned a different call.");
    const status = toStatus(r.Status);
    return { status, final: finalStatus(status), seconds: Number(r.Details?.ConversationDuration ?? r.Duration) || 0, costMinor: minor(r.Price), recordingUrl: r.PreSignedRecordingUrl || r.RecordingUrl || null };
  },
  async hangup({ config, secret, id }) {
    const legs = await exotelRequest(config, secret, "Calls/" + encodeURIComponent(id) + "/ActiveLegs");
    const list = [legs.Legs || legs.legs || legs.ActiveLegs || []].flat(2).map((l) => l.Sid || l.LegSid || l.leg_sid).filter(Boolean);
    if (!list.length) throw new Rejected("Exotel shows no active call.");
    for (const leg of list) await exotelRequest(config, secret, `Calls/${encodeURIComponent(id)}/Legs/${encodeURIComponent(leg)}`, { Action: "hangup" }, "PUT");
  },
};

/* ------------------------------------------------------------------ Twilio */
const twilioUrl = (c, path) => `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(c.sid)}${path}`;
const twilioCall = (c, s, path, body) =>
  http(twilioUrl(c, path), { method: body ? "POST" : "GET", headers: { Authorization: basic(c.sid, s.token), ...(body ? { "Content-Type": "application/x-www-form-urlencoded" } : {}) }, body: body ? form(body).toString() : undefined }).then((r) => r.json());
const twilioStream = (mediaUrl) => `<Connect><Stream url="${xml(mediaUrl)}"/></Connect>`;
export function twilioSignature(token, url, params) {
  let data = url;
  for (const k of [...new Set(params.keys())].sort()) for (const v of [...new Set(params.getAll(k))].sort()) data += k + v;
  return createHmac("sha1", token).update(data).digest("base64");
}
const twilio = {
  label: "Twilio",
  paid: true,
  hosts: /^api\.twilio\.com$/,
  fields: [field("sid", "Account SID", { pattern: "^AC[a-fA-F0-9]{32}$" }), field("token", "Auth token", { secret: true })],
  capabilities: caps(["outbound", "inbound", "conversation", "statusWebhooks", "signedWebhooks", "statusLookup", "recording", "transfer", "hangup"], {
    outbound: "Calling Indian numbers depends on the Twilio account, caller ID and local rules.",
  }),
  async test({ config, secret }) {
    const r = await twilioCall(config, secret, ".json");
    if (r.status !== "active") throw new Rejected("The Twilio account is not active.");
    return "Account active" + (r.type ? " (" + r.type + ")" : "") + ".";
  },
  async place({ config, secret, to, from, hookUrl, mediaUrl, record, seconds, ring }) {
    const r = await twilioCall(config, secret, "/Calls.json", {
      To: e164(to), From: from, Twiml: `<Response>${twilioStream(mediaUrl)}</Response>`, TimeLimit: seconds, Timeout: ring,
      StatusCallback: hookUrl, StatusCallbackMethod: "POST", StatusCallbackEvent: ["initiated", "ringing", "answered", "completed"],
      ...(record ? { Record: "true", RecordingStatusCallback: hookUrl } : {}),
    });
    return /^CA[a-fA-F0-9]{32}$/.test(r.sid || "") ? r.sid : null;
  },
  verify: ({ secret, url, params, headers }) => same(headers["x-twilio-signature"], twilioSignature(secret.token, url, params)),
  parse(b) {
    const status = toStatus(b.CallStatus);
    return { id: b.CallSid, key: [b.CallStatus || b.RecordingStatus, b.SequenceNumber, b.RecordingSid].join(":"), status, final: finalStatus(status), seconds: +b.CallDuration || 0, recordingUrl: b.RecordingUrl ? b.RecordingUrl + ".mp3" : null, from: b.From, to: b.To, inbound: b.Direction === "inbound" };
  },
  async lookup({ config, secret, id }) {
    const r = await twilioCall(config, secret, "/Calls/" + encodeURIComponent(id) + ".json");
    const status = toStatus(r.status);
    // Twilio prices are in the account currency, so only rupee accounts are used as actual cost.
    return { status, final: finalStatus(status), seconds: +r.duration || 0, costMinor: r.price_unit === "INR" ? minor(r.price) : null };
  },
  hangup: ({ config, secret, id }) => twilioCall(config, secret, "/Calls/" + encodeURIComponent(id) + ".json", { Status: "completed" }),
  transfer: ({ config, secret, id, to, from }) => twilioCall(config, secret, "/Calls/" + encodeURIComponent(id) + ".json", { Twiml: `<Response><Dial callerId="${xml(from)}"><Number>${xml(e164(to))}</Number></Dial></Response>` }),
  answer: ({ mediaUrl, message }) => XML_HEAD + `<Response>${mediaUrl ? twilioStream(mediaUrl) : `<Say>${xml(message)}</Say><Hangup/>`}</Response>`,
  recordingAuth: ({ config, secret }) => basic(config.sid, secret.token),
};

/* ------------------------------------------------------------------- Plivo */
const plivoRequest = async (c, s, path, body, method) => {
  const r = await http(`https://api.plivo.com/v1/Account/${encodeURIComponent(c.id)}/${path}`, { method: method || (body ? "POST" : "GET"), headers: { Authorization: basic(c.id, s.token), ...(body ? { "Content-Type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return r.status === 204 ? {} : r.json();
};
// Plivo hangs up every call on the account when the identifier is missing.
const plivoId = (id) => {
  if (!/^[a-zA-Z0-9-]{8,80}$/.test(id || "")) throw new Rejected("The call has no Plivo identifier.");
  return id;
};
export function plivoSignature(token, method, rawUrl, params, nonce) {
  const u = new URL(rawUrl);
  const q = [...new Set(u.searchParams.keys())].sort().map((k) => k + "=" + u.searchParams.get(k)).join("&");
  let s = u.protocol + "//" + u.host + decodeURIComponent(u.pathname);
  const keys = [...new Set(params.keys())].sort();
  if (method === "GET" || !keys.length) s += q ? "?" + q : "";
  else s += "?" + q + (q ? "." : "") + keys.map((k) => params.getAll(k).sort().map((v) => k + v).join("")).join("");
  return createHmac("sha256", token).update(s + "." + nonce).digest("base64");
}
const plivoStream = (url) => `<Stream bidirectional="true" keepCallAlive="true" contentType="audio/x-mulaw;rate=8000">${xml(url)}</Stream>`;
const plivo = {
  label: "Plivo",
  paid: true,
  hosts: /(^|\.)plivo\.com$|(^|\.)amazonaws\.com$/,
  fields: [field("id", "Auth ID", { pattern: "^[A-Z0-9]{10,40}$" }), field("token", "Auth token", { secret: true })],
  capabilities: caps(["outbound", "inbound", "conversation", "statusWebhooks", "signedWebhooks", "statusLookup", "transfer", "hangup"], { recording: "Not connected in this version. Upload consented recordings instead." }),
  async test({ config, secret }) {
    const r = await plivoRequest(config, secret, "");
    if (!r.auth_id && !r.account_type) throw new Rejected("Plivo returned no account details.");
    return "Account reached.";
  },
  async place({ config, secret, to, from, hookUrl, answerUrl, seconds, ring }) {
    const r = await plivoRequest(config, secret, "Call/", { from: from.replace(/\D/g, ""), to: e164(to).slice(1), answer_url: answerUrl, answer_method: "POST", ring_url: hookUrl, hangup_url: hookUrl, time_limit: seconds, ring_timeout: ring });
    const id = [r.request_uuid].flat()[0];
    return /^[a-zA-Z0-9-]{8,80}$/.test(id || "") ? id : null;
  },
  verify: ({ secret, method, url, params, headers }) => {
    const nonce = headers["x-plivo-signature-v3-nonce"];
    if (!nonce) return false;
    const expected = plivoSignature(secret.token, method, url, params, nonce);
    return String(headers["x-plivo-signature-v3"] || "").split(",").some((v) => same(v.trim(), expected));
  },
  parse(b) {
    const status = toStatus(b.CallStatus);
    return { id: b.CallUUID, alternate: b.RequestUUID, key: [b.Event, b.CallStatus].join(":"), status, final: finalStatus(status), seconds: +b.Duration || 0, from: b.From, to: b.To, inbound: b.Direction === "inbound" };
  },
  async lookup({ config, secret, id }) {
    const r = await plivoRequest(config, secret, "Call/" + plivoId(id) + "/");
    const status = toStatus(r.call_state || (r.end_time ? "completed" : ""));
    return { status, final: !!r.end_time, seconds: +r.call_duration || 0, costMinor: null };
  },
  hangup: ({ config, secret, id }) => plivoRequest(config, secret, "Call/" + plivoId(id) + "/", undefined, "DELETE"),
  transfer: ({ config, secret, id, transferUrl }) => plivoRequest(config, secret, "Call/" + plivoId(id) + "/", { legs: "aleg", aleg_url: transferUrl, aleg_method: "POST" }),
  answer: ({ mediaUrl, message, dial, from }) => XML_HEAD + `<Response>${dial ? `<Dial callerId="${xml(from)}"><Number>${xml(e164(dial).slice(1))}</Number></Dial>` : mediaUrl ? plivoStream(mediaUrl) : `<Speak>${xml(message)}</Speak><Hangup/>`}</Response>`,
};

/* ---------------------------------------------- Self-hosted: Asterisk, FreeSWITCH */
const pbxNote = "Needs the dial plan in ops/asterisk and an authorised trunk from a licensed operator.";
const asteriskRequest = async (c, s, path, options = {}) => {
  const base = (await safeUrl(c.url)).href.replace(/\/+$/, "");
  return http(base + "/ari/" + path, { ...options, headers: { Authorization: basic(c.user, s.password), ...(options.body ? { "Content-Type": "application/json" } : {}) } });
};
const endpoint = (c, to, trunk) => c.endpoint.replace("{number}", String(to).replace(/\D/g, "")).replace("{trunk}", trunk || c.trunk);
const asterisk = {
  label: "Asterisk",
  paid: false,
  fields: [
    field("url", "ARI address", { pattern: "^https?://.{3,200}$", help: "For example https://pbx.example.com:8089" }),
    field("user", "ARI user"),
    field("trunk", "Trunk name", { pattern: "^[a-zA-Z0-9_-]{1,60}$" }),
    field("endpoint", "Dial string", { fallback: "PJSIP/{number}@{trunk}", pattern: "^[a-zA-Z]{2,12}/\\{number\\}@\\{trunk\\}$" }),
    field("context", "Dial plan context", { fallback: "priority-ai", pattern: "^[a-zA-Z0-9_-]{1,60}$" }),
    field("password", "ARI password", { secret: true }),
  ],
  capabilities: caps(["outbound", "inbound", "conversation", "statusWebhooks", "transfer", "hangup"], { conversation: pbxNote, signedWebhooks: "The dial plan reports status to a private address. Keep the PBX and CRM on a trusted network.", statusLookup: "Finished channels disappear from Asterisk, so the result comes from the dial plan. If it stays silent, the CRM checks whether the channel still exists.", transfer: "When the AI ends the conversation, the dial plan asks the CRM for the person’s number and rings it.", recording: "Not connected. Upload consented recordings instead." }),
  async test({ config, secret }) {
    const r = (await asteriskRequest(config, secret, "asterisk/info?only=system")).json();
    return "Asterisk " + String(r.system?.version || "reached").slice(0, 40) + ".";
  },
  // Two halves of one local call: the dial plan rings the customer and reports what happens, and the conversation
  // starts only when they answer. Called directly, a line that is busy or does not exist would leave no trace.
  async place({ config, secret, to, from, callId, hookUrl, mediaUrl, seconds, ring, trunk }) {
    const id = "pv-" + callId;
    const r = (await asteriskRequest(config, secret, "channels?channelId=" + encodeURIComponent(id), {
      method: "POST",
      body: JSON.stringify({ endpoint: "Local/" + String(to).replace(/\D/g, "") + "@priority-dial/n", context: config.context, extension: "s", priority: 1, callerId: from, timeout: ring + 10, variables: { PRIORITY_CALL_ID: callId, PRIORITY_STATUS_URL: hookUrl, PRIORITY_TRANSFER_URL: hookUrl.split("?")[0] + "/transfer?call=" + callId, PRIORITY_MEDIA_TOKEN: mediaUrl.split("/").at(-1), PRIORITY_DIAL: endpoint(config, to, trunk), PRIORITY_FROM: from, PRIORITY_RING: String(ring), PRIORITY_SECONDS: String(seconds) } }),
    })).json();
    return r.id === id ? id : null;
  },
  verify: () => true,
  parse: (b) => pbxEvent(b),
  // The dial plan reads "call,token" with CURL() and passes both to the WebSocket channel. Empty means nobody answers.
  // For a transfer it reads "dial string,caller number" in the same way.
  answer: ({ mediaUrl, dial, from, config, trunk }) => (dial ? endpoint(config, dial, trunk) + "," + from : mediaUrl ? mediaUrl.split("/").slice(-2).join(",") : ""),
  // Nothing to send: the dial plan asks by itself when the conversation closes, and learns nothing unless the CRM decided it.
  transfer: async () => {},
  asksAfter: true,
  answerType: "text/plain; charset=utf-8",
  lookup: ({ config, secret, id, call }) => asteriskRequest(config, secret, "channels/" + encodeURIComponent(id)).then(() => ({ final: false }), (e) => { if (e.status === 404) return gone(call); throw e; }),
  hangup: ({ config, secret, id }) => asteriskRequest(config, secret, "channels/" + encodeURIComponent(id) + "?reason=normal", { method: "DELETE" }),
};
// A PBX forgets finished channels, so a missing one means the call is over: unanswered if it never connected.
const gone = (call) => ({ final: true, status: call.answered_at ? "completed" : "no_answer", seconds: call.answered_at ? Math.max(0, Math.round((call.updated_at - call.answered_at) / 1000)) : 0, costMinor: null });
const pbxEvent = (b) => {
  const status = toStatus(b.status);
  // Q.850 causes 1, 22 and 28: not assigned, changed, incomplete. The network says so itself; silence proves nothing.
  const invalid = status === "failed" && ["1", "22", "28"].includes(String(b.cause || ""));
  return { id: b.id, reference: b.call, key: [b.status, b.at || ""].join(":"), status, final: finalStatus(status), seconds: +b.seconds || 0, invalid, error: invalid ? "The telephone network says this number does not exist." : status === "failed" ? "The line could not be connected" + (/^\d{1,3}$/.test(b.cause || "") ? " (cause " + b.cause + ")." : ".") : "", from: b.from, to: b.to, inbound: b.direction === "inbound" };
};
const freeswitchRequest = async (c, s, command, args) => {
  const base = (await safeUrl(c.url)).href.replace(/\/+$/, "");
  return (await http(`${base}/webapi/${command}?${encodeURIComponent(args)}`, { headers: { Authorization: basic(c.user, s.password) } })).text().trim();
};
const freeswitch = {
  label: "FreeSWITCH",
  paid: false,
  fields: [
    field("url", "XML-RPC address", { pattern: "^https?://.{3,200}$", help: "mod_xml_rpc has no TLS. Use a private network or a TLS proxy." }),
    field("user", "User"),
    field("trunk", "Gateway name", { pattern: "^[a-zA-Z0-9_.-]{1,60}$" }),
    field("extension", "Dial plan extension", { fallback: "priority_ai", pattern: "^[a-zA-Z0-9_-]{1,60}$" }),
    field("password", "Password", { secret: true }),
  ],
  capabilities: caps(["outbound", "inbound", "conversation", "statusWebhooks", "hangup"], { ...asterisk.capabilities.notes, transfer: "Handled in your dial plan.", conversation: pbxNote + " Audio needs a third-party module such as mod_audio_stream; check its licence. It plays each reply as a file, so a customer cannot interrupt a reply that has started." }),
  async test({ config, secret }) {
    const r = await freeswitchRequest(config, secret, "status", "");
    if (!/UP|FreeSWITCH/i.test(r)) throw new Rejected("FreeSWITCH did not report its status.");
    return "FreeSWITCH reached.";
  },
  async place({ config, secret, to, from, callId, hookUrl, mediaUrl, seconds, ring, trunk }) {
    const id = crypto.randomUUID();
    const quote = (v) => "'" + String(v).replace(/['{},\s]/g, "") + "'";
    const vars = `origination_uuid=${id},originate_timeout=${Number(ring)},origination_caller_id_number=${quote(from)},priority_call_id=${quote(callId)},priority_status_url=${quote(hookUrl)},priority_media_url=${quote(mediaUrl)},execute_on_answer=${quote("sched_hangup+" + Number(seconds))}`;
    const r = await freeswitchRequest(config, secret, "originate", `{${vars}}sofia/gateway/${trunk || config.trunk}/${String(to).replace(/\D/g, "")} ${config.extension} XML default`);
    if (/-ERR/.test(r)) throw new Rejected("FreeSWITCH refused the call.");
    return /\+OK/.test(r) ? id : null;
  },
  verify: () => true,
  parse: (b) => pbxEvent(b),
  answer: ({ mediaUrl }) => mediaUrl || "",
  async lookup({ config, secret, id, call }) {
    const r = await freeswitchRequest(config, secret, "uuid_exists", id);
    if (r === "false") return gone(call);
    if (r !== "true") throw new Rejected("FreeSWITCH did not report the call.");
    return { final: false };
  },
  answerType: "text/plain; charset=utf-8",
  async hangup({ config, secret, id }) {
    const r = await freeswitchRequest(config, secret, "uuid_kill", id);
    if (/-ERR/.test(r)) throw new Rejected("FreeSWITCH could not end the call.");
  },
};

/* -------------------------------------------------------- SIP trunk, Android, simulation */
const sip = {
  label: "SIP trunk",
  paid: true,
  fields: [
    field("trunk", "Trunk name on the PBX", { pattern: "^[a-zA-Z0-9_.-]{1,60}$" }),
    field("via", "Asterisk or FreeSWITCH connection", { type: "provider", types: ["asterisk", "freeswitch"] }),
  ],
  // Resolved by the gateway: a trunk carries calls placed by the PBX connection it names.
  via: true,
  capabilities: caps(["outbound", "inbound", "conversation", "statusWebhooks", "hangup"], { conversation: "A SIP trunk has no call-control API of its own. Calls go through the Asterisk or FreeSWITCH connection selected here." }),
};
const androidSim = {
  label: "Android SIM calling",
  paid: false,
  device: true,
  fields: [],
  capabilities: caps([], {
    outbound: "Employees call from their own phone in the Android app. The CRM cannot place SIM calls from the server.",
    conversation: "Android does not give apps access to cellular call audio, so an AI agent cannot speak on a SIM call.",
    recording: "The app does not record SIM calls. Consented recordings made by the phone can be imported by hand.",
    statusWebhooks: "Call details come from the phone’s call log, with permission.",
  }),
  test: async () => "No server connection needed. Enable call tracking on each employee’s phone.",
};
const simulation = {
  label: "Simulation",
  paid: false,
  builtin: true,
  fields: [],
  capabilities: caps(["outbound", "inbound", "conversation", "transfer", "hangup"], { outbound: "Fictional conversations only. Nothing is dialled." }),
  test: async () => "Built in. No calls leave the CRM.",
};

export const adapters = { simulation, exotel, twilio, plivo, asterisk, freeswitch, sip, android_sim: androidSim };
export const catalogue = () =>
  Object.entries(adapters).map(([type, a]) => ({ type, label: a.label, paid: a.paid, device: !!a.device, builtin: !!a.builtin, fields: a.fields, capabilities: a.capabilities }));

/** Splits a settings form into public configuration and secrets, rejecting anything unexpected. */
export function splitSettings(adapter, values = {}, existing = {}) {
  const config = {}, secret = {};
  for (const f of adapter.fields) {
    let v = values[f.key];
    if (f.type === "checkbox") {
      config[f.key] = v === true;
      continue;
    }
    v = typeof v === "string" ? v.trim() : "";
    // An optional setting that was sent empty is cleared; one that was not sent stays.
    if (!v && !f.secret && f.required === false && Object.hasOwn(values, f.key)) {
      config[f.key] = f.fallback ?? "";
      continue;
    }
    if (!v) v = f.secret ? "" : (existing[f.key] ?? f.fallback ?? "");
    // A blank secret keeps the stored one.
    if (f.secret && !v) continue;
    check(v || !f.required, "Enter " + f.label + ".");
    if (f.options) check(f.options.includes(v), "Choose " + f.label + ".");
    else check(new RegExp(f.pattern, "u").test(v), "Check " + f.label + ".");
    (f.secret ? secret : config)[f.key] = v;
  }
  return { config, secret };
}

/** Downloads a provider recording from an expected host with a size cap. */
export async function downloadRecording(adapter, ctx, link) {
  let url;
  try {
    url = new URL(link);
  } catch {}
  check(url && url.protocol === "https:" && !url.username && !url.password && !url.port && adapter.hosts?.test(url.hostname), "Download this recording from the provider and upload it here.");
  const res = await fetch(url.href, { redirect: "error", signal: AbortSignal.timeout(30000), headers: adapter.recordingAuth ? { Authorization: adapter.recordingAuth(ctx) } : {} });
  check(res.ok, "The recording is not available from the provider.");
  return readLimited(res, MAX);
}
export const fingerprint = (body) => createHash("sha256").update(body).digest("hex").slice(0, 32);
export { privateHosts };
