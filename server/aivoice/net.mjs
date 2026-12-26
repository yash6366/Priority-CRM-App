// Outbound HTTP for provider adapters and website imports.
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { check } from "../meta.mjs";

/** The provider definitely did not place a call, so trying again or elsewhere cannot duplicate it. */
export class Rejected extends Error {
  rejected = true;
  constructor(message) {
    super(String(message).slice(0, 240));
  }
}
/** The request may have been carried out. It must be checked by a person, never repeated automatically. */
export class Uncertain extends Error {
  uncertain = true;
}

const privateV4 = (ip) => {
  const [a, b] = ip.split(".").map(Number);
  return a === 0 || a === 10 || a === 127 || a >= 224 || (a === 100 && b >= 64 && b < 128) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b < 32) || (a === 192 && (b === 168 || b === 0)) || (a === 198 && (b === 18 || b === 19));
};
export function privateAddress(ip) {
  if (isIP(ip) === 4) return privateV4(ip);
  const v = ip.toLowerCase();
  const mapped = v.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  if (mapped) return privateV4(mapped[1]);
  return !/^[23]/.test(v) || v.startsWith("2001:db8") || v.startsWith("2002:");
}
/** Hosts on the operator's own network (PBX, Ollama, local speech servers). Set on the server only. */
export const privateHosts = (env = process.env) =>
  new Set(String(env.CRM_VOICE_PRIVATE_HOSTS || "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean));

/** Workspace users can type addresses, so internal services must not be reachable through them. */
export async function safeUrl(raw, { resolve = lookup, internal = true } = {}) {
  let url;
  try {
    url = new URL(raw);
  } catch {
    check(false, "Enter a complete web address, starting with https://.");
  }
  check(!url.username && !url.password, "Do not put credentials in the address.");
  if (internal && privateHosts().has(url.host.toLowerCase())) {
    check(["http:", "https:"].includes(url.protocol), "Use an http or https address.");
    return url;
  }
  check(url.protocol === "https:", "Use an https address. Private servers must be allowed by the installation administrator.");
  const host = url.hostname.replace(/^\[|\]$/g, "");
  let addresses;
  try {
    addresses = isIP(host) ? [{ address: host }] : await resolve(host, { all: true });
  } catch {
    check(false, "That address could not be found.");
  }
  check(addresses.length && addresses.every((a) => !privateAddress(a.address)), "That address is on a private network. Ask the installation administrator to allow it.");
  return url;
}

export async function readLimited(res, max) {
  const parts = [];
  let size = 0;
  if (!res.body) return Buffer.alloc(0);
  for await (const part of res.body) {
    size += part.length;
    check(size <= max, "The response is too large.");
    parts.push(part);
  }
  return Buffer.concat(parts);
}

const neverConnected = new Set(["ECONNREFUSED", "ENOTFOUND", "EAI_AGAIN", "EHOSTUNREACH", "ENETUNREACH"]);
/** One provider request. Classifies failures so the caller knows whether retrying is safe. */
export async function call(url, { timeout = 15000, max = 1000000, ...options } = {}) {
  let res;
  try {
    res = await fetch(url, { redirect: "error", signal: AbortSignal.timeout(timeout), ...options });
  } catch (e) {
    if (neverConnected.has(e.cause?.code)) throw new Rejected("Provider could not be reached (" + e.cause.code + ").");
    throw new Uncertain("Provider did not answer in time.");
  }
  const body = await readLimited(res, max).catch(() => {
    throw new Uncertain("Provider response could not be read.");
  });
  if (res.status >= 500) throw new Uncertain("Provider error " + res.status + ".");
  if (!res.ok) throw Object.assign(new Rejected("Provider refused the request (" + res.status + ")."), { status: res.status });
  return { status: res.status, body, text: () => body.toString("utf8"), json: () => {
    try {
      return JSON.parse(body.toString("utf8") || "{}");
    } catch {
      throw new Uncertain("Provider response was not understood.");
    }
  } };
}

/** Where the speech worker runs. It must be on this computer or on a private network reached over HTTPS. */
export function engineConfig(env = process.env) {
  const address = env.CRM_VOICE_ENGINE_URL, token = env.CRM_VOICE_ENGINE_TOKEN || "";
  if (!address) return null;
  const u = new URL(address);
  if (u.href !== u.origin + "/" || !(u.protocol === "https:" || (u.protocol === "http:" && ["127.0.0.1", "localhost", "voice-engine"].includes(u.hostname))))
    throw Error("CRM_VOICE_ENGINE_URL must be a local address such as http://127.0.0.1:8765, or an HTTPS address.");
  if (token.length < 32) throw Error("CRM_VOICE_ENGINE_TOKEN must have at least 32 characters and match the voice engine.");
  // The manager of the local AI answers only on its own computer, so it is offered only when the engine is there too.
  const near = ["127.0.0.1", "localhost"].includes(u.hostname), service = near ? "http://127.0.0.1:" + ((env.VOICE_PORTS || "").split(",")[3] || (env.VOICE_PROFILE === "production" ? "9764" : "8764")) : "";
  return { url: u.origin, token, service };
}
