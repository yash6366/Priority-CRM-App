import { z } from "zod";
import { check, phone } from "./meta.mjs";
import { MAX } from "./agent.mjs";
const text = z.string().trim().min(1).max(256);
export function validateLine(raw) {
  const c = z
    .object({
      sid: text.regex(/^[a-zA-Z0-9_-]+$/),
      key: text,
      token: text,
      region: z.enum(["India", "Singapore"]),
      caller: text.regex(/^\+?\d{6,16}$/),
      agent: text,
      agents: z.string().trim().max(4000).default(""),
    })
    .parse(raw);
  c.agent = phone(c.agent);
  check(
    /^91[6-9]\d{9}$/.test(c.agent),
    "Enter a valid Indian mobile number for the owner.",
  );
  c.staff = {};
  for (const line of c.agents.split("\n").filter((v) => v.trim())) {
    const [email, number] = line
      .toLowerCase()
      .split(",")
      .map((v) => v.trim());
    check(
      z.string().email().safeParse(email).success &&
        /^91[6-9]\d{9}$/.test(phone(number)),
      "Use one staff email and Indian mobile per line, separated by a comma.",
    );
    c.staff[email] = phone(number);
  }
  delete c.agents;
  return c;
}
async function request(c, path, body) {
  const host = c.region === "India" ? "api.in.exotel.com" : "api.exotel.com";
  const res = await fetch(
    "https://" + host + "/v1/Accounts/" + c.sid + "/" + path,
    {
      method: body ? "POST" : "GET",
      redirect: "error",
      signal: AbortSignal.timeout(18000),
      headers: {
        Authorization: "Basic " + btoa(c.key + ":" + c.token),
        Accept: "application/json",
        ...(body
          ? { "Content-Type": "application/x-www-form-urlencoded" }
          : {}),
      },
      body: body ? new URLSearchParams(body).toString() : undefined,
    },
  );
  check(
    res.ok,
    "Exotel request unsuccessful (" +
      res.status +
      "). Check your Exotel dashboard before retrying.",
  );
  const data = await res.json();
  check(
    !data.RestException && !data.Error,
    "Check your Exotel account, region and permissions.",
  );
  return data;
}
export async function verifyLine(c) {
  const r = await request(c, "Balance.json");
  check(
    r && typeof r === "object" && Object.keys(r).length > 0,
    "Could not verify the Exotel account. Check the credentials.",
  );
}
export async function dial(c, agent, customer, nonce) {
  check(
    /^91[6-9]\d{9}$/.test(agent) &&
      /^91[6-9]\d{9}$/.test(customer) &&
      agent !== customer,
    "Set up two distinct Indian mobile numbers.",
  );
  const r = await request(c, "Calls/connect.json", {
    From: "+" + agent,
    To: "+" + customer,
    CallerId: c.caller,
    Record: "true",
    RecordingFormat: "mp3",
    RecordingChannels: "single",
    CustomField: nonce,
  });
  check(
    /^[a-zA-Z0-9_-]{6,128}$/.test(r.Call?.Sid || ""),
    "Check the Exotel call log before retrying. No call ID returned.",
  );
  return r.Call.Sid;
}
export async function retrieve(c, sid) {
  const data = await request(
    c,
    "Calls/" + encodeURIComponent(sid) + ".json?details=true",
  );
  const r = data.Call;
  check(r?.Sid === sid, "Exotel returned a different call ID.");
  let bytes = null;
  const link = r.PreSignedRecordingUrl || r.RecordingUrl;
  if (link) {
    const url = new URL(link);
    check(
      url.protocol === "https:" &&
        !url.username &&
        !url.password &&
        !url.port &&
        /(^|\.)(exotel\.(com|in)|amazonaws\.com)$/.test(url.hostname),
      "Download this recording from Exotel and upload it manually.",
    );
    const res = await fetch(url.href, {
      redirect: "error",
      signal: AbortSignal.timeout(30000),
    });
    check(
      res.ok && res.body && Number(res.headers.get("content-length")) <= MAX,
      "The recording is unavailable or over 20 MB. Check Exotel.",
    );
    const reader = res.body.getReader(),
      parts = [];
    let size = 0;
    while (true) {
      const r = await reader.read();
      if (r.done) break;
      size += r.value.length;
      if (size > MAX) {
        await reader.cancel();
        check(false, "Recording exceeds the 20 MB limit.");
      }
      parts.push(r.value);
    }
    bytes = new Uint8Array(size);
    let offset = 0;
    for (const part of parts) {
      bytes.set(part, offset);
      offset += part.length;
    }
  }
  return {
    status: String(r.Status || "Pending").slice(0, 32),
    minutes: Math.ceil(Number(r.Duration || 0) / 60) || 0,
    bytes,
  };
}
