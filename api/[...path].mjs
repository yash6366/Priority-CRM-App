import { readFile } from "node:fs/promises";
import { starterSettings } from "../app/client-setup.mjs";
import { accounts } from "../server/accounts.mjs";
import { openStorage } from "../server/storage.mjs";
import { webServer } from "../server/http.mjs";

let runtimePromise;
const servers = new Map();

async function runtime() {
  if (!runtimePromise) {
    const pending = (async () => {
      const config = JSON.parse(
        await readFile(new URL("../client.json", import.meta.url), "utf8"),
      );
      const storage = await openStorage({
        max: Number(process.env.PG_POOL_MAX || 1),
      });
      const auth = accounts(storage, starterSettings(config));
      return {
        storage,
        auth,
      };
    })();
    runtimePromise = pending;
    try {
      return await pending;
    } catch (error) {
      if (runtimePromise === pending) runtimePromise = undefined;
      throw error;
    }
  }
  return runtimePromise;
}

export default async function handler(req, res) {
  try {
    const host = req.headers.host;
    if (typeof host !== "string" || !/^[a-z0-9.-]+(?::\d+)?$/i.test(host)) {
      res.writeHead(400, { "Content-Type": "application/json; charset=utf-8" });
      res.end(JSON.stringify({ error: "Invalid request host." }));
      return;
    }
    const origin = "https://" + host;
    let server = servers.get(origin);
    if (!server) {
      const { storage, auth } = await runtime();
      server = webServer({
        storage,
        auth,
        origin,
        external: process.env.CRM_EXTERNAL === "enabled",
        aiKey: process.env.OPENAI_API_KEY,
        aiGateway: {
          enabled: process.env.CRM_AI_GATEWAY === "enabled",
          baseUrl: process.env.NEON_AI_GATEWAY_BASE_URL,
          token: process.env.NEON_AI_GATEWAY_TOKEN,
        },
      });
      servers.set(origin, server);
    }
    const handleRequest = server.listeners("request")[0];
    await handleRequest(req, res);
  } catch (error) {
    console.error("Vercel function initialization failed", {
      code: error.code || "",
      name: error.name,
      message: error.message,
    });
    if (!res.headersSent && !res.writableEnded) {
      res.writeHead(500, { "Content-Type": "application/json; charset=utf-8" });
      res.end(JSON.stringify({ error: "Server initialization failed." }));
    }
  }
}
