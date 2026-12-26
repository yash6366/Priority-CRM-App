// Durable background work. A job is written in the same transaction as the change that causes it, so a crash after the
// change cannot lose it. Every handler may run twice for the same job and must then do nothing the second time.
import { randomBytes } from "node:crypto";

const LEASE = 120000;
/** Work that can take minutes. It has its own turn, so that calls and reminders never wait for it. */
export const SLOW = ["call_recording"];
const PER_BUSINESS = 5; // Of one round, so that one busy business cannot hold up the others.
const handlers = new Map();
export const handleJob = (kind, fn) => handlers.set(kind, fn);

export const jobKey = (kind, ...parts) => [kind, ...parts].join(":").slice(0, 400);
/** `stmt(sql, ...values)` returns a statement. Run it inside the transaction of the change. */
export const jobStatement = (stmt, { business, kind, key, payload = {}, runAt, max = 5, now = Date.now() }) =>
  stmt("INSERT INTO jobs(id,business_id,kind,dedupe_key,payload,max_attempts,run_at,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?) ON CONFLICT (dedupe_key) DO NOTHING",
    "job_" + crypto.randomUUID().replaceAll("-", ""), business, kind, key, JSON.stringify(payload), max, runAt ?? now, now, now);

const backoff = (attempts) => Math.min(3600000, 30000 * 2 ** (attempts - 1));
/** Claims due jobs and runs them. Several processes may call this at the same time. `keys` limits it to jobs just written. */
export async function runJobs(env, { keys = null, slow = false, limit = 20, now = Date.now(), lease = LEASE } = {}) {
  const all = async (sql, ...a) => (await env.DB.prepare(sql).bind(...a).all()).results;
  const run = async (sql, ...a) => (await env.DB.prepare(sql).bind(...a).run()).meta.changes;
  if (keys && !keys.length) return [];
  // A server that stopped in the middle: the job is taken up again, a limited number of times.
  if (!keys)
    await run("UPDATE jobs SET state=CASE WHEN attempts>=max_attempts THEN 'failed' ELSE 'queued' END,error='Interrupted',lease_token=NULL,updated_at=? WHERE state='running' AND lease_until_at<?", now, now);
  const token = randomBytes(16).toString("hex");
  const claimed = await all(
    `UPDATE jobs SET state='running',attempts=attempts+1,lease_token=?,lease_until_at=?,updated_at=? WHERE id IN (
       SELECT j.id FROM jobs j WHERE j.state='queued' AND j.run_at<=? AND ${keys ? `j.dedupe_key IN (${keys.map(() => "?").join(",")})` : `j.id IN (SELECT id FROM (SELECT id,row_number() OVER (PARTITION BY business_id ORDER BY run_at,created_at) AS n FROM jobs WHERE state='queued' AND kind ${slow ? "" : "NOT "}IN ('${SLOW.join("','")}') AND run_at<=?) ranked WHERE n<=${PER_BUSINESS})`}
       ORDER BY j.run_at,j.created_at LIMIT ${Number(limit)} FOR UPDATE OF j SKIP LOCKED) RETURNING *`,
    token, now + lease, now, now, ...(keys || [now]),
  );
  const done = [];
  for (const job of claimed.sort((a, b) => Number(a.run_at) - Number(b.run_at) || Number(a.created_at) - Number(b.created_at))) {
    const payload = typeof job.payload === "string" ? JSON.parse(job.payload) : job.payload;
    // Work that takes longer than its lease keeps it, so that nobody else begins the same job.
    const hold = setInterval(() => run("UPDATE jobs SET lease_until_at=? WHERE id=? AND lease_token=?", Date.now() + lease, job.id, token).catch(() => {}), lease / 3);
    hold.unref?.();
    try {
      const fn = handlers.get(job.kind);
      if (!fn) throw Object.assign(Error("No handler for this kind of work."), { permanent: true });
      const result = await fn(env, { ...job, business: job.business_id, payload }, now);
      await run("UPDATE jobs SET state='done',error='',lease_token=NULL,updated_at=? WHERE id=? AND lease_token=?", Date.now(), job.id, token);
      done.push({ id: job.id, kind: job.kind, ok: true, result });
    } catch (e) {
      // Not a failure: the helper is busy. It is tried again later and costs no attempt.
      if (e.later) {
        await run("UPDATE jobs SET state='queued',attempts=attempts-1,run_at=?,lease_token=NULL,updated_at=? WHERE id=? AND lease_token=?", Date.now() + e.later, Date.now(), job.id, token);
        done.push({ id: job.id, kind: job.kind, ok: false, failed: false });
        continue;
      }
      const failed = e.permanent || job.attempts >= job.max_attempts, message = String(e.safe || e.permanent ? e.message : e.name || "Error").slice(0, 300);
      console.error("Background job failed", { id: job.id, kind: job.kind, attempt: job.attempts, name: e.name, code: e.code || "", message: e.message });
      await run("UPDATE jobs SET state=?,error=?,run_at=?,lease_token=NULL,updated_at=? WHERE id=? AND lease_token=?", failed ? "failed" : "queued", message, now + backoff(job.attempts), Date.now(), job.id, token);
      done.push({ id: job.id, kind: job.kind, ok: false, failed });
    } finally {
      clearInterval(hold);
    }
  }
  return done;
}
/** Finished work is only kept for a while; failed work stays until a person looked at it. */
export const tidyJobs = (env, now) => env.DB.prepare("DELETE FROM jobs WHERE state IN ('done','cancelled') AND updated_at<?").bind(now - 14 * 86400000).run();
