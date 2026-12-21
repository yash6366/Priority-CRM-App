// Priority CRM: deploy as a separate Cloudflare Worker with a D1 binding named DB.
// Secrets: APP_SECRET, VERIFY_TOKEN, READ_KEY and variable PHONE_ID. See Connections.
const ok = (t = "OK", s = 200) =>
  new Response(t, { status: s, headers: { "Cache-Control": "no-store" } });
const enc = new TextEncoder();
async function verified(key, signature, body) {
  if (!/^sha256=[a-f0-9]{64}$/.test(signature || "")) return false;
  const h = await crypto.subtle.importKey(
    "raw",
    enc.encode(key),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["verify"],
  );
  return crypto.subtle.verify(
    "HMAC",
    h,
    Uint8Array.from(signature.slice(7).match(/../g), (hex) =>
      parseInt(hex, 16),
    ),
    body,
  );
}
export default {
  async fetch(req, env) {
    if (
      !env.APP_SECRET ||
      !env.VERIFY_TOKEN ||
      !env.READ_KEY ||
      env.READ_KEY.length < 32 ||
      !env.PHONE_ID ||
      !env.DB
    )
      return ok("Not configured", 503);
    const { pathname, searchParams: q } = new URL(req.url);
    if (pathname === "/webhook" && req.method === "GET") {
      if (
        q.get("hub.mode") === "subscribe" &&
        q.get("hub.verify_token") === env.VERIFY_TOKEN
      )
        return ok(q.get("hub.challenge"));
      return ok("Denied", 403);
    }
    const read = pathname === "/inbox/" + env.PHONE_ID;
    if (read && req.headers.get("authorization") !== "Bearer " + env.READ_KEY)
      return ok("Denied", 403);
    if (!read && (pathname !== "/webhook" || req.method !== "POST"))
      return ok("Unknown", 404);
    if (Number(req.headers.get("content-length")) > 1048576)
      return ok("Too large", 413);
    const body = await req.arrayBuffer();
    if (body.byteLength > 1048576) return ok("Too large", 413);
    if (
      !read &&
      !(await verified(
        env.APP_SECRET,
        req.headers.get("x-hub-signature-256"),
        body,
      ))
    )
      return ok("Denied", 403);
    const db = env.DB;
    await db
      .prepare(
        "CREATE TABLE IF NOT EXISTS incoming (id TEXT PRIMARY KEY, data TEXT NOT NULL, received INTEGER NOT NULL)",
      )
      .run();
    await db
      .prepare("DELETE FROM incoming WHERE received < ?")
      .bind(Date.now() - 7 * 86400000)
      .run();
    if (read && req.method === "GET") {
      const rows = await db
        .prepare("SELECT data FROM incoming ORDER BY received LIMIT 100")
        .all();
      return Response.json(
        { events: rows.results.map((r) => JSON.parse(r.data)) },
        { headers: { "Cache-Control": "no-store" } },
      );
    }
    const payload = JSON.parse(new TextDecoder().decode(body));
    if (read && req.method === "POST") {
      const ids = payload.ids;
      if (!Array.isArray(ids) || ids.length > 100) return ok("Invalid", 400);
      if (ids.length)
        await db.batch(
          ids.map((id) =>
            db.prepare("DELETE FROM incoming WHERE id=?").bind(id),
          ),
        );
      return ok();
    }
    if (read) return ok("Unsupported", 405);
    const batch = [];
    for (const entry of payload.entry || [])
      for (const { value } of entry.changes || []) {
        if (value?.metadata?.phone_number_id !== env.PHONE_ID) continue;
        for (const msg of value.messages || []) {
          if (!msg.id || !msg.from) continue;
          const event = {
            mid: msg.id,
            remote: msg.from,
            name:
              value.contacts?.find((p) => p.wa_id === msg.from)?.profile
                ?.name || msg.from,
            body:
              msg.text?.body ||
              msg.button?.text ||
              msg.interactive?.button_reply?.title ||
              msg.interactive?.list_reply?.title ||
              msg[msg.type]?.caption ||
              "[" + msg.type + "]",
            created: Number(msg.timestamp) * 1000,
          };
          batch.push(
            db
              .prepare("INSERT OR IGNORE INTO incoming VALUES (?,?,?)")
              .bind(event.mid, JSON.stringify(event), Date.now()),
          );
        }
      }
    if (batch.length) await db.batch(batch);
    return ok();
  },
};
