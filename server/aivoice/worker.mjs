// A sign of life from the program that starts calls, kept in the database so that every screen can see it,
// also when the CRM's pages come from another server.
import { randomUUID } from "node:crypto";

const id = "vw_" + randomUUID(), started = Date.now(), EVERY = 15000, GONE = 60000;
let last = 0, runs = 0;
/** Called after each round of work. Writes at most every 15 seconds, and at once when something failed. */
export async function alive(s, { live, error = "", now = Date.now() }) {
  runs++;
  if (!error && now - last < EVERY) return;
  last = now;
  await s.run(
    `INSERT INTO voice_workers(id,live,started_at,seen_at,runs,error,error_at) VALUES(?,?,?,?,?,?,?)
     ON CONFLICT (id) DO UPDATE SET live=excluded.live,seen_at=excluded.seen_at,runs=excluded.runs,error=CASE WHEN excluded.error='' THEN voice_workers.error ELSE excluded.error END,error_at=coalesce(excluded.error_at,voice_workers.error_at)`,
    id, !!live, started, now, runs, String(error).slice(0, 200), error ? now : null,
  );
  await s.run("DELETE FROM voice_workers WHERE seen_at<?", now - 7 * 86400000);
}
/** Whether anything is running that starts calls, and whether it can hold a telephone conversation. */
export async function workerState(s, now = Date.now()) {
  const rows = await s.all("SELECT * FROM voice_workers ORDER BY seen_at DESC LIMIT 20"), up = rows.filter((r) => now - r.seen_at < GONE), seen = rows[0];
  const failed = up.find((r) => r.error && now - r.error_at < 600000);
  return {
    state: !up.length ? "away" : failed ? "failing" : "ready", count: up.length, live: up.some((r) => r.live), seenAt: seen?.seen_at || null, startedAt: up[0]?.started_at || null,
    message: !up.length ? "The background worker is not running, so nothing starts by itself. Events are still recorded and wait. Start the CRM server on a computer that stays on." : failed ? "The last rounds had errors: " + failed.error : up.some((r) => r.live) ? "" : "It runs simulations only. Real calls need the dedicated server.",
  };
}
