// Two fictional businesses side by side, each with its own admin and employees.
import { backend } from "./fixture.mjs";
import { leadSignature } from "../../server/aivoice/hooks.mjs";
import { agentConfig, enableVoice, ok } from "./voice.mjs";

/** The same sign-in, always working in one business. */
export function inBusiness(c, business) {
  const crm = (x) => c.request("/api/crm", { business, ...x });
  return { ...c, business, crm, voice: (action, x = {}) => crm({ op: "aivoice", action, ...x }), leads: (action, x = {}) => crm({ op: "leads", action, ...x }) };
}
export async function twoBusinesses(t, options) {
  const b = await backend(t, options), { owner } = b;
  await enableVoice(owner);
  const make = async (name, services) => ok(await owner.crm({ op: "businesses", action: "create", data: { name, services, copyFrom: "main" } })).id;
  const academy = await make("Test Academy", ["Digital marketing course", "Design course"]), bakery = await make("Test Bakery", ["Wedding cakes"]);
  /** Adds a membership. Signs the person in when `password` is new. */
  const join = async (business, id, role, extra = {}, by = inBusiness(owner, business)) => {
    const email = extra.email || id + "@example.invalid";
    ok(await by.crm({ op: "save", data: { id, kind: "member", name: id, email, role, enabled: true, ...extra } }));
    const given = ok(await by.auth({ action: "temporary", id })), c = b.client();
    ok(await c.auth({ action: "login", email, password: given.password }));
    ok(await c.auth({ action: "password", current: given.password, password: "password-" + email }));
    return inBusiness(c, business);
  };
  const agent = async (c, name, extra = {}) => {
    const { id } = ok(await c.voice("agent_save", { data: { name, config: agentConfig(extra) } }));
    ok(await c.voice("agent_publish", { id, rev: ok(await c.voice("agent_get", { id })).agent.rev }));
    return id;
  };
  /** A signed enquiry from a website form, as a real form server would send it. */
  const form = async (source, body) => {
    const at = Date.now(), raw = Buffer.from(JSON.stringify(body));
    const r = await fetchHook(b.port, new URL(source.address, "https://crm.test").pathname, raw, { "x-priority-timestamp": String(at), "x-priority-signature": leadSignature(source.signingKey, at, raw), "content-type": "application/json" });
    return r;
  };
  return { ...b, academy, bakery, join, agent, form, sql: async (q, ...a) => (await b.storage.DB.prepare(q).bind(...a).all()).results };
}
import http from "node:http";
const fetchHook = (port, path, raw, headers) =>
  new Promise((resolve, reject) => {
    const req = http.request({ hostname: "127.0.0.1", port, path, method: "POST", headers: { host: "crm.test", ...headers } }, async (res) => {
      const chunks = [];
      for await (const x of res) chunks.push(x);
      resolve({ code: res.statusCode, body: JSON.parse(Buffer.concat(chunks).toString() || "{}") });
    });
    req.on("error", reject);
    req.end(raw);
  });
