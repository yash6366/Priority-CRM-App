// Small query helper for the voice tables.
import { createHash, randomBytes } from "node:crypto";
export const uid = (prefix) => prefix + "_" + crypto.randomUUID().replaceAll("-", "");
export const token = () => randomBytes(32).toString("base64url");
export const digest = (s) => createHash("sha256").update(String(s)).digest("hex");
// PostgreSQL drivers return bigint as text. Columns ending in _at, _minor and _n are numbers by convention.
const clean = (row) => {
  if (!row) return null;
  for (const k in row) if (typeof row[k] === "string" && /(_at|_minor|_n)$/.test(k)) row[k] = Number(row[k]);
  if (typeof row.at === "string") row.at = Number(row.at);
  return row;
};
export function store(env) {
  const stmt = (sql, args) => env.DB.prepare(sql).bind(...args);
  const s = {
    one: async (sql, ...a) => clean(await stmt(sql, a).first()),
    all: async (sql, ...a) => (await stmt(sql, a).all()).results.map(clean),
    run: async (sql, ...a) => (await stmt(sql, a).run()).meta.changes,
    tx: (fn) => env.TRANSACTION(fn),
    /** Serialises decisions about one workspace's limits, spending and duplicate calls. */
    lock: (workspace) => stmt("SELECT pg_advisory_xact_lock(1347568469, hashtext(?))", [workspace]).first(),
    insert: (table, row) => {
      const keys = Object.keys(row);
      return s.run(`INSERT INTO ${table}(${keys.join(",")}) VALUES(${keys.map(() => "?").join(",")})`, ...keys.map((k) => encode(row[k])));
    },
    update: (table, row, where) => {
      const keys = Object.keys(row), w = Object.keys(where);
      return s.run(`UPDATE ${table} SET ${keys.map((k) => k + "=?").join(",")} WHERE ${w.map((k) => k + "=?").join(" AND ")}`, ...keys.map((k) => encode(row[k])), ...w.map((k) => where[k]));
    },
    audit: (workspace, actor, action, target = "", detail = {}, at = Date.now()) =>
      s.insert("voice_audit_logs", { id: uid("va"), workspace_id: workspace, actor, action, target: String(target).slice(0, 200), detail, at }),
  };
  return s;
}
const encode = (v) => (v && typeof v === "object" ? JSON.stringify(v) : v === undefined ? null : v);
/** CRM records keep their JSON document format. */
export function records(env, s = store(env)) {
  const unpack = (r) => (r ? { ...JSON.parse(r.data), id: r.id, kind: r.kind, rev: r.rev } : null);
  return {
    find: async (id) => unpack(await s.one("SELECT * FROM records WHERE id=?", id)),
    insert: (r, now) => s.run("INSERT INTO records(id,kind,data,updated) VALUES(?,?,?,?)", r.id, r.kind, JSON.stringify(r), now),
    update: (r, now) => s.run("UPDATE records SET data=?,rev=rev+1,updated=? WHERE id=? AND rev=?", JSON.stringify(r), now, r.id, r.rev),
    byPhone: async (workspace, phone) =>
      unpack(await s.one("SELECT * FROM records WHERE kind='lead' AND json_extract(data,'$.normalized')=? AND coalesce(json_extract(data,'$.workspace'),'main')=? ORDER BY updated DESC LIMIT 1", phone, workspace)),
  };
}
