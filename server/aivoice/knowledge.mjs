// Knowledge base: text extraction, chunking and workspace-isolated retrieval.
import { Worker } from "node:worker_threads";
import { Problem, check } from "../meta.mjs";
import { call as http, safeUrl } from "./net.mjs";
import { tidy } from "./documents.mjs";

export { tidy };

export const MAX_TEXT = 200000;
export const DOCUMENT_KINDS = ["text", "faq", "pdf", "docx", "website", "catalogue", "service", "policy", "script", "pricing"];
const READ_LIMIT = 10000;
/**
 * Reads a document outside the server's own thread, so that others are served meanwhile, and gives up after ten seconds.
 * The thread gets no settings or credentials.
 */
export function readDocument(job, limit = READ_LIMIT) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL("./documents-worker.mjs", import.meta.url), { workerData: job, env: {}, execArgv: [], resourceLimits: { maxOldGenerationSizeMb: 256, maxYoungGenerationSizeMb: 64 } });
    const end = (f, v) => { clearTimeout(timer); f(v); worker.terminate(); };
    const timer = setTimeout(() => end(reject, new Problem("This document takes too long to read. Save it as a simpler file, or paste the text instead.")), limit);
    worker.once("message", (m) => (m.error ? end(reject, new Problem(m.error)) : end(resolve, m.result)));
    worker.once("error", (e) => { console.error("A document could not be read", { name: e.name, code: e.code || "" }); end(reject, new Problem("This document could not be read. Paste the text instead.")); });
  });
}
export const fileText = (name, bytes) => readDocument({ name: String(name), bytes: new Uint8Array(bytes) });
export async function websiteText(address) {
  const url = await safeUrl(address, { internal: false }); // Never the operator's own servers.
  const r = await http(url.href, { max: 2000000, headers: { Accept: "text/html,text/plain" } }).catch((e) => check(false, e.safe ? e.message : "The page could not be read. Use its final address without redirects."));
  return { text: await readDocument({ html: r.text() }), url: url.href };
}
/** Splits on paragraphs so an answer can quote one complete passage. */
export function chunks(text, size = 600) {
  const out = [];
  for (const block of text.split(/\n\s*\n/)) {
    let rest = block.trim();
    while (rest.length > size) {
      const cut = Math.max(rest.lastIndexOf("\n", size), rest.lastIndexOf(". ", size) + 1, rest.lastIndexOf("। ", size) + 1);
      const at = cut > size / 3 ? cut : size;
      out.push(rest.slice(0, at).trim());
      rest = rest.slice(at).trim();
    }
    if (rest) out.push(rest);
  }
  return out;
}
const stop = new Set("a an and are as at be by can could do does for from have how i in is it me my of on or our please should tell that the their there this to want was we what when where which who why will with would you your about any".split(" "));
// Speech recognition writes English words in Kannada script. The start of the word is compared, so endings such as -ಗೆ do not matter.
const loan = [["instagram", "ಇನ್ಸ್ಟಾಗ್ರಾ"], ["instagram", "ಇನ್‌ಸ್ಟಾಗ್ರಾ"], ["instagram", "ಸ್ಟಾಗ್ರಾ"], ["facebook", "ಫೇಸ್ಬುಕ್"], ["facebook", "ಫೇಸ್‌ಬುಕ್"], ["google", "ಗೂಗಲ್"], ["whatsapp", "ವಾಟ್ಸಾಪ್"], ["whatsapp", "ವಾಟ್ಸಪ್"], ["website", "ವೆಬ್ಸೈಟ್"], ["website", "ವೆಬ್‌ಸೈಟ್"], ["ad", "ಆಡ್ಸ್"], ["ad", "ಆ್ಯಡ್"], ["ad", "ಅಡ್ಸ್"], ["ad", "ಅಟ್ಸ್"], ["marketing", "ಮಾರ್ಕೆಟಿಂಗ್"], ["design", "ಡಿಸೈನ್"], ["branding", "ಬ್ರ್ಯಾಂಡಿಂಗ್"], ["video", "ವಿಡಿಯೋ"], ["video", "ವೀಡಿಯೊ"], ["service", "ಸರ್ವಿಸ್"], ["price", "ಪ್ರೈಸ್"], ["rate", "ರೇಟ್"], ["cost", "ಕಾಸ್ಟ್"], ["package", "ಪ್ಯಾಕೇಜ್"], ["budget", "ಬಜೆಟ್"], ["office", "ಆಫೀಸ್"], ["delivery", "ಡೆಲಿವರಿ"], ["price", "ಬೆಲೆ"], ["price", "ದರ"], ["service", "ಸೇವೆ"]].map(([w, k]) => [w, k.normalize("NFC")]);
const spelling = (w) => loan.find(([, k]) => w.startsWith(k))?.[0] || w;
export const terms = (s) =>
  (String(s).toLowerCase().normalize("NFC").match(/[\p{L}\p{M}\p{N}\u200c\u200d]+/gu) || []).filter((w) => w.length > 1 && !stop.has(w)).map((w) => (/^[a-z]{4,}s$/.test(w) || w === "ads" ? w.slice(0, -1) : spelling(w)));

/** Ranks passages by shared, uncommon words. Returns nothing when the match is weak, so the agent escalates. */
export function search(query, passages, limit = 3) {
  const all = [...new Set(terms(query))];
  if (!all.length || !passages.length) return [];
  const docs = passages.map((p) => ({ p, words: new Set(terms((p.title || "") + " " + p.body)) }));
  // In a mixed question such as "website design ಎಷ್ಟು ದಿನ?", words in a script the documents never use say nothing about the match.
  const latin = (w) => /[a-z0-9]/.test(w), used = new Set(docs.flatMap((d) => [...d.words].map(latin))), same = all.filter((w) => used.has(latin(w)));
  const q = same.length ? same : all;
  const weight = Object.fromEntries(q.map((w) => [w, Math.log(1 + docs.length / (1 + docs.filter((d) => d.words.has(w)).length)) + 0.3]));
  const total = q.reduce((s, w) => s + weight[w], 0);
  return docs
    .map(({ p, words }) => ({ ...p, score: q.reduce((s, w) => s + (words.has(w) ? weight[w] : 0), 0) / total }))
    .filter((r) => r.score >= 0.34)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
}
