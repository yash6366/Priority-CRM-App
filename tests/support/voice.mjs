// Shared steps for AI Voice tests. Fictional people, invented credentials, mocked providers.
import { createHmac } from "node:crypto";
import { STUDIO_CONFIG_ID, normalizeStudioConfig } from "../../app/config-studio.mjs";
import { defaultAgentConfig } from "../../app/voice-config.mjs";
export const ok = (r) => {
  if (r.code !== 200) throw Error(JSON.stringify(r.body));
  return r.body;
};
export async function enableVoice(owner) {
  const config = normalizeStudioConfig(null);
  config.modules.aivoice.enabled = true;
  ok(await owner.crm({ op: "studio", data: { id: STUDIO_CONFIG_ID, kind: "studio_config", config } }));
}
export const agentConfig = (extra = {}) => ({ ...defaultAgentConfig("Test Interiors"), languages: ["English"], defaultLanguage: "English", ...extra });
export async function publishedAgent(c, name = "Asha", extra = {}, workspace) {
  const { id } = ok(await c.voice("agent_save", { workspace, data: { name, config: agentConfig(extra) } }));
  const { agent } = ok(await c.voice("agent_get", { workspace, id }));
  ok(await c.voice("agent_publish", { workspace, id, rev: agent.rev }));
  return id;
}
export const lead = (id, phone, extra = {}) => ({ kind: "lead", id, name: "Lead " + id, phone, service: "Repairs", channel: "Other", stage: "New", owner: "me", value: 0, permission: "Unknown", ...extra });
export const consent = (c, id, kinds = ["call"], workspace) => c.voice("consent_grant", { workspace, lead: id, data: { kinds, source: "Website form", evidence: "Ticked the call-me box on the enquiry form" } });
/** 11:00 in India on the next Wednesday: inside every default calling window. */
export const workingTime = () => {
  const d = new Date(Date.now() + 86400000);
  while (d.getUTCDay() !== 3) d.setUTCDate(d.getUTCDate() + 1);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 5, 30);
};
export const wav = (seconds = 0.5, rate = 8000) => {
  const n = Math.floor(seconds * rate), b = Buffer.alloc(44 + n * 2);
  b.write("RIFF", 0); b.writeUInt32LE(36 + n * 2, 4); b.write("WAVEfmt ", 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write("data", 36); b.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(6000 * Math.sin(i / 3)), 44 + i * 2);
  return b;
};
export const hmac = (algorithm, key, data, encoding) => createHmac(algorithm, key).update(data).digest(encoding);
