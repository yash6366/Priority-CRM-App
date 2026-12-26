// Removes call reviews that are older than their business allows, once a day whichever server gets there first.
import { businessConfig } from "./businesses.mjs";

export async function callReviewRetention({ env, stmt, all, findAny, now }) {
  const claimed = await stmt("INSERT INTO maintenance(job,updated) VALUES('recording-retention',?) ON CONFLICT(job) DO UPDATE SET updated=excluded.updated WHERE maintenance.updated < ? RETURNING job", now, now - 86400000).first();
  if (!claimed) return;
  for (const { id: business } of await all("SELECT id FROM voice_workspaces")) {
    const { config } = await businessConfig(findAny, business), days = Math.max(30, Math.min(3650, Number(config.security?.retentionDays) || 365)), cutoff = now - days * 86400000;
    let count = 0;
    // A review contains transcripts, AI output and recording details, so all of it goes.
    for (const review of await all("SELECT v.call_id FROM call_reviews v LEFT JOIN records r ON r.id=v.call_id WHERE v.updated<? AND coalesce(r.business_id,'main')=?", cutoff, business)) {
      const removed = await stmt("DELETE FROM call_reviews WHERE call_id=? AND updated < ? RETURNING data", review.call_id, cutoff).first();
      if (!removed) continue;
      count++;
      const detail = JSON.parse(removed.data);
      if (detail.audio?.key) await env.BUCKET?.delete(detail.audio.key);
    }
    if (count) await stmt("INSERT INTO actions(id,actor,what,at,state,business_id) VALUES(?,?,?,?,?,?)", "retention_" + now + "_" + business, "system", "Applied call-review retention to " + count + " item(s)", now, "saved", business).run();
  }
}
