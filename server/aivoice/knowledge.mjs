// Knowledge base: text extraction, chunking and workspace-isolated retrieval.
import { inflateRawSync, inflateSync } from "node:zlib";
import { check } from "../meta.mjs";
import { call as http, safeUrl } from "./net.mjs";

export const MAX_TEXT = 200000;
export const DOCUMENT_KINDS = ["text", "faq", "pdf", "docx", "website", "catalogue", "service", "policy", "script", "pricing"];
const LIMIT = 20000000; // Decompressed size cap against zip bombs.
const entities = (s) => s.replace(/&(amp|lt|gt|quot|apos|nbsp|#(\d+)|#x([0-9a-f]+));/gi, (m, n, d, h) => {
  const code = d ? +d : h ? parseInt(h, 16) : 0;
  return code ? (code <= 0x10ffff ? String.fromCodePoint(code) : "") : { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " }[n.toLowerCase()];
});
export const tidy = (s) => String(s).normalize("NFC").replace(/\r\n?/g, "\n").replace(/[^\S\n]+/g, " ").replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, "").replace(/ ?\n ?/g, "\n").replace(/\n{3,}/g, "\n\n").trim();

export function docxText(buf) {
  const end = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 5, 6]));
  check(buf.readUInt32BE(0) === 0x504b0304 && end >= 0, "This is not a Word (.docx) document.");
  let p = buf.readUInt32LE(end + 16);
  for (let n = buf.readUInt16LE(end + 10); n > 0 && p + 46 <= buf.length; n--) {
    const nameLen = buf.readUInt16LE(p + 28), name = buf.toString("utf8", p + 46, p + 46 + nameLen);
    if (name === "word/document.xml") {
      const method = buf.readUInt16LE(p + 10), size = buf.readUInt32LE(p + 20), at = buf.readUInt32LE(p + 42);
      const start = at + 30 + buf.readUInt16LE(at + 26) + buf.readUInt16LE(at + 28);
      const raw = buf.subarray(start, start + size);
      let xml;
      try {
        xml = (method === 8 ? inflateRawSync(raw, { maxOutputLength: LIMIT }) : raw).toString("utf8");
      } catch {
        check(false, "This Word document could not be read.");
      }
      return tidy(entities(xml.replace(/<w:tab\/>/g, " ").replace(/<w:br\/>|<\/w:p>|<\/w:tr>/g, "\n").replace(/<\/w:tc>/g, " | ").replace(/<[^>]*>/g, "")));
    }
    p += 46 + nameLen + buf.readUInt16LE(p + 30) + buf.readUInt16LE(p + 32);
  }
  check(false, "This Word document has no readable text.");
}

/**
 * Reads text from ordinary PDFs (Flate streams, object streams, ToUnicode maps).
 * Scanned, encrypted or unusually encoded files are refused rather than imported as garbage.
 */
export function pdfText(buf) {
  check(buf.toString("latin1", 0, 1024).includes("%PDF-"), "This is not a PDF document.");
  const src = buf.toString("latin1");
  check(!/\/Encrypt\s+\d+\s+\d+\s+R/.test(src), "This PDF is password protected. Paste the text instead.");
  const objects = new Map();
  let total = 0;
  const inflate = (dict, data) => {
    if (!/\/FlateDecode/.test(dict)) return /\/Filter/.test(dict) ? null : data;
    try {
      const out = inflateSync(Buffer.from(data, "latin1"), { maxOutputLength: LIMIT, finishFlush: 2 }).toString("latin1");
      total += out.length;
      check(total <= LIMIT, "This PDF is too large.");
      return out;
    } catch (e) {
      if (e.safe) throw e;
      return null;
    }
  };
  for (const m of src.matchAll(/(\d+)\s+\d+\s+obj\b([\s\S]*?)\bendobj/g)) {
    const s = m[2].indexOf("stream");
    if (s < 0) {
      objects.set(+m[1], { dict: m[2] });
      continue;
    }
    const dict = m[2].slice(0, s), from = s + 6 + (m[2][s + 6] === "\r" ? 2 : 1), to = m[2].lastIndexOf("endstream");
    objects.set(+m[1], { dict, data: /\/(Image|FontFile)/.test(dict) ? null : inflate(dict, m[2].slice(from, to < 0 ? undefined : to)) });
  }
  for (const o of [...objects.values()]) {
    if (!o.data || !/\/Type\s*\/ObjStm/.test(o.dict)) continue;
    const first = +(o.dict.match(/\/First\s+(\d+)/)?.[1] || 0), head = o.data.slice(0, first).trim().split(/\s+/).map(Number);
    for (let i = 0; i < head.length; i += 2) objects.set(head[i], { dict: o.data.slice(first + head[i + 1], i + 3 < head.length ? first + head[i + 3] : undefined) });
  }
  const ref = (text, name) => objects.get(+(text?.match(new RegExp("/" + name + "\\s+(\\d+)\\s+\\d+\\s+R"))?.[1] ?? -1));
  const utf16 = (h) => {
    let s = "";
    for (let i = 0; i + 3 < h.length; i += 4) s += String.fromCharCode(parseInt(h.slice(i, i + 4), 16));
    return s;
  };
  const cmaps = new Map();
  const cmap = (font) => {
    if (cmaps.has(font)) return cmaps.get(font);
    const data = ref(font.dict, "ToUnicode")?.data, wide = /\/Type0|\/Identity-H/.test(font.dict);
    const map = new Map();
    if (data) {
      for (const b of data.matchAll(/beginbfchar([\s\S]*?)endbfchar/g)) for (const x of b[1].matchAll(/<([0-9a-f]+)>\s*<([0-9a-f]+)>/gi)) map.set(parseInt(x[1], 16), utf16(x[2]));
      for (const b of data.matchAll(/beginbfrange([\s\S]*?)endbfrange/g))
        for (const x of b[1].matchAll(/<([0-9a-f]+)>\s*<([0-9a-f]+)>\s*(?:<([0-9a-f]+)>|\[([^\]]*)\])/gi)) {
          const lo = parseInt(x[1], 16), hi = Math.min(parseInt(x[2], 16), lo + 65535), list = x[4]?.match(/<([0-9a-f]+)>/gi)?.map((v) => utf16(v.slice(1, -1)));
          for (let c = lo; c <= hi; c++) {
            const base = x[3] ? utf16(x[3]) : "";
            map.set(c, list ? (list[c - lo] ?? "") : base.slice(0, -1) + String.fromCharCode(base.charCodeAt(base.length - 1) + c - lo));
          }
        }
    }
    const v = { map: map.size ? map : null, wide };
    cmaps.set(font, v);
    return v;
  };
  const literal = (s) => s.replace(/\\(\r\n|[\s\S]|[0-7]{1,3})/g, (m, c) => (/^[0-7]/.test(c) ? "" : { n: "\n", r: "\r", t: "\t", "\n": "", "\r\n": "" }[c] ?? c));
  const decode = (tokenText, font) => {
    let bytes;
    if (tokenText[0] === "<") {
      const h = tokenText.slice(1, -1).replace(/\s/g, "");
      bytes = Buffer.from(h.length % 2 ? h + "0" : h, "hex");
    } else bytes = Buffer.from(literal(tokenText.slice(1, -1).replace(/\\([0-7]{1,3})/g, (m, o) => String.fromCharCode(parseInt(o, 8) & 255))), "latin1");
    const f = font && cmap(font);
    let out = "";
    if (f?.wide) for (let i = 0; i + 1 < bytes.length; i += 2) out += f.map?.get(bytes.readUInt16BE(i)) ?? "\ufffd";
    else for (const c of bytes) out += f?.map?.get(c) ?? Buffer.from([c]).toString("latin1");
    return out;
  };
  let text = "";
  for (const page of objects.values()) {
    if (!/\/Type\s*\/Page\b/.test(page.dict)) continue;
    let node = page, resources = null;
    for (let i = 0; i < 20 && node && !resources; i++) {
      resources = /\/Resources\s*<</.test(node.dict) ? node.dict : ref(node.dict, "Resources")?.dict;
      node = ref(node.dict, "Parent");
    }
    const fontText = resources?.match(/\/Font\s*<<([\s\S]*?)>>/)?.[1] ?? ref(resources, "Font")?.dict ?? "";
    const fonts = Object.fromEntries([...fontText.matchAll(/\/([^\s/<>]+)\s+(\d+)\s+\d+\s+R/g)].map((m) => [m[1], objects.get(+m[2])]));
    const contents = page.dict.match(/\/Contents\s*(\[[^\]]*\]|\d+\s+\d+\s+R)/)?.[1] || "";
    const stream = [...contents.matchAll(/(\d+)\s+\d+\s+R/g)].map((m) => objects.get(+m[1])?.data || "").join("\n");
    let font = null;
    for (const t of stream.matchAll(/\/([^\s/<>[\]()]+)\s+[\d.]+\s+Tf|(\((?:\\[\s\S]|[^\\()])*\)|<[0-9a-fA-F\s]*>)\s*(?:Tj|'|")|\[((?:\((?:\\[\s\S]|[^\\()])*\)|<[0-9a-fA-F\s]*>|[^\]])*)\]\s*TJ|(T\*|T[dDm]\b|ET\b)/g)) {
      if (t[1]) font = fonts[t[1]] || null;
      else if (t[2]) text += decode(t[2], font);
      else if (t[3] !== undefined) for (const p of t[3].matchAll(/(\((?:\\[\s\S]|[^\\()])*\)|<[0-9a-fA-F\s]*>)|(-?[\d.]+)/g)) text += p[1] ? decode(p[1], font) : +p[2] < -200 ? " " : "";
      else if (t[4] && !text.endsWith("\n")) text += "\n";
    }
    text += "\n\n";
    check(text.length < LIMIT, "This PDF is too large.");
  }
  text = tidy(text);
  const odd = (text.match(/[\ufffd\u0080-\u009f]/g) || []).length;
  check(text.replace(/\s/g, "").length >= 20 && odd / text.length < 0.03, "No reliable text could be read from this PDF. It may be scanned. Paste the text instead.");
  return text;
}

export function htmlText(html) {
  return tidy(entities(html.replace(/<!--[\s\S]*?-->/g, "").replace(/<(script|style|noscript|svg|template|head)\b[\s\S]*?<\/\1\s*>/gi, " ").replace(/<\/(p|div|li|h[1-6]|tr|section|article)>|<br\s*\/?>/gi, "\n").replace(/<[^>]*>/g, " ")));
}
export async function websiteText(address) {
  const url = await safeUrl(address, { internal: false }); // Never the operator's own servers.
  const r = await http(url.href, { max: 2000000, headers: { Accept: "text/html,text/plain" } }).catch((e) => check(false, e.safe ? e.message : "The page could not be read. Use its final address without redirects."));
  return { text: htmlText(r.text()), url: url.href };
}
export function fileText(name, bytes) {
  const ext = String(name).toLowerCase().split(".").pop();
  if (ext === "pdf") return { kind: "pdf", text: pdfText(bytes) };
  if (ext === "docx") return { kind: "docx", text: docxText(bytes) };
  check(["txt", "md", "csv"].includes(ext), "Use a PDF, Word (.docx), TXT, MD or CSV file.");
  const text = bytes.toString("utf8");
  check(!text.includes("\u0000") && !text.includes("\ufffd"), "Save the file as UTF-8 text first.");
  return { kind: "text", text: tidy(text) };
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
