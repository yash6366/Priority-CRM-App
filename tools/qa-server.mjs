// Local QA backend for device testing. NOT for production.
//
// Runs the production HTTP handler, auth and migrations over HTTPS against an in-memory embedded
// PostgreSQL (PGlite) seeded with synthetic data, so an emulator can exercise the real API at
// https://10.0.2.2:8443 without touching Neon or production data. A control API bound to 127.0.0.1
// plays the "web user" and can expire or revoke sessions.
//
//   node tools/qa-server.mjs <qa-dir>     (qa-dir receives the throwaway CA for the QA APK)
//   A real phone on a USB cable: PRIORITY_QA_HOST=127.0.0.1, its own qa-dir, and "adb reverse tcp:8443 tcp:8443".
import https from "node:https";
import http from "node:http";
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { join, resolve as resolvePath } from "node:path";
import { randomBytes } from "node:crypto";
import { PGlite } from "@electric-sql/pglite";
import { openStorage } from "../server/storage.mjs";
import { accounts } from "../server/accounts.mjs";
import { webServer } from "../server/http.mjs";
import { runQueue } from "../server/aivoice/calls.mjs";
import { agentConfig } from "../tests/support/voice.mjs";

const dir = resolvePath(process.argv[2] || "android/build/qa");
const useTls = process.env.PRIORITY_QA_HTTP !== "1";
const host = process.env.PRIORITY_QA_HOST || (useTls ? "10.0.2.2" : "127.0.0.1");
const port = Number(process.env.PRIORITY_QA_PORT || 8443);
const origin = `${useTls ? "https" : "http"}://${host}:${port}`;
mkdirSync(join(dir, "res/raw"), { recursive: true });
mkdirSync(join(dir, "res/xml"), { recursive: true });

// Throwaway CA + server certificate for the emulator's host alias.
if (useTls && !existsSync(join(dir, "server.key"))) {
  // Own minimal config: a host-wide OPENSSL_CONF may point at an unrelated install.
  writeFileSync(join(dir, "openssl.cnf"), "[req]\ndistinguished_name=dn\n[dn]\n");
  const o = (args) => execFileSync("openssl", args, { cwd: dir, stdio: "pipe", env: { ...process.env, OPENSSL_CONF: join(dir, "openssl.cnf") } });
  o(["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "30", "-subj", "/CN=Priority CRM QA CA", "-keyout", "ca.key", "-out", "ca.pem",
     "-addext", "basicConstraints=critical,CA:TRUE", "-addext", "keyUsage=critical,keyCertSign,cRLSign"]);
  o(["req", "-newkey", "rsa:2048", "-nodes", "-subj", "/CN=" + host, "-keyout", "server.key", "-out", "server.csr"]);
  writeFileSync(join(dir, "ext.cnf"), `subjectAltName=IP:${host},IP:127.0.0.1\nbasicConstraints=CA:FALSE\nextendedKeyUsage=serverAuth\n`);
  o(["x509", "-req", "-in", "server.csr", "-CA", "ca.pem", "-CAkey", "ca.key", "-CAcreateserial", "-days", "30", "-out", "server.pem", "-extfile", "ext.cnf"]);
}
if (useTls) {
  writeFileSync(join(dir, "res/raw/qa_ca.pem"), readFileSync(join(dir, "ca.pem")));
  writeFileSync(join(dir, "res/xml/qa_network.xml"), `<?xml version="1.0" encoding="utf-8"?>
<network-security-config>
  <base-config cleartextTrafficPermitted="false"><trust-anchors><certificates src="system"/></trust-anchors></base-config>
  <domain-config cleartextTrafficPermitted="false"><domain includeSubdomains="false">${host}</domain>
    <trust-anchors><certificates src="@raw/qa_ca"/></trust-anchors></domain-config>
</network-security-config>
`);
  writeFileSync(join(dir, "AndroidManifest.xml"), `<manifest xmlns:android="http://schemas.android.com/apk/res/android">
  <application android:networkSecurityConfig="@xml/qa_network"/>
</manifest>
`);
}

const pg = new PGlite();
await pg.waitReady;
const query = async (input, params = []) => {
  const { text, values } = typeof input === "string" ? { text: input, values: params } : input;
  const r = await pg.query(text, values);
  return { rows: r.rows, rowCount: r.affectedRows ?? r.rows.length };
};
const storage = await openStorage({ poolOverride: { query, connect: async () => ({ query, release() {} }), end: () => pg.close() } });
storage.CHANNEL_KEY = randomBytes(32).toString("base64");
const auth = accounts(storage, { business: "QA Interiors (synthetic)", workflows: [] });
// Optional: a voice engine of this computer, to write down practice recordings.
const voiceEngine = process.env.PRIORITY_QA_ENGINE ? { url: process.env.PRIORITY_QA_ENGINE, token: process.env.PRIORITY_QA_ENGINE_TOKEN } : undefined;
const app = webServer({ storage, auth, origin, external: false, dedicated: !!voiceEngine, voiceEngine });
if (voiceEngine) setInterval(() => app.runRecordings().catch((e) => console.error("recordings", e.message)), 5000).unref();
const handler = app.listeners("request")[0];
const server = useTls
  ? https.createServer({ key: readFileSync(join(dir, "server.key")), cert: readFileSync(join(dir, "server.pem")) }, handler)
  : http.createServer(handler);
await new Promise((r) => server.listen(port, "0.0.0.0", r));

// In-process "web" client: identical requests to the browser's (Origin, X-Priority, cookie).
const client = () => {
  const self = { cookie: "" };
  self.call = (path, body) => new Promise((resolve, reject) => {
    const transport = useTls ? https : http;
    const req = transport.request({ hostname: "127.0.0.1", port, path, method: "POST", ...(useTls ? { ca: readFileSync(join(dir, "ca.pem")), servername: host } : {}),
      headers: { host: `${host}:${port}`, origin, "x-priority": "1", cookie: self.cookie, "content-type": "application/json" } }, async (res) => {
      const chunks = []; for await (const c of res) chunks.push(c);
      if (res.headers["set-cookie"]) self.cookie = res.headers["set-cookie"][0].split(";")[0];
      resolve({ code: res.statusCode, body: JSON.parse(Buffer.concat(chunks).toString() || "{}") });
    });
    req.on("error", reject); req.end(JSON.stringify(body));
  });
  self.crm = (x) => self.call("/api/crm", x);
  return self;
};
const ok = (r) => { if (r.code !== 200) throw Error(JSON.stringify(r.body)); return r.body; };
const owner = client();
const PASS = { owner: "qa-owner-pass-2026", own: "qa-own-pass-2026", all: "qa-all-pass-2026" };
ok(await owner.call("/api/auth", { action: "setup", name: "QA Interiors (synthetic)", owner: "QA Owner", email: "owner@qa.invalid", services: ["Kitchen", "Wardrobe", "Repairs"], password: PASS.owner }));
const member = async (id, name, access) => {
  ok(await owner.crm({ op: "save", data: { id, kind: "member", name, email: id + "@qa.invalid", role: "Sales", enabled: true, ...(access ? { access } : {}) } }));
  const given = ok(await owner.call("/api/auth", { action: "temporary", id })).password;
  const c = client();
  ok(await c.call("/api/auth", { action: "login", email: id + "@qa.invalid", password: given }));
  ok(await c.call("/api/auth", { action: "password", current: given, password: id === "riya" ? PASS.own : PASS.all }));
  return c;
};
const riya = await member("riya", "Riya (own records)", { scope: "own", modules: { calls: { create: true, read: true, edit: true, delete: false, export: false, download: false, listen: true, transcript: true, aiReview: true } } });
const arjun = await member("arjun", "Arjun (all records)");
const day = 86400000, now = Date.now();
const leads = [
  ["l-anita", "Anita Rao", "9876501001", "Kitchen", "Qualified", "riya", "Bengaluru", 180000],
  ["l-vikram", "Vikram Shah", "9876501002", "Wardrobe", "New", "riya", "Mysuru", 65000],
  ["l-meera", "Meera Iyer", "9876501003", "Repairs", "Contacted", "arjun", "Chennai", 12000],
  ["l-farhan", "Farhan Ali", "9876501004", "Kitchen", "Proposal", "me", "Hyderabad", 240000],
  ["l-lakshmi", "Lakshmi N", "9876501005", "Wardrobe", "Won", "arjun", "Pune", 90000],
];
for (const [id, name, phone, service, stage, o, city, value] of leads)
  ok(await owner.crm({ op: "save", data: { kind: "lead", id, name, phone, service, stage, owner: o, city, value, channel: "Other", permission: "Unknown", company: "", email: "", tags: "" } }));
// Synthetic inbox: inbound channel sync is the only writer of "msg" records, so seed them directly (no live accounts are connected).
ok(await owner.crm({ op: "save", data: { kind: "lead", id: "l-sana", name: "Sana Kapoor", phone: "9876501006", service: "Kitchen", stage: "New", owner: "riya", city: "Bengaluru", value: 50000, channel: "WhatsApp", permission: "Opted in", company: "", email: "", tags: "" } }));
for (const [id, lead, dir, body, ago] of [
  ["m-1", "l-sana", "in", "Hi, do you do modular kitchens in Whitefield?", 50],
  ["m-2", "l-sana", "out", "Yes we do. Can we schedule a site visit?", 40],
  ["m-3", "l-sana", "in", "Saturday morning works for me.", 5],
  ["m-4", "l-meera", "in", "Is the technician coming today?", 30],
])
  await query("INSERT INTO records(id,kind,data,updated) VALUES($1,$2,$3,$4)", [id, "msg", JSON.stringify({ id, kind: "msg", lead, body, dir, mid: id, created: now - ago * 60000 }), now]);
for (const [id, title, due, lead, o] of [["t-1", "Share kitchen quote", now - 2 * 3600000, "l-anita", "riya"], ["t-2", "Site measurement", now + 3 * 3600000, "l-vikram", "riya"], ["t-3", "Follow up on repair", now + 2 * day, "l-meera", "arjun"], ["t-4", "Contract signature", now + day, "l-farhan", "me"]])
  ok(await owner.crm({ op: "save", data: { kind: "task", id, title, due, done: false, lead, owner: o } }));
ok(await riya.crm({ op: "save", data: { kind: "note", id: "n-1", lead: "l-anita", body: "Prefers matte finish; budget flexible." } }));
ok(await riya.crm({ op: "save", data: { kind: "call", id: "c-1", lead: "l-anita", outcome: "Connected", note: "Discussed layout options", minutes: 6, direction: "Outgoing" } }));
ok(await arjun.crm({ op: "save", data: { kind: "call", id: "c-2", lead: "l-meera", outcome: "Not answered", note: "", minutes: 0, direction: "Outgoing" } }));
const tpl = JSON.parse(readFileSync(new URL("../workflow-templates/04-repairs-service.json", import.meta.url), "utf8"));
ok(await owner.crm({ op: "studio", data: { id: "wf-repairs", kind: "workflow", config: tpl } }));
console.log("Workflow fields:", tpl.fields.map((f) => f.label + ":" + f.type).join(", "));

// A second business of the same owner. Riya works in both, with other customers and another role here.
const academy = ok(await owner.crm({ op: "businesses", action: "create", data: { name: "QA Academy (synthetic)", services: ["Data course", "Design course"] } })).id;
ok(await owner.crm({ op: "save", business: academy, data: { id: "riya-academy", kind: "member", name: "Riya (academy)", email: "riya@qa.invalid", role: "Manager", enabled: true } }));
for (const [id, name, phone, o] of [["a-kiran", "Kiran (academy)", "9876502001", "riya-academy"], ["a-noor", "Noor (academy)", "9876501001", "me"]])
  ok(await owner.crm({ op: "save", business: academy, data: { kind: "lead", id, name, phone, service: "Data course", stage: "New", owner: o, city: "Bengaluru", value: 0, channel: "Other", permission: "Unknown", company: "", email: "", tags: "" } }));

// Practice calls of the academy's AI agent, so that the phone has customers handed over by the AI. Nothing is dialled.
const voice = (action, x = {}) => owner.crm({ op: "aivoice", action, business: academy, ...x });
const practice = ok(await voice("agent_save", { data: { name: "Asha (practice)", config: agentConfig() } })).id;
ok(await voice("agent_publish", { id: practice, rev: ok(await voice("agent_get", { id: practice })).agent.rev }));
const campaign = ok(await voice("campaign_save", { data: { name: "Practice", agent: practice, mode: "simulation", config: { retries: 0 } } })).id;
ok(await voice("campaign_demo", { id: campaign }));
ok(await voice("campaign_action", { id: campaign, rev: ok(await voice("campaign_get", { id: campaign })).campaign.rev, do: "start" }));
for (let i = 0; i < 4; i++) await runQueue(await app.environment(), { workspace: academy, now: Date.now() + i * 1000 });

// Control API (127.0.0.1 only): web-side actions and session management for the device tests.
http.createServer(async (req, res) => {
  const chunks = []; for await (const c of req) chunks.push(c);
  const x = chunks.length ? JSON.parse(Buffer.concat(chunks).toString()) : {};
  const send = (code, body) => { res.writeHead(code, { "content-type": "application/json" }); res.end(JSON.stringify(body)); };
  try {
    const who = { owner, riya, arjun }[x.as || "owner"];
    if (req.url === "/crm") return send(200, await who.crm(x.body));
    if (req.url === "/record") return send(200, (await owner.crm({ op: "load" })).body.records.find((r) => r.id === x.id) || null);
    // Makes the 24 hours of a temporary password pass.
    if (req.url === "/lock") { await query("UPDATE accounts SET temporary_until=1 WHERE email=$1 AND temporary_until IS NOT NULL", [x.email]); return send(200, { ok: true }); }
    if (req.url === "/expire") { await query("UPDATE sessions SET expires=1 WHERE who=$1", [x.who]); return send(200, { ok: true }); }
    if (req.url === "/sessions") return send(200, (await query("SELECT who, count(*)::int AS n FROM sessions WHERE expires>$1 GROUP BY who", [Date.now()])).rows);
    if (req.url === "/actions") return send(200, (await owner.crm({ op: "load" })).body.actions);
    send(404, {});
  } catch (e) { send(500, { error: e.message }); }
}).listen(Number(process.env.PRIORITY_QA_CONTROL || 8444), "127.0.0.1");
console.log(`QA backend ready at ${origin} (control http://127.0.0.1:${process.env.PRIORITY_QA_CONTROL || 8444}). Synthetic accounts: owner@qa.invalid, riya@qa.invalid (own scope), arjun@qa.invalid (all).`);
writeFileSync(join(dir, "accounts.json"), JSON.stringify({ origin, owner: ["owner@qa.invalid", PASS.owner], riya: ["riya@qa.invalid", PASS.own], arjun: ["arjun@qa.invalid", PASS.all] }, null, 2));
