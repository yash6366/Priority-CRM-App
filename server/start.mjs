import { localConfig } from "./local-ai.mjs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { starterSettings } from "../app/client-setup.mjs";
import { readFileSync } from "node:fs";
import { openStorage } from "./storage.mjs";
import { accounts } from "./accounts.mjs";
import { webServer } from "./http.mjs";
import { engineConfig } from "./aivoice/net.mjs";
import { backup, backupVersion, restore } from "./backup.mjs";
process.umask(0o077);
const base = fileURLToPath(new URL("../", import.meta.url));
const cmd = process.argv[2] || "start";
const settings = starterSettings(
  JSON.parse(readFileSync(join(base, "client.json"), "utf8")),
);
// A backup leaves the tables alone, so it can be made before an update. A restore first builds the tables of the version
// that made the file; the next normal start then updates them.
const storage = await openStorage({ upgrade: cmd === "backup" ? false : cmd === "restore" && process.argv[3] ? await backupVersion(process.argv[3], process.env.BACKUP_PASSWORD || "").catch((e) => { console.error(e.message); process.exit(1); }) : true }),
  auth = accounts(storage, settings);
if (cmd === "recover") {
  const { password } = await auth.recover();
  console.log("Temporary password of the Super Admin: " + password + "\nSet your own within 24 hours after signing in, or the account locks.");
  await storage.close();
} else if (cmd === "start") {
  const port = Number(process.env.PORT || 4310);
  const host = process.env.CRM_BIND || "127.0.0.1";
  const uri = new URL(process.env.CRM_ORIGIN || "http://127.0.0.1:" + port);
  if (
    uri.href !== uri.origin + "/" ||
    !(
      uri.protocol === "https:" ||
      (uri.protocol === "http:" &&
        ["localhost", "127.0.0.1"].includes(uri.hostname))
    )
  )
    throw Error(
      "Set CRM_ORIGIN to the exact HTTPS origin or local loopback address.",
    );
  const server = webServer({
    storage,
    auth,
    origin: uri.origin,
    external: process.env.CRM_EXTERNAL === "enabled",
    aiKey: process.env.OPENAI_API_KEY,
    aiGateway: {
      enabled: process.env.CRM_AI_GATEWAY === "enabled",
      baseUrl: process.env.NEON_AI_GATEWAY_BASE_URL,
      token: process.env.NEON_AI_GATEWAY_TOKEN,
    },
    localAI: localConfig(),
    voiceEngine: engineConfig(),
    dedicated: true,
  });
  // Queued calls, reconciliation and retention. One pass at a time; other processes are kept apart by row locks.
  let running = false;
  const jobs = setInterval(async () => {
    if (running) return;
    running = true;
    try {
      await server.runVoiceJobs();
    } catch (error) {
      console.error("Voice jobs failed", { code: error.code || "", name: error.name, message: error.message });
    } finally {
      running = false;
    }
  }, 5000);
  jobs.unref();
  let reading = false;
  const recordings = setInterval(async () => {
    if (reading) return;
    reading = true;
    try {
      while (await server.runRecordings()) if (stopped) break;
    } catch (error) {
      console.error("Recording work failed", { code: error.code || "", name: error.name, message: error.message });
    } finally {
      reading = false;
    }
  }, 10000);
  recordings.unref();
  let stopped = false;
  server.listen(port, host, () => {
    console.log("Priority CRM " + uri.origin);
    void (async () => {
      if (!(await auth.host())) console.log("First account setup is available.");
    })().catch((error) => console.error("Owner setup check failed", error.code || error.name));
    console.log(
      "External APIs " +
        (process.env.CRM_EXTERNAL === "enabled" ? "enabled" : "disabled"),
    );
  });
  for (const sig of ["SIGINT", "SIGTERM"])
    process.once(sig, () => {
      clearInterval(jobs);
      clearInterval(recordings);
      stopped = true;
      server.close(async () => {
        await storage.close();
        process.exit(0);
      });
    });
} else if (cmd === "work") {
  // The background worker on its own: jobs, simulations, reminders and retention. It answers no requests and holds no
  // telephone conversation; those stay with the server that is connected to the voice engine.
  const uri = new URL(process.env.CRM_ORIGIN || "http://127.0.0.1:4310");
  const worker = webServer({ storage, auth, origin: uri.origin, external: process.env.CRM_EXTERNAL === "enabled", dedicated: false });
  let stopping = false, wake;
  for (const sig of ["SIGINT", "SIGTERM"]) process.once(sig, () => { stopping = true; wake?.(); });
  console.log("Priority CRM background worker");
  while (!stopping) {
    try {
      await worker.runVoiceJobs();
    } catch (error) {
      console.error("Background round failed", { code: error.code || "", name: error.name, message: error.message });
    }
    if (!stopping) await new Promise((r) => { wake = r; setTimeout(r, 5000); });
  }
  // The round in progress was finished first. Anything unfinished keeps its lease and is taken up again.
  await storage.close();
  process.exit(0);
} else if (cmd === "backup" || cmd === "restore") {
  const file = process.argv[3], password = process.env.BACKUP_PASSWORD || "";
  try {
    if (!file) throw Error(`Name the file: npm run ${cmd} -- file.pcb`);
    const done = cmd === "backup" ? await backup(storage, file, password) : await restore(storage, file, password);
    console.log((cmd === "backup" ? "Saved " : "Restored ") + done.rows + " rows from " + done.tables + " tables." + (done.outside ? ` ${done.outside} recordings are kept in the separate file storage and are not in this file.` : ""));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
  await storage.close();
} else throw Error("Choose start, work, backup, restore or recover.");
