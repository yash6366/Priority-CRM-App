import { readFile } from "node:fs/promises";
import { join } from "node:path";

// Development uses the configured Neon branch. External integrations remain blocked.
const i = process.argv.indexOf("--port");
const port = i >= 0 ? process.argv[i + 1] : process.env.PORT || "4173";
process.argv.splice(2);
process.env.PORT = port;
process.env.CRM_ORIGIN = process.env.CRM_ORIGIN || "http://127.0.0.1:" + port;
process.env.CRM_EXTERNAL = "disabled";
if (!process.env.CHANNEL_KEY) {
  const keyPath = join(process.cwd(), ".dev-data", "channel.key");
  try {
    process.env.CHANNEL_KEY = (await readFile(keyPath, "utf8")).trim();
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
}
await import("./build.mjs");
await import("../dist/server.mjs");
