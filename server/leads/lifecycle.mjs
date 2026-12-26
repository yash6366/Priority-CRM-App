// Keeps lead_lifecycle in step with the facts. Database triggers mark a lead when something about it changed;
// this works the state out again. Running it twice changes nothing.
import { deriveState } from "../../app/lead-lifecycle.mjs";
import { activeStatuses } from "../../app/voice-config.mjs";
import { uid } from "../aivoice/store.mjs";

const ACTIVE = activeStatuses.map((s) => `'${s}'`).join(",");

/** Brings marked leads up to date. Returns how many there were. */
export async function refreshLeads(ctx, { business = null, lead = null, limit = 500, now = Date.now() } = {}) {
  const { s } = ctx, rules = new Map();
  const marked = await s.all(
    `UPDATE lead_lifecycle SET dirty=false WHERE lead_id IN (SELECT lead_id FROM lead_lifecycle WHERE dirty ${business ? "AND business_id=?" : ""} ${lead ? "AND lead_id=?" : ""} LIMIT ${Number(limit)} FOR UPDATE SKIP LOCKED) RETURNING *`,
    ...[business, lead].filter(Boolean),
  );
  for (const row of marked) {
    try {
      await refresh(ctx, row, rules, now);
    } catch (e) {
      await s.run("UPDATE lead_lifecycle SET dirty=true WHERE lead_id=?", row.lead_id);
      throw e;
    }
  }
  return marked.length;
}
async function refresh(ctx, row, rules, now) {
  const { s, crm } = ctx, id = row.lead_id, ws = row.business_id, lead = await crm.find(id);
  if (!lead) return;
  if (!rules.has(ws)) {
    const w = await ctx.workspace(ws), a = w?.settings.auto;
    rules.set(ws, !!(w && w.status === "active" && w.settings.enabled && a.enabled && ["new_lead", "meta_lead", "website"].some((k) => a.triggers[k]?.enabled)));
  }
  const phone = lead.demo ? "demo:" + id : lead.normalized || "";
  // A simulation only counts for fictional leads: nobody telephoned a real customer.
  const real = lead.demo ? "" : " AND mode='live'";
  const [suppressed, handover, active, open, last, refused, consent, tries] = [
    phone && (await s.one("SELECT 1 AS x FROM voice_suppression_list WHERE workspace_id=? AND phone=?", ws, phone)),
    await s.one(`SELECT status,created_at,assigned_to FROM handovers WHERE lead_id=? ${lead.demo ? "" : "AND NOT simulation"} ORDER BY status='closed',created_at DESC LIMIT 1`, id),
    await s.one(`SELECT status FROM voice_calls WHERE lead_id=? AND status IN (${ACTIVE})${real} ORDER BY started_at DESC LIMIT 1`, id),
    await s.one(`SELECT state,reason,run_at FROM voice_call_queue WHERE lead_id=? AND state IN ('queued','leased','dialing','check','suspended')${real} ORDER BY created_at DESC LIMIT 1`, id),
    await s.one(`SELECT status,outcome,error,phone,coalesce(ended_at,started_at) AS ended_at FROM voice_calls WHERE lead_id=? AND status NOT IN (${ACTIVE})${real} ORDER BY started_at DESC LIMIT 1`, id),
    await s.one(`SELECT reason,updated_at FROM voice_call_queue WHERE lead_id=? AND state='cancelled' AND attempts=0 AND trigger<>'campaign'${real} ORDER BY updated_at DESC LIMIT 1`, id),
    await s.one("SELECT status,phone FROM voice_consents WHERE lead_id=? AND kind='call' ORDER BY recorded_at DESC,id DESC LIMIT 1", id),
    await s.one(`SELECT count(*) AS c_n FROM voice_calls WHERE lead_id=?${real}`, id),
  ];
  const next = deriveState({
    lead, suppressed: !!suppressed, handover, active, open, now, auto: rules.get(ws),
    last: last && { ...last, at: last.ended_at },
    refused: refused && { reason: refused.reason, at: refused.updated_at },
    consent: consent?.status === "granted" && consent.phone === phone,
  });
  const assignment = handover && handover.status !== "closed" ? handover.status : lead.owner && lead.owner !== "me" ? "assigned" : "unassigned";
  const call = active ? "active" : open ? "queued" : last ? "ended" : "none", moved = next.state !== row.ai_state;
  await s.run("UPDATE lead_lifecycle SET ai_state=?,ai_reason=?,call_state=?,assignment=?,attempts=?,next_at=?,since_at=? WHERE lead_id=?", next.state, next.reason, call, assignment, tries.c_n, next.next, moved ? now : row.since_at, id);
  if (moved) await s.insert("lead_state_history", { id: uid("ls"), lead_id: id, business_id: ws, from_state: row.ai_state, to_state: next.state, reason: next.reason, at: now });
}
