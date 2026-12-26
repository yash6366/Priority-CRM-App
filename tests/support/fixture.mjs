// Shared isolated backend for tests: embedded PostgreSQL (PGlite), production migrations,
// real auth/session/HTTP handlers. No Neon, no external services, synthetic data only.
import { once } from "node:events";
import { randomBytes } from "node:crypto";
import http from "node:http";
import { PGlite } from "@electric-sql/pglite";
import { openStorage } from "../../server/storage.mjs";
import { accounts } from "../../server/accounts.mjs";
import { webServer } from "../../server/http.mjs";

export async function backend(t, { external = false, dedicated = false, voiceEngine = null } = {}) {
  const pg = new PGlite();
  await pg.waitReady;
  const query = async (input, params = []) => {
    const { text, values } = typeof input === "string" ? { text: input, values: params } : input;
    const r = await pg.query(text, values);
    return { rows: r.rows, rowCount: r.affectedRows ?? r.rows.length };
  };
  const pool = { query, connect: async () => ({ query, release() {} }), end: () => pg.close() };
  const storage = await openStorage({ poolOverride: pool });
  storage.CHANNEL_KEY = randomBytes(32).toString("base64");
  const auth = accounts(storage, { business: "QA business", workflows: [] });
  const origin = "https://crm.test";
  const server = webServer({ storage, auth, origin, external, dedicated, voiceEngine });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(async () => { server.closeAllConnections(); await new Promise((r) => server.close(r)); await storage.close(); });
  const port = server.address().port;
  const client = (cookie = "") => {
    const self = {
      cookie,
      request: (path, body) => new Promise((resolve, reject) => {
        const req = http.request({ hostname: "127.0.0.1", port, path, method: "POST", headers: { host: "crm.test", origin, "x-priority": "1", cookie: self.cookie, "content-type": "application/json" } }, async (res) => {
          const chunks = []; for await (const x of res) chunks.push(x);
          if (res.headers["set-cookie"]) self.cookie = res.headers["set-cookie"][0].split(";")[0];
          const raw = Buffer.concat(chunks).toString();
          resolve({ code: res.statusCode, body: res.headers["content-type"]?.startsWith("application/json") ? JSON.parse(raw) : raw });
        });
        req.on("error", reject); req.end(JSON.stringify(body));
      }),
      voice: async (action, x = {}) => self.request("/api/crm", { op: "aivoice", action, ...x }),
      crm: (x) => self.request("/api/crm", x),
      auth: (x) => self.request("/api/auth", x),
    };
    return self;
  };
  const owner = client();
  const setup = await owner.auth({ action: "setup", name: "QA business", owner: "Test owner", email: "owner@example.invalid", services: ["Repairs"], password: "owner-password-123" });
  if (setup.code !== 200) throw Error(JSON.stringify(setup.body));
  /** Creates an enabled member, gives a temporary password and sets the own one; returns a signed-in client. */
  const staff = async (id, extra = {}) => {
    const m = await owner.crm({ op: "save", data: { id, kind: "member", name: id, email: id + "@example.invalid", role: "Sales", enabled: true, ...extra } });
    if (m.code !== 200) throw Error(JSON.stringify(m.body));
    const given = await owner.auth({ action: "temporary", id });
    const c = client();
    for (const x of [{ action: "login", email: id + "@example.invalid", password: given.body.password }, { action: "password", current: given.body.password, password: id + "-password-123" }]) {
      const a = await c.auth(x);
      if (a.code !== 200) throw Error(JSON.stringify(a.body));
    }
    c.member = m.body.saved[0];
    return c;
  };
  const env = () => server.environment();
  return { owner, staff, client, storage, env, port, server };
}
export const lead = (id, owner, phone) => ({ kind: "lead", id, name: "Lead " + id, phone, service: "Repairs", channel: "Other", stage: "New", owner, value: 0, permission: "Unknown" });
