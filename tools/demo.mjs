// A throwaway CRM for trying AI Voice: in-memory database and files, fictional data, no external services.
//   node tools/demo.mjs            -> http://localhost:4390
import { randomBytes } from "node:crypto";
import { PGlite } from "@electric-sql/pglite";
import { openStorage } from "../server/storage.mjs";
import { accounts } from "../server/accounts.mjs";
import { webServer } from "../server/http.mjs";
import { STUDIO_CONFIG_ID, normalizeStudioConfig } from "../app/config-studio.mjs";
import { defaultAgentConfig } from "../app/voice-config.mjs";

const port = Number(process.env.DEMO_PORT || 4390), origin = "http://localhost:" + port;
const pg = new PGlite();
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
storage.CHANNEL_KEY = randomBytes(32).toString("base64");
const auth = accounts(storage, { business: "Demo Interiors", workflows: [] });
const server = webServer({ storage, auth, origin, dedicated: true });
await new Promise((ok) => server.listen(port, "127.0.0.1", ok));

let cookie = "";
const post = async (path, body) => {
  const r = await fetch(origin + path, { method: "POST", headers: { origin, "x-priority": "1", "content-type": "application/json", cookie }, body: JSON.stringify(body) });
  cookie = r.headers.getSetCookie()[0]?.split(";")[0] || cookie;
  const data = await r.json();
  if (!r.ok) throw Error(data.error);
  return data;
};
const email = "owner@example.invalid", password = "demo-password-123";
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
}
console.log(`Demo ready at ${origin}\nSign in with ${email} / ${password}. Everything is deleted when this stops.`);
