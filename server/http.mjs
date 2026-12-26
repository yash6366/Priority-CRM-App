import http from "node:http";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { handle } from "./handler.mjs";
import { liveQuery } from "./businesses.mjs";
import { check } from "./meta.mjs";
import { MAX } from "./agent.mjs";
import { handleHook } from "./aivoice/hooks.mjs";
import { handleMedia } from "./aivoice/media.mjs";
import { handleSession } from "./aivoice/sessions.mjs";
import { tick } from "./aivoice/calls.mjs";
import { runJobs } from "./jobs.mjs";
import { repairStates } from "./call-analysis.mjs";
import { createRealtime, rawSql } from "@neon/realtime/server";
const staticDir = fileURLToPath(new URL("../dist/static/", import.meta.url));
const files = new Map(
  Object.entries({
    "/index.html": "text/html; charset=utf-8",
    "/ui.js": "text/javascript; charset=utf-8",
    "/ui.css": "text/css",
    "/microphone.js": "text/javascript; charset=utf-8",
    "/manifest.webmanifest": "application/manifest+json",
    "/service-worker.js": "text/javascript; charset=utf-8",
    "/Inter.woff2": "font/woff2",
    "/Inter-OFL.txt": "text/plain",
    "/app-192.png": "image/png",
    "/app-512.png": "image/png",
    "/logo.png": "image/png",
    "/whatsapp-receiver.mjs": "text/plain",
  }),
);
const localOps = [
  "start",
  "load",
  "android_sync",
  "save",
  "batch",
  "studio",
  "live",
  "remove",
  "disconnect",
  "export",
  "access",
  "notifications",
  "config_export",
  "config_import",
  "import_history",
  "automation_history",
  "backup",
  "ai",
  "leads",
  "businesses",
  "call",
  // The voice service applies its own external-service checks to every provider.
  "aivoice",
];
const localCalls = [
  "read",
  "audio",
  "download",
  "erase",
  "text",
  "upload",
  "approve",
  // Own services only; none of these sends anything outside.
  "history",
  "overview",
  "part",
  "parts",
  "assemble",
  "process",
  "item",
  "to_lead",
];
async function body(req, max) {
  const chunks = [];
  let n = 0;
  for await (const chunk of req) {
    n += chunk.length;
    check(n <= max, "Upload is too large.");
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}
export function webServer({
  storage,
  auth,
  origin,
  external = false,
  aiKey,
  aiGateway = null,
  localAI = null,
  voiceEngine = null, // {url, token} of the private speech worker
  dedicated = false, // A long-running process: can hold live audio connections open.
}) {
  const secure = origin.startsWith("https://");
  const cookie = secure ? "__Host-crm" : "crm";
  const realtimeUrl = process.env.NEON_REALTIME_URL || "";
  const realtimeSecret = process.env.NEON_REALTIME_SECRET || "";
  check(
    Boolean(realtimeUrl) === Boolean(realtimeSecret),
    "Set both Neon Realtime URL and secret.",
  );
  const realtime = realtimeSecret
    ? createRealtime({
        secret: realtimeSecret,
        db: decodeURIComponent(new URL(process.env.DATABASE_URL).pathname.slice(1)),
      })
    : null;
  const gatewayEnabled = aiGateway?.enabled === true;
  const gatewayAvailable =
    gatewayEnabled && !!(aiGateway?.baseUrl && aiGateway?.token);
  const realtimeConnectSources = realtimeUrl
    ? (() => {
        const url = new URL(realtimeUrl);
        const sources = [url.origin];
        if (url.protocol === "https:") sources.push("wss://" + url.host);
        if (url.protocol === "wss:") sources.push("https://" + url.host);
        return " " + sources.join(" ");
      })()
    : "";
  const limits = new Map();
  let working = 0;
  const environment = async () => ({
    DB: storage.DB,
    BUCKET: storage.BUCKET,
    CRM_OWNER_EMAIL: (await auth.host())?.email,
    CHANNEL_KEY: storage.CHANNEL_KEY,
    OPENAI_API_KEY: external ? aiKey : undefined,
    NEON_AI_GATEWAY_BASE_URL: gatewayAvailable ? aiGateway?.baseUrl : undefined,
    NEON_AI_GATEWAY_TOKEN: gatewayAvailable ? aiGateway?.token : undefined,
    NEON_AI_GATEWAY_MODEL: process.env.NEON_AI_GATEWAY_MODEL,
    LOCAL_AI: localAI,
    VOICE_ENGINE: dedicated ? voiceEngine : null,
    REALTIME_AVAILABLE: !!realtime,
    TRANSACTION: storage.transaction,
    RATE_LIMIT: storage.consumeRateLimit,
    EXTERNAL: external,
    PUBLIC_ORIGIN: secure ? origin : "",
    MEDIA_AVAILABLE: dedicated,
    JOB_SECRET: process.env.CRM_JOB_SECRET || "",
  });
  const tokenOf = (req) =>
    (req.headers.cookie || "")
      .split(";")
      .map((s) => s.trim())
      .find((s) => s.startsWith(cookie + "="))
      ?.slice(cookie.length + 1) || "";
  const sourceOf = (req) =>
    process.env.VERCEL === "1" || process.env.CRM_TRUST_PROXY_HEADERS === "enabled"
      ? req.headers["x-real-ip"] || req.headers["x-forwarded-for"]?.split(",").at(-1).trim() || req.socket?.remoteAddress || "unknown"
      : req.socket?.remoteAddress || "unknown";
  function limit(source) {
    const now = Date.now();
    for (const [k, x] of limits) if (x.until < now) limits.delete(k);
    const x = limits.get(source) ?? { count: 0, until: now + 60000 };
    limits.set(source, x);
    return ++x.count <= 25 && working < 4;
  }
  const server = http.createServer(
    { requestTimeout: 90000, headersTimeout: 15000 },
    async (req, res) => {
      let path = "";
      const headers = {
        "Cache-Control": "no-store",
        "Cross-Origin-Resource-Policy": "same-origin",
        "X-Content-Type-Options": "nosniff",
        "Referrer-Policy": "no-referrer",
        "X-Frame-Options": "DENY",
        "Permissions-Policy": "microphone=(self),camera=(),geolocation=()",
        "Content-Security-Policy":
          "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; media-src 'self' blob:; connect-src 'self'" +
          realtimeConnectSources +
          "; object-src 'none'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
      };
      const send = (code, data, type = "application/json; charset=utf-8", extra = {}) => {
        if (res.destroyed || res.writableEnded) return;
        res.writeHead(code, { ...headers, ...extra, "Content-Type": type });
        res.end(
          type.startsWith("application/json") ? JSON.stringify(data) : data,
        );
      };
      const fail = (code, error, reason) => send(code, { error, ...(reason ? { code: reason } : {}) });
      try {
        // For supervisors, which ask by address and not by name. Says only whether the CRM can work.
        if (req.method === "GET" && ["/api/health/live", "/api/health/ready"].includes(req.url)) {
          if (req.url.endsWith("live")) return send(200, { ok: true });
          const ready = await Promise.race([storage.DB.prepare("SELECT 1 AS ok").first().then(() => true, () => false), new Promise((r) => setTimeout(r, 3000, false).unref())]);
          return send(ready ? 200 : 503, { ok: ready });
        }
        if (req.headers.host !== new URL(origin).host)
          return fail(403, "Use the configured CRM address.");
        const { pathname, searchParams: q } = new URL(req.url, origin);
        path = pathname;
        const file = path === "/" ? "/index.html" : path;
        if (["GET", "HEAD"].includes(req.method) && files.has(file)) {
          if (file === "/whatsapp-receiver.mjs")
            headers["Content-Disposition"] =
              'attachment; filename="whatsapp-receiver.mjs"';
          return send(
            200,
            await readFile(join(staticDir, file)),
            files.get(file),
          );
        }
        if (req.method === "GET" && path === "/api/branding") {
          const row = await storage.DB.prepare("SELECT data FROM records WHERE id='priority_studio_config'").first();
          const b = row ? JSON.parse(row.data)?.config?.branding : null;
          return send(200, {
            companyName: b?.companyName || "Priority Ads Agency",
            appName: b?.appName || "Priority CRM",
            accent: b?.accent || "#057861",
            secondaryColor: b?.secondaryColor || "#3755bc",
            logoUrl: b?.logoUrl || "",
            faviconUrl: b?.faviconUrl || "",
            loginTagline: b?.loginTagline || "Customer relationships, calls, and workflows in one workspace.",
            themeDefault: b?.themeDefault === "dark" ? "dark" : "light",
          });
        }
        if (path.startsWith("/api/hooks/")) {
          // Provider callbacks have no session or browser origin; the hook authenticates each one itself.
          if (!["GET", "POST"].includes(req.method)) return fail(405, "Not allowed.");
          const r = await handleHook(await environment(), {
            method: req.method,
            path,
            url: origin + req.url,
            headers: req.headers,
            raw: await body(req, 65536),
            source: sourceOf(req),
          });
          return send(r.code, r.body, r.type);
        }
        if (
          req.method !== "POST" ||
          !["/api/auth", "/api/crm", "/api/voice", "/api/aivoice"].includes(path)
        )
          return fail(404, "Not found.");
        if (req.headers.origin !== origin || req.headers["x-priority"] !== "1")
          return fail(403, "Reload this CRM at its configured address.");
        const token =
          (req.headers.cookie || "")
            .split(";")
            .map((s) => s.trim())
            .find((s) => s.startsWith(cookie + "="))
            ?.slice(cookie.length + 1) || "";
        const actor = await auth.principal(token);
        if (!actor && path !== "/api/auth") return fail(401, "Sign in again.");
        const upload =
          ["/api/voice", "/api/aivoice"].includes(path) &&
          req.headers["content-type"] === "application/octet-stream";
        const limitSize = upload
          ? MAX
          : path === "/api/auth"
            ? 16000
            : 1000000;
        if (Number(req.headers["content-length"]) > limitSize)
          return fail(413, "Input exceeds the size limit.");
        if (
          !upload &&
          !/^application\/json(;|$)/.test(req.headers["content-type"] || "")
        )
          return fail(415, "Expected JSON.");
        const raw = await body(req, limitSize);
        const x = upload && path === "/api/aivoice"
          ? {
              action: q.get("action"),
              id: q.get("id") || undefined,
              workspace: q.get("workspace") || undefined,
              confirmed: req.headers["x-confirmed"] === "yes",
              business: q.get("business") || undefined,
              name: String(q.get("name") || "").slice(0, 200),
              bytes: raw,
            }
          : upload
          ? {
              action: q.has("part") ? "part" : "upload",
              ...(q.has("part") ? { sha: q.get("sha"), part: Number(q.get("part")) } : {}),
              source: q.get("source") || undefined,
              match: q.get("match") || undefined,
              agreedAt: Number(q.get("agreed")) || undefined,
              business: q.get("business") || undefined,
              id: q.get("call"),
              version: Number(q.get("v")),
              consent: req.headers["x-confirmed"] === "yes",
              name: "recording." + q.get("ext"),
              bytes: raw,
            }
          : JSON.parse(raw.toString("utf8"));
        check(
          x && typeof x === "object" && !Array.isArray(x),
          "Invalid input.",
        );
        if (path === "/api/auth") {
          const expensive = ["setup", "login", "password"].includes(
            x.action,
          );
          const source = sourceOf(req);
          if (expensive) {
            const sharedAllowed = storage.consumeRateLimit
              ? await storage.consumeRateLimit(source, 25, 60000)
              : limit(source);
            if (!sharedAllowed || working >= 4)
              return fail(429, "Please wait a minute before trying again.");
            // Guessing one person's password from many addresses is limited as well.
            if (x.action === "login" && storage.consumeRateLimit && !(await storage.consumeRateLimit("login:" + String(x.email || "").trim().toLowerCase().slice(0, 220), 10, 900000)))
              return fail(429, "Too many attempts for this account. Wait 15 minutes, or ask your admin for a new temporary password.");
          }
          // An admin is signed in already and is not counted as a stranger who guesses, but the work is the same.
          const heavy = expensive || x.action === "temporary";
          if (heavy && !expensive && working >= 4) return fail(429, "Please wait a moment and try again.");
          if (heavy) working++;
          try {
            const result = await auth.execute(x, token);
            if ("token" in result) {
              headers["Set-Cookie"] =
                cookie +
                "=" +
                (result.token || "") +
                "; HttpOnly; Path=/; SameSite=Strict; Max-Age=" +
                (result.token ? 43200 : 0) +
                (secure ? "; Secure" : "");
              delete result.token;
            }
            return send(200, {
              ...result,
              external,
              localAI: !!localAI,
              cloudAI:
                (!!aiKey ||
                  gatewayAvailable) &&
                (external || gatewayAvailable),
              cloudTranscribe: external && !!aiKey,
              aiGateway: gatewayAvailable,
              maxAudioBytes: MAX,
            });
          } finally {
            if (heavy) working--;
          }
        }
        if (!(await auth.principal(token))) return fail(401, "Sign in again.");
        if (x.op === "live") {
          check(realtime, "Neon Realtime is not configured on this server.");
          // The sealed live query is unfiltered, so only employees with full read access may use it.
          const { access, business } = await handle(
            await environment(),
            actor,
            { op: "access", business: x.business },
          );
          check(
            access.scope === "all" &&
              Object.values(access.modules).every((m) => m.read),
            "Live updates are not available for restricted access. Refresh to see changes.",
          );
          const query = rawSql(liveQuery(business, actor.owner));
          return send(200, {
            ...(await realtime.seal({ query })),
            url: realtimeUrl,
          });
        }
        if (path === "/api/voice") x.op = "voice";
        else if (path === "/api/aivoice") x.op = "aivoice";
        else check(x.op !== "voice", "Use call settings.");
        check(
          external ||
            (x.op === "voice"
              ? (localCalls.includes(x.action) ||
                (localAI &&
                  ["localTranscribe", "localAnalyse"].includes(x.action)) ||
                (gatewayAvailable && x.action === "analyse"))
              : localOps.includes(x.op)),
          "External services are disabled on this installation.",
        );
        const result = await handle(
          await environment(),
          actor,
          x,
        );
        if (result.stream) return send(200, result.stream, result.type, { ...(result.filename ? { "Content-Disposition": `attachment; filename="${result.filename}"` } : {}), ...(result.size ? { "X-Audio-Size": String(result.size) } : {}) });
        send(200, result);
      } catch (e) {
        if (e.safe) return fail(400, e.message, e.code);
        if (e.name === "ZodError") {
          if (e.issues?.some((issue) => issue.path.includes("email")))
            return fail(400, "Enter a valid email address.");
          return fail(400, "Check the form fields and try again.");
        }
        if (e.name === "SyntaxError")
          return fail(400, "Check the form fields and try again.");
        console.error("Request error", {
          code: e.code || "",
          name: e.name || "Error",
          message: e.message || "Unknown request error",
          // Webhook and media addresses contain private keys.
          path: /^\/api\/(hooks|media)\//.test(path) ? path.split("/").slice(0, 4).join("/") : path,
        });
        fail(
          500,
          "Request interrupted. Refresh to check the result before retrying.",
        );
      }
    },
  );
  if (dedicated)
    server.on("upgrade", async (req, socket, head) => {
      socket.on("error", () => socket.destroy());
      try {
        if (req.headers.host !== new URL(origin).host || !req.url.startsWith("/api/media/")) return socket.destroy();
        if (req.url === "/api/media/session") {
          // Browsers send cookies with any WebSocket, so the page's own address is checked as well.
          const actor = req.headers.origin === origin ? await auth.principal(tokenOf(req)) : null;
          if (!actor) return socket.end("HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n");
          return await handleSession(await environment(), actor, req, socket, head);
        }
        await handleMedia(await environment(), req, socket, head);
      } catch (e) {
        console.error("Media connection failed", { name: e.name, message: e.message });
        socket.destroy();
      }
    });
  /** Runs due voice work once. The dedicated server calls this on a timer. */
  server.environment = environment;
  server.runVoiceJobs = async () => tick(await environment());
  /** Writes down and reads through recordings. Slow, so it has a timer of its own. Only where the voice engine is. */
  server.runRecordings = async () => {
    const env = await environment();
    if (!env.VOICE_ENGINE) return 0;
    const done = await runJobs(env, { slow: true, limit: 1 });
    await repairStates(env, Date.now());
    return done.length;
  };
  return server;
}
