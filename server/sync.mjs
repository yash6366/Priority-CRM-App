// Incremental sync for the Android app. A signed cursor remembers how far a phone is, for one person, one business and
// one set of permissions. When any of these change, the phone starts again and forgets what it may no longer see.
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { check } from "./meta.mjs";
const id = z.string().regex(/^[a-zA-Z0-9_-]{1,100}$/);
const cursorLifetime = 90 * 86400000;
const signSyncCursor = (payload, secret) => {
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const sig = createHmac("sha256", secret).update(body).digest("base64url");
  return body + "." + sig;
};
const readSyncCursor = (token, secret, now) => {
  try {
    if (typeof token !== "string" || token.length > 4096) return null;
    const [body, signature, extra] = token.split(".");
    if (!body || !signature || extra) return null;
    const expected = Buffer.from(createHmac("sha256", secret).update(body).digest("base64url"));
    const actual = Buffer.from(signature);
    if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) return null;
    const value = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
    if (!Number.isSafeInteger(value.seq) || value.seq < 0 || !Number.isFinite(value.at) || now-value.at > cursorLifetime || value.at > now+60000) return null;
    return value;
  } catch { return null; }
};
const unpack = (r) => ({ ...JSON.parse(r.data), id: r.id, kind: r.kind, rev: r.rev });

export async function androidSync({ x, user, owner, business, gate, studioConfig, now, stmt, one, all, within, linkedChannels, userSummary }) {
  const secretValue = randomBytes(32).toString("base64url");
  await stmt("INSERT INTO sync_metadata(id,value) VALUES('cursor-secret',?) ON CONFLICT(id) DO NOTHING", secretValue).run();
  const secret = (await one("SELECT value FROM sync_metadata WHERE id='cursor-secret'"))?.value;
  check(secret, "Incremental sync is not initialized.");
  const visibleLeadIds = gate.access.scope === "all" && !gate.multi
    ? []
    : (await all("SELECT id,kind,data FROM records WHERE kind='lead'" + within.sql, ...within.values)).map((row) => unpack(row)).filter(gate.visible).map((lead) => lead.id).sort();
  const policy = createHash("sha256").update(JSON.stringify({
    userId: user.userId,
    multi: gate.multi,
      business,
    access: { ...gate.access, teamIds: [...(gate.access.teamIds || [])].sort() },
    modules: studioConfig.modules,
    // Related calls, messages, notes, tasks and work items inherit lead scope.
    // Reset a scoped client when reassignment changes the set of leads it can see.
    visibleLeadIds,
  })).digest("hex");
  const maximum = Number((await one("SELECT COALESCE(MAX(seq),0) AS seq FROM sync_changes"))?.seq || 0);
  const parsed = readSyncCursor(x.cursor, secret, now);
  const valid = parsed && parsed.userId === user.userId && parsed.policy === policy && parsed.seq <= maximum;
  const cursorFor = (seq) => signSyncCursor({ seq, userId: user.userId, policy, at: now }, secret);
  const channels = await linkedChannels();
  const summary = await userSummary();
  if (!valid || x.snapshot === true) {
    const rows = await all(
      owner
        ? "SELECT * FROM records WHERE id>? ORDER BY id LIMIT 401"
        : "SELECT * FROM records WHERE kind<>'blueprint' AND id>? ORDER BY id LIMIT 401",
      x.after ? id.parse(x.after) : "",
    );
    const more = rows.length > 400;
    return {
      reset: !valid,
      snapshot: true,
      records: rows.slice(0, 400).map(unpack).filter(gate.visible),
      removed: [],
      next: more ? rows[399].id : null,
      more: false,
      cursor: valid ? x.cursor : cursorFor(maximum),
      channels,
      user: summary,
    };
  }
  const changes = await all("SELECT seq,record_id,kind,before_scope,deleted FROM sync_changes WHERE seq>? ORDER BY seq LIMIT 401", parsed.seq);
  const more = changes.length > 400;
  const page = changes.slice(0, 400);
  const ids = [...new Set(page.map((change) => change.record_id))];
  const currentRows = ids.length
    ? await all(`SELECT * FROM records WHERE id IN (${ids.map(() => "?").join(",")})`, ...ids)
    : [];
  const current = new Map(currentRows.map((row) => [row.id, unpack(row)]));
  const records = new Map();
  const removed = new Set();
  const revoked = new Set();
  for (const change of page) {
    const row = current.get(change.record_id);
    if (row && gate.visible(row)) {
      records.set(row.id, row);
      removed.delete(row.id);
        revoked.delete(row.id);
    } else {
      let before = change.before_scope;
      if (typeof before === "string") { try { before = JSON.parse(before); } catch { before = null; } }
      if (before && gate.visible({ id: change.record_id, kind: change.kind, ...before })) {
        records.delete(change.record_id);
        if (row) revoked.add(change.record_id);
        else removed.add(change.record_id);
      }
    }
  }
  const nextSeq = more ? Number(page.at(-1)?.seq || parsed.seq) : maximum;
  const prune = await stmt(
    "INSERT INTO sync_metadata(id,value) VALUES('sync-pruned',?) ON CONFLICT(id) DO UPDATE SET value=excluded.value WHERE sync_metadata.value::bigint < ? RETURNING id",
    String(now), String(now - 86400000),
  ).first();
  if (prune) await stmt("DELETE FROM sync_changes WHERE changed<?", now - cursorLifetime).run();
  return {
    reset: false,
    snapshot: false,
    records: [...records.values()],
    removed: [...removed],
    revoked: [...revoked],
    next: null,
    more,
    cursor: cursorFor(nextSeq),
    channels,
    user: summary,
  };
}
