import { createHash } from "node:crypto";
import { build } from "esbuild";
import { mkdir, copyFile, writeFile, readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";
const root = fileURLToPath(new URL("../", import.meta.url));
process.chdir(root);
await mkdir("dist/static", { recursive: true });
const flags = {
  bundle: true,
  target: "es2022",
  legalComments: "eof",
  logLevel: "info",
};
await build({
  ...flags,
  entryPoints: ["app/main.jsx"],
  jsx: "automatic",
  minify: true,
  external: ["/Inter.woff2"],
  outfile: "dist/static/ui.js",
  define: { "process.env.NODE_ENV": '"production"' },
});
await build({
  ...flags,
  entryPoints: ["server/start.mjs"],
  platform: "node",
  format: "esm",
  target: "node24",
  // Keep pg as a native Node dependency. Bundling its CommonJS internals into
  // ESM leaves dynamic require() calls that Node cannot execute.
  external: ["pg", "@aws-sdk/client-s3", "@neon/realtime/*"],
  outfile: "dist/server.mjs",
});
// Read by dist/server.mjs next to itself, in a thread of its own.
await build({
  ...flags,
  entryPoints: ["server/aivoice/documents-worker.mjs"],
  platform: "node",
  format: "esm",
  target: "node24",
  outfile: "dist/documents-worker.mjs",
});
for (const f of [
  "app-192.png",
  "app-512.png",
  "logo.png",
  "manifest.webmanifest",
  "service-worker.js",
  "Inter.woff2",
  "Inter-OFL.txt",
  "whatsapp-receiver.mjs",
  "microphone.js",
])
  await copyFile("public/" + f, "dist/static/" + f);
await copyFile("app/index.html", "dist/static/index.html");
// Browsers keep the interface until the worker changes, so its cache is named after what was built.
const shell = createHash("sha256");
for (const f of ["index.html", "ui.js", "ui.css"]) shell.update(await readFile("dist/static/" + f));
await writeFile(
  "dist/static/service-worker.js",
  (await readFile("public/service-worker.js", "utf8")).replace("priority-crm-shell-v4", "priority-crm-shell-" + shell.digest("hex").slice(0, 12)),
);
let licenses =
  "The bundled runtime includes these third-party works. Inter licence is in public/Inter-OFL.txt.\n";
for (const lib of [
  "react",
  "react-dom",
  "lucide-react",
  "scheduler",
  "zod",
  "@neon/realtime",
  "@aws-sdk/client-s3",
]) {
  let txt;
  for (const fn of ["LICENSE", "LICENSE.md", "LICENSE.txt"])
    try {
      txt = await readFile(path.join("node_modules", lib, fn), "utf8");
      break;
    } catch {}
  if (!txt) throw Error("Missing licence for " + lib);
  licenses += "\n\n--- " + lib + " ---\n" + txt;
}
licenses +=
  "\n\n--- Voice engine (optional, separate process) ---\nNot part of this bundle. Its packages, speech models and credits are listed in voice-engine/THIRD-PARTY.md.\n";
await writeFile("THIRD-PARTY-NOTICES.txt", licenses);
