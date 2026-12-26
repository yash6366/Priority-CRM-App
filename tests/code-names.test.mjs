// Every name used in the code must exist. A missing one only fails when that line runs, which once left the Calls page
// blank for employees. esbuild replaces a `define` only where a name is bound nowhere, so what is replaced is a mistake.
import test from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import { transform } from "esbuild";

const BROWSER = "window document localStorage sessionStorage location history self caches clients confirm Audio AudioContext AudioWorkletProcessor AudioWorkletNode registerProcessor sampleRate currentTime IntersectionObserver ResizeObserver MutationObserver addEventListener removeEventListener FileReader Image matchMedia getComputedStyle requestAnimationFrame cancelAnimationFrame innerWidth innerHeight Notification indexedDB scrollTo open alert prompt MediaRecorder HTMLElement Element Node CSS skipWaiting registration";
const WORDS = "break case catch class const continue debugger default delete do else enum export extends false finally for function if import in instanceof new null return super switch this throw true try typeof var void while with let static yield await async of get set as from implements interface package private protected public eval arguments undefined NaN Infinity process";
const known = new Set([...Object.getOwnPropertyNames(globalThis), ...BROWSER.split(" "), ...WORDS.split(" ")]);
export async function missing(source) {
  const names = [...new Set(source.match(/[A-Za-z_$][\w$]*/g) || [])].filter((w) => !known.has(w));
  const { code } = await transform(source, { loader: "jsx", jsx: "automatic", format: "esm", target: "es2022", define: Object.fromEntries(names.map((w) => [w, "__missing__" + w])) });
  return [...new Set([...code.matchAll(/__missing__([\w$]+)/g)].map((m) => m[1]))];
}
test("no code uses a name that does not exist", async () => {
  assert.deepEqual(await missing("import a from 'a'; const { b, d: c } = a; export const f = (x) => <p title={b}>{x.busy + c + busy}</p>;"), ["busy"], "the check itself works");
  const found = {};
  let count = 0;
  for (const dir of ["app", "server", "tools", "api", "public", "tests"])
    for (const f of (await readdir(dir, { recursive: true })).filter((f) => /\.(mjs|jsx|js)$/.test(f))) {
      count++;
      const bad = await missing(await readFile(join(dir, f), "utf8"));
      if (bad.length) found[join(dir, f)] = bad;
    }
  assert.ok(count > 90);
  assert.deepEqual(found, {});
});
