// server/aivoice/documents-worker.mjs
import { parentPort, workerData } from "node:worker_threads";

// server/aivoice/documents.mjs
import { inflateRawSync, inflateSync } from "node:zlib";

// server/meta.mjs
var Problem = class extends Error {
  safe = true;
  /** Set where the app has to react to a problem and not only show it. */
  constructor(message, code = "") {
    super(message);
    this.code = code;
  }
};
function check(ok, reason, code) {
  if (!ok) throw new Problem(reason, code);
}

// server/aivoice/documents.mjs
var LIMIT = 2e7;
var entities = (s) => s.replace(/&(amp|lt|gt|quot|apos|nbsp|#(\d+)|#x([0-9a-f]+));/gi, (m, n, d, h) => {
  const code = d ? +d : h ? parseInt(h, 16) : 0;
  return code ? code <= 1114111 ? String.fromCodePoint(code) : "" : { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " }[n.toLowerCase()];
});
var tidy = (s) => String(s).normalize("NFC").replace(/\r\n?/g, "\n").replace(/[^\S\n]+/g, " ").replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, "").replace(/ ?\n ?/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
function docxText(buf) {
  const end = buf.lastIndexOf(Buffer.from([80, 75, 5, 6]));
  check(buf.readUInt32BE(0) === 1347093252 && end >= 0, "This is not a Word (.docx) document.");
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
function pdfText(buf) {
  check(buf.toString("latin1", 0, 1024).includes("%PDF-"), "This is not a PDF document.");
  const src = buf.toString("latin1");
  check(!/\/Encrypt\s+\d+\s+\d+\s+R/.test(src), "This PDF is password protected. Paste the text instead.");
  const objects = /* @__PURE__ */ new Map();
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
    objects.set(+m[1], { dict, data: /\/(Image|FontFile)/.test(dict) ? null : inflate(dict, m[2].slice(from, to < 0 ? void 0 : to)) });
  }
  for (const o of [...objects.values()]) {
    if (!o.data || !/\/Type\s*\/ObjStm/.test(o.dict)) continue;
    const first = +(o.dict.match(/\/First\s+(\d+)/)?.[1] || 0), head = o.data.slice(0, first).trim().split(/\s+/).map(Number);
    for (let i = 0; i < head.length; i += 2) objects.set(head[i], { dict: o.data.slice(first + head[i + 1], i + 3 < head.length ? first + head[i + 3] : void 0) });
  }
  const ref = (text2, name) => objects.get(+(text2?.match(new RegExp("/" + name + "\\s+(\\d+)\\s+\\d+\\s+R"))?.[1] ?? -1));
  const utf16 = (h) => {
    let s = "";
    for (let i = 0; i + 3 < h.length; i += 4) s += String.fromCharCode(parseInt(h.slice(i, i + 4), 16));
    return s;
  };
  const cmaps = /* @__PURE__ */ new Map();
  const cmap = (font) => {
    if (cmaps.has(font)) return cmaps.get(font);
    const data = ref(font.dict, "ToUnicode")?.data, wide = /\/Type0|\/Identity-H/.test(font.dict);
    const map = /* @__PURE__ */ new Map();
    if (data) {
      for (const b of data.matchAll(/beginbfchar([\s\S]*?)endbfchar/g)) for (const x of b[1].matchAll(/<([0-9a-f]+)>\s*<([0-9a-f]+)>/gi)) map.set(parseInt(x[1], 16), utf16(x[2]));
      for (const b of data.matchAll(/beginbfrange([\s\S]*?)endbfrange/g))
        for (const x of b[1].matchAll(/<([0-9a-f]+)>\s*<([0-9a-f]+)>\s*(?:<([0-9a-f]+)>|\[([^\]]*)\])/gi)) {
          const lo = parseInt(x[1], 16), hi = Math.min(parseInt(x[2], 16), lo + 65535), list = x[4]?.match(/<([0-9a-f]+)>/gi)?.map((v2) => utf16(v2.slice(1, -1)));
          for (let c = lo; c <= hi; c++) {
            const base = x[3] ? utf16(x[3]) : "";
            map.set(c, list ? list[c - lo] ?? "" : base.slice(0, -1) + String.fromCharCode(base.charCodeAt(base.length - 1) + c - lo));
          }
        }
    }
    const v = { map: map.size ? map : null, wide };
    cmaps.set(font, v);
    return v;
  };
  const literal = (s) => s.replace(/\\(\r\n|[\s\S]|[0-7]{1,3})/g, (m, c) => /^[0-7]/.test(c) ? "" : { n: "\n", r: "\r", t: "	", "\n": "", "\r\n": "" }[c] ?? c);
  const decode = (tokenText, font) => {
    let bytes;
    if (tokenText[0] === "<") {
      const h = tokenText.slice(1, -1).replace(/\s/g, "");
      bytes = Buffer.from(h.length % 2 ? h + "0" : h, "hex");
    } else bytes = Buffer.from(literal(tokenText.slice(1, -1).replace(/\\([0-7]{1,3})/g, (m, o) => String.fromCharCode(parseInt(o, 8) & 255))), "latin1");
    const f = font && cmap(font);
    let out = "";
    if (f?.wide) for (let i = 0; i + 1 < bytes.length; i += 2) out += f.map?.get(bytes.readUInt16BE(i)) ?? "\uFFFD";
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
      else if (t[3] !== void 0) for (const p of t[3].matchAll(/(\((?:\\[\s\S]|[^\\()])*\)|<[0-9a-fA-F\s]*>)|(-?[\d.]+)/g)) text += p[1] ? decode(p[1], font) : +p[2] < -200 ? " " : "";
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
function htmlText(html) {
  return tidy(entities(html.replace(/<!--[\s\S]*?-->/g, "").replace(/<(script|style|noscript|svg|template|head)\b[\s\S]*?<\/\1\s*>/gi, " ").replace(/<\/(p|div|li|h[1-6]|tr|section|article)>|<br\s*\/?>/gi, "\n").replace(/<[^>]*>/g, " ")));
}
function fileText(name, bytes) {
  const ext = String(name).toLowerCase().split(".").pop();
  if (ext === "pdf") return { kind: "pdf", text: pdfText(bytes) };
  if (ext === "docx") return { kind: "docx", text: docxText(bytes) };
  check(["txt", "md", "csv"].includes(ext), "Use a PDF, Word (.docx), TXT, MD or CSV file.");
  const text = bytes.toString("utf8");
  check(!text.includes("\0") && !text.includes("\uFFFD"), "Save the file as UTF-8 text first.");
  return { kind: "text", text: tidy(text) };
}

// server/aivoice/documents-worker.mjs
try {
  parentPort.postMessage({ result: workerData.html === void 0 ? fileText(workerData.name, Buffer.from(workerData.bytes)) : htmlText(workerData.html) });
} catch (e) {
  parentPort.postMessage({ error: e.safe ? e.message : "This document could not be read. Paste the text instead." });
}
