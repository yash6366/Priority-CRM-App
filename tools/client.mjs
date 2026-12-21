// Assemble from a pristine release tree. Never replicate the running data directory.
import {
  readFileSync,
  writeFileSync,
  mkdirSync,
  copyFileSync,
  lstatSync,
  realpathSync,
} from "node:fs";
import { fileURLToPath } from "node:url";
import { resolve, join, dirname, relative, sep } from "node:path";
import { starterSettings } from "../app/client-setup.mjs";
const root = realpathSync(fileURLToPath(new URL("../", import.meta.url)));
const [business, ...files] = process.argv.slice(2);
if (!business?.trim())
  throw Error(
    'Use node tools/client.mjs "Business name" followed by zero or more workflow JSON files.',
  );
function json(file) {
  return JSON.parse(readFileSync(file, "utf8"));
}
const settings = starterSettings({
  business,
  workflows: files.map((f) => json(resolve(f))),
});
const base = join(root, "deliveries");
mkdirSync(base, { mode: 0o700, recursive: true });
const label = (
  settings.business.replace(/[^a-zA-Z0-9_-]+/g, "-").replace(/^-+|-+$/g, "") ||
  "business"
).slice(0, 55);
const dest = join(base, label + "-" + Date.now());
const list = json(join(root, "release-files.json"));
const allowed = list.map((file) => {
  const src = join(root, file);
  const rel = relative(root, realpathSync(src));
  if (
    rel.split(sep).join("/") !== file ||
    rel.startsWith("..") ||
    !lstatSync(src).isFile() ||
    /(^|\/)(data|node_modules|backups|deliveries|\.dev-data|\.git)(\/|$)|\.sqlite|\.key$|\.env$|\.log$/.test(
      file,
    )
  )
    throw Error("Unexpected release path " + file);
  return { file, src };
});
mkdirSync(dest, { mode: 0o700 });
for (const { file, src } of allowed) {
  if (file === "client.json") continue;
  const target = join(dest, file);
  mkdirSync(dirname(target), { recursive: true });
  copyFileSync(src, target);
}
writeFileSync(
  join(dest, "client.json"),
  JSON.stringify(settings, null, 2) + "\n",
);
console.log("Prepared " + dest);
console.log(
  settings.workflows.length +
    " workflows selected. Have the client create the first account on their server.",
);
