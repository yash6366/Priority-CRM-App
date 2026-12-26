// Passing a qualified customer from the AI to a person: exactly once per qualification, and all of it or nothing.
import { check } from "../meta.mjs";
import { MAIN_WORKSPACE, workspaceOf } from "../../app/voice-config.mjs";
import { HANDOVER_REASONS } from "../../app/lead-lifecycle.mjs";
import { isBusinessAdmin } from "../../app/config-studio.mjs";
import { uid } from "../aivoice/store.mjs";
import { chooseEmployee } from "./assignment.mjs";

const tag = (business) => (business === MAIN_WORKSPACE ? {} : { workspace: business });
export const REASONS = Object.keys(HANDOVER_REASONS);

/** The people told about a customer nobody could be found for. */
export async function businessAdmins(ctx, business) {
  if (business === MAIN_WORKSPACE) return ["me"];
  const rows = await ctx.s.all("SELECT id,data FROM records WHERE kind='member' AND business_id=? AND data::jsonb->'enabled'='true'::jsonb", business);
  const admins = rows.filter((r) => isBusinessAdmin(JSON.parse(r.data).role)).map((r) => r.id);
  return admins.length ? admins : ["me"];
}
/**
 * Records the handover for one qualification event and decides who gets it. Must run inside the transaction that saves
 * the call. Returns null when this event was already handed over, so a repeated event changes nothing.
 */
export async function openHandover(ctx, { w, lead, call, reason, language, service, named, now }) {
  const { s } = ctx, id = uid("ho"), key = "call:" + call.id;
  // The same lock that limits calls: two calls ending together must not both pick the same person as "next in turn".
  await s.lock(w.id);
  if (await s.one("SELECT 1 AS x FROM handovers WHERE business_id=? AND event_key=?", w.id, key)) return null;
  const who = await chooseEmployee(ctx, { w, lead, language, service, named });
  const made = await s.run(
    "INSERT INTO handovers(id,business_id,lead_id,event_key,call_id,reason,status,assigned_to,assigned_by,assigned_why,simulation,created_at,assigned_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT (business_id,event_key) DO NOTHING",
    id, w.id, lead.id, key, call.id, reason, who.id ? "assigned" : "unassigned", who.id || null, who.id ? "rules" : "", who.why, call.mode === "simulation", now, who.id ? now : null, now,
  );
  if (!made) return null;
  if (!who.id) for (const person of await businessAdmins(ctx, w.id)) await ctx.notify(person, "Qualified customer without a person", lead.name + " is waiting. " + who.why, "lead", lead.id, now, w.id);
  return { id, person: who.id || null, why: who.why };
}

/** A person assigns or reassigns. Moves the customer, the task and the message together. */
export async function assignHandover(ctx, { business, id, person, rev, by, byName, now }) {
  const { s, crm } = ctx;
  return s.tx(async () => {
    const h = await s.one("SELECT * FROM handovers WHERE id=? AND business_id=? FOR UPDATE", id, business);
    check(h, "This handover was not found.");
    check(h.rev === rev && h.status !== "closed", "This changed somewhere else. Refresh and try again.");
    const m = person === "me" ? null : await crm.find(person);
    check(person === "me" || (m?.kind === "member" && m.enabled && workspaceOf(m) === business), "Choose an active team member of this business.");
    const lead = await crm.find(h.lead_id);
    if (h.assigned_to === person) return { ok: true, same: true };
    let task = h.task_id && (await crm.find(h.task_id));
    if (task && !task.done) check(await crm.update({ ...task, owner: person, updated: now }, now), "The task changed. Refresh and try again.");
    else if (!task) {
      const call = h.call_id && (await s.one("SELECT proposed FROM voice_calls WHERE id=?", h.call_id)), plan = call?.proposed?.followUp;
      task = { id: "task_" + h.id, kind: "task", title: plan?.title || "Follow up with " + lead.name, due: Math.max(now + 15 * 60000, plan?.due || 0), done: false, lead: lead.id, owner: person, voiceCall: h.call_id || undefined, created: now, updated: now, ...tag(business) };
      await crm.insert(task, now);
    }
    if (lead.owner !== person) check(await crm.update({ ...lead, owner: person, updated: now }, now), "The customer changed. Refresh and try again.");
    await s.run("UPDATE handovers SET status='assigned',assigned_to=?,assigned_by=?,assigned_why=?,assigned_at=?,accepted_at=NULL,task_id=?,rev=rev+1,updated_at=? WHERE id=?", person, by, "Assigned by " + byName, now, task.id, now, h.id);
    await ctx.notify(person, "Qualified customer for you", lead.name + " (" + (HANDOVER_REASONS[h.reason] || "") + ")", "lead", lead.id, now, business);
    if (h.assigned_to && h.assigned_to !== person) await ctx.notify(h.assigned_to, "Customer passed on", lead.name + " now belongs to a colleague.", "", "", now, business);
    await s.audit(business, by, "Assigned handover", lead.id, { handover: h.id, to: person, from: h.assigned_to }, now);
    return { ok: true };
  });
}
const FLOW = { accepted: ["assigned"], contacted: ["assigned", "accepted"], closed: ["assigned", "accepted", "contacted", "unassigned"] };
export async function moveHandover(ctx, { business, id, rev, to, by, now }) {
  check(FLOW[to], "Unknown step.");
  const n = await ctx.s.run(`UPDATE handovers SET status=?,${to}_at=?,rev=rev+1,updated_at=? WHERE id=? AND business_id=? AND rev=? AND status IN (${FLOW[to].map((v) => `'${v}'`).join(",")})`, to, now, now, id, business, rev);
  check(n, "This changed somewhere else. Refresh and try again.");
  await ctx.s.audit(business, by, "Handover " + to, id, {}, now);
  return { ok: true };
}
/** Somebody called or wrote to the customer: the waiting time ends there, whoever it was. */
export const contactedStatement = (stmt, lead, now) =>
  stmt("UPDATE handovers SET status='contacted',contacted_at=?,rev=rev+1,updated_at=? WHERE lead_id=? AND status IN ('assigned','accepted')", now, now, lead);
