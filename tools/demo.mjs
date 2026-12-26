// A throwaway CRM for trying AI Voice: in-memory database and files, fictional data, no external services.
//   node tools/demo.mjs            -> http://localhost:4390
// With CRM_VOICE_ENGINE_URL and CRM_VOICE_ENGINE_TOKEN set, the Playground talks to that local voice engine,
// using the language model at DEMO_MODEL_URL (default http://127.0.0.1:8080/v1) and the key in DEMO_MODEL_KEY.
// Documents are searched by meaning with the embedding server at DEMO_EMBED_URL (default http://127.0.0.1:8081/v1).
// tools/voice-service.mjs starts all of these.
// With DEMO_DATA=<folder> everything is kept in that folder, so that test results outlive a restart.
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { openStorage } from "../server/storage.mjs";
import { accounts } from "../server/accounts.mjs";
import { webServer } from "../server/http.mjs";
import { STUDIO_CONFIG_ID, normalizeStudioConfig } from "../app/config-studio.mjs";
import { engineConfig } from "../server/aivoice/net.mjs";
import { defaultAgentConfig } from "../app/voice-config.mjs";

const port = Number(process.env.DEMO_PORT || 4390), origin = "http://localhost:" + port;
const voiceEngine = engineConfig(), model = process.env.DEMO_MODEL_URL || "http://127.0.0.1:8080/v1", meaning = process.env.DEMO_EMBED_URL || "http://127.0.0.1:8081/v1";
if (voiceEngine) process.env.CRM_VOICE_PRIVATE_HOSTS ||= new URL(model).host + "," + new URL(meaning).host;
const folder = process.env.DEMO_DATA || "", again = !!folder && existsSync(join(folder, "key"));
if (folder) mkdirSync(folder, { recursive: true });
const pg = folder ? new PGlite(join(folder, "db")) : new PGlite();
const query = async (input, params = []) => {
  const { text, values } = typeof input === "string" ? { text: input, values: params } : input;
  const r = await pg.query(text, values);
  return { rows: r.rows, rowCount: r.affectedRows ?? r.rows.length };
};
// One connection, so transactions take turns.
let tail = Promise.resolve();
const connect = () => new Promise((ready) => { tail = tail.then(() => new Promise((release) => ready({ query, release }))); });
const pool = { query, connect, end: () => pg.close() };
const storage = await openStorage({ poolOverride: pool });
const files = new Map();
storage.BUCKET = { put: async (k, v) => files.set(k, Buffer.from(v)), get: async (k) => (files.has(k) ? { body: files.get(k) } : null), delete: async (k) => files.delete(k) };
storage.CHANNEL_KEY = again ? readFileSync(join(folder, "key"), "utf8") : randomBytes(32).toString("base64");
const auth = accounts(storage, { business: "Demo Interiors", workflows: [] });
const server = webServer({ storage, auth, origin, dedicated: true, voiceEngine });
await new Promise((ok) => server.listen(port, "127.0.0.1", ok));
// Automatic simulated calls run by themselves, as on the real server. Outside services are off, so nothing is dialled.
let busy = false;
setInterval(async () => { if (busy) return; busy = true; try { await server.runVoiceJobs(); } catch (e) { console.error(e.message); } finally { busy = false; } }, 3000).unref();

let cookie = "";
const post = async (path, body) => {
  const r = await fetch(origin + path, { method: "POST", headers: { origin, "x-priority": "1", "content-type": "application/json", cookie }, body: JSON.stringify(body) });
  cookie = r.headers.getSetCookie()[0]?.split(";")[0] || cookie;
  const data = await r.json();
  if (!r.ok) throw Error(data.error);
  return data;
};
const email = "owner@example.invalid", password = "demo-password-123";
if (!again) {
await post("/api/auth", { action: "setup", name: "Demo Interiors", owner: "Demo Owner", email, password, services: ["Modular kitchen", "Full home interiors"] });
const config = normalizeStudioConfig(null);
config.modules.aivoice.enabled = true;
config.branding.companyName = "Demo Interiors";
await post("/api/crm", { op: "studio", data: { id: STUDIO_CONFIG_ID, kind: "studio_config", config } });
if (process.env.DEMO_EMPTY !== "1") {
  const voice = (action, x = {}) => post("/api/crm", { op: "aivoice", action, ...x });
  const agentConfig = defaultAgentConfig("Demo Interiors");
  agentConfig.business.services = "Modular kitchen, Full home interiors";
  const { id } = await voice("agent_save", { data: { name: "Asha", purpose: "Qualify website enquiries", config: agentConfig } });
  const { agent } = await voice("agent_get", { id });
  await voice("agent_publish", { id, rev: agent.rev });
  await voice("knowledge_save", { data: { title: "Price list", kind: "pricing", content: "A modular kitchen starts at 180000 rupees.\n\nFull home interiors for a two bedroom flat start at 650000 rupees.", agents: [id] } });
  for (const [n, name] of ["Ravi Kumar", "Lakshmi N", "Farhan Ali"].entries()) await post("/api/crm", { op: "save", data: { kind: "lead", id: "demo-lead-" + n, name, phone: "+9198000000" + (10 + n), service: "Modular kitchen", channel: "Other", stage: "New", owner: "me", value: 0, permission: "Unknown" } });
  await voice("consent_grant", { lead: "demo-lead-0", data: { kinds: ["call", "recording"], source: "Website form", evidence: "Fictional consent for this demo" } });
  await pg.query("UPDATE records SET data=(data::jsonb || '{\"demo\":true}'::jsonb)::text WHERE kind='lead'"); // All three are fictional.
  if (voiceEngine) {
    const add = async (kind, type, settings, name) => { const { id } = await voice("provider_save", { data: { kind, type, name, settings } }); await voice("provider_enable", { id }); return id; };
    const providers = { telephony: "", embedding: await add("embedding", "own_model", { url: meaning, model: "bge-m3", key: process.env.DEMO_MODEL_KEY || "" }, "Meaning search (own server)"), stt: await add("stt", "engine_kannada", {}, "Kannada recognition (own server)"), llm: await add("llm", "own_model", { url: model, model: "local", key: process.env.DEMO_MODEL_KEY || "" }, "Own language model"), tts: await add("tts", "engine_kannada", { voice: "female" }, "Kannada voice (own server)") };
    await add("stt", "engine_whisper", {}, "Whisper, English (own server)");
    await voice("workspace_settings", { rev: (await voice("workspace_get")).rev, data: { providers } });
    const kavya = (await voice("agent_template", { template: "kavya" })).id;
    await voice("knowledge_save", { data: { title: "Services (fictional)", kind: "service", content: "Priority Ads Agency manages Instagram ads, Facebook ads and Google Ads for local businesses.\n\nWebsite design takes 3 weeks after the content is ready.\n\nThe team works Monday to Saturday, 10 am to 7 pm.", agents: [kavya] } });
  }
}
if (process.env.DEMO_EMPTY !== "1") {
  // A second business with its own admin, two sellers and simulated conversations, to see that nothing mixes.
  const business = (await post("/api/crm", { op: "businesses", action: "create", data: { name: "Demo Academy", services: ["Digital marketing course", "Design course"], copyFrom: "main" } })).id;
  const crm = (x) => post("/api/crm", { business, ...x }), voice = (action, x = {}) => crm({ op: "aivoice", action, ...x });
  const people = [["academy-admin", "Demo Academy Admin", "Business Admin"], ["academy-asha", "Asha Demo", "Sales"], ["academy-ravi", "Ravi Demo", "Sales"]];
  for (const [id, name, role] of people) {
    await crm({ op: "save", data: { id, kind: "member", name, email: id + "@example.invalid", role, enabled: true } });
    const given = (await post("/api/auth", { action: "temporary", id })).password;
    const send = (body, cookie = "") => fetch(origin + "/api/auth", { method: "POST", headers: { origin, "x-priority": "1", "content-type": "application/json", cookie }, body: JSON.stringify(body) });
    const signed = await send({ action: "login", email: id + "@example.invalid", password: given });
    await send({ action: "password", current: given, password }, signed.headers.get("set-cookie").split(";")[0]);
  }
  const { id } = await voice("agent_save", { data: { name: "Course guide", config: defaultAgentConfig("Demo Academy") } });
  await voice("agent_publish", { id, rev: (await voice("agent_get", { id })).agent.rev });
  const campaign = (await voice("campaign_save", { data: { name: "Course enquiries (practice)", agent: id, mode: "simulation", config: { retries: 0 } } })).id;
  await voice("campaign_demo", { id: campaign });
  await voice("campaign_action", { id: campaign, rev: (await voice("campaign_get", { id: campaign })).campaign.rev, do: "start" });
}
if (folder) writeFileSync(join(folder, "key"), storage.CHANNEL_KEY);
}
console.log(`Demo ready at ${origin}\nSign in with ${email} / ${password}. ${folder ? "Everything is kept in " + folder + "." : "Everything is deleted when this stops."}`);
