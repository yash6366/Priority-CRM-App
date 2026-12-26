// Automatic calling: turns CRM events into queued calls, and decides again, right before each try,
// whether the owner's switches and rules still allow it. Consent, hours, limits and spending are
// checked separately by the queue and cannot be relaxed here.
import { AUTO_EXPIRY_DAYS, AUTO_TRIGGERS, TASK_TRIGGERS, workspaceOf } from "../../app/voice-config.mjs";
import { context, enqueue, enrolNewLeads, personBlock } from "./calls.mjs";
import { canRemind } from "./engine.mjs";
import { DEFAULT_ZONE, startOfLocalDay } from "./time.mjs";

const DAY = 86400000;
const REACHED = ["qualified", "appointment", "callback", "handoff", "enquiry", "not_interested", "opted_out"];
/** Callbacks a customer can chain in a week before a person takes over. */
const MAX_CALLBACKS = 3;

/** The rule for one trigger, or null while it, the master switch or the workspace is off. */
export function ruleFor(w, key) {
  const a = w.settings.auto, rule = a.triggers[key];
  return w.status === "active" && w.settings.enabled && a.enabled && rule?.enabled ? rule : null;
}

/**
 * An event happened. Queues at most one call for it. A person who may not be called gets no call; the
 * reason is kept so the owner can see it. `final` events cannot become callable later.
 */
export async function trigger(ctx, key, lead, { ref, at = Date.now(), by = "automation", final = false, sourceRef = "" }) {
  const w = await ctx.workspace(workspaceOf(lead)), rule = w && ruleFor(w, key);
  if (!rule?.agent) return null;
  const agent = await ctx.agent(rule.agent, w.id), now = Date.now(), id = key + ":" + ref;
  if (!agent) return null;
  const row = { workspace: w, lead, agentId: agent.id, mode: rule.mode, runAt: at + rule.delayMinutes * 60000, by, maxAttempts: rule.retries + 1, trigger: key, ref: sourceRef || ref, gapMinutes: rule.gapMinutes, expiresAt: at + AUTO_EXPIRY_DAYS * DAY, now: at };
  const who = await personBlock(ctx, w, lead, now);
  const blocked = who.reason || (rule.mode === "live" && lead.demo ? "Demo leads are never called." : "") || (agent.status !== "published" ? "The agent is not published." : "");
  if (blocked) {
    await enqueue(ctx, { ...row, key: final ? id : id + ":blocked", blocked });
    return { blocked };
  }
  if (await enqueue(ctx, { ...row, key: id })) return { queued: true };
  // The other half of the unique rule: the same event twice, or a call to this number already waiting.
  const waiting = "A call to this customer was already waiting.";
  return (await enqueue(ctx, { ...row, key: id, blocked: waiting })) ? { blocked: waiting } : { duplicate: true };
}

/** New leads and enquiries: a running campaign that asks for them comes first, then the event's own rule. */
export async function leadsArrived(env, leads, by, { key = "new_lead", ref = null } = {}) {
  await enrolNewLeads(env, leads, by);
  const ctx = context(env);
  for (const lead of leads) await trigger(ctx, key, lead, { ref: ref || lead.id, by });
}
/** Consent often arrives after the lead. A recent lead becomes callable then, for the event that brought it. */
export async function consentArrived(ctx, lead, by, now = Date.now()) {
  if (!(lead.created > now - AUTO_EXPIRY_DAYS * DAY)) return null;
  const r = await ctx.s.one("SELECT r.source_id,r.external_id,s.kind FROM voice_lead_receipts r JOIN voice_lead_sources s ON s.id=r.source_id WHERE r.lead_id=? ORDER BY r.at DESC LIMIT 1", lead.id);
  return r ? trigger(ctx, sourceTrigger(r.kind), lead, { ref: r.source_id + ":" + r.external_id, by }) : trigger(ctx, "new_lead", lead, { ref: lead.id, by });
}
export const sourceTrigger = (kind) => ({ meta: "meta_lead", website: "website" })[kind] || "new_lead";

/** A logged call that the customer made and nobody answered. */
export const isMissed = (r) => r.kind === "call" && r.direction === "Incoming" && /^\s*(missed|not answered|unanswered)/i.test(r.outcome || "") && !r.voiceCall;
export async function missedCall(env, leadId, ref, by) {
  const ctx = context(env), lead = await ctx.crm.find(leadId);
  return lead ? trigger(ctx, "missed_call", lead, { ref, by }) : null;
}

/** Finds follow-ups and callbacks whose time has come. Older than a day is a person's job, not a surprise call. */
export async function scanDue(env, now = Date.now()) {
  const ctx = context(env), { s, crm } = ctx;
  let queued = 0;
  for (const { id: ws } of await s.all("SELECT id FROM voice_workspaces WHERE status='active' AND (settings->'auto'->>'enabled')='true'")) {
    const w = await ctx.workspace(ws), keys = TASK_TRIGGERS.filter((k) => ruleFor(w, k)?.agent);
    if (!keys.length) continue;
    const rows = await s.all(
      `SELECT t.* FROM (SELECT id,kind,rev,data,CASE WHEN json_extract(data,'$.due') ~ '^[0-9]{1,15}$' THEN (json_extract(data,'$.due'))::bigint END AS due_at FROM records WHERE kind='task' AND coalesce(json_extract(data,'$.done'),'false')<>'true' AND coalesce(json_extract(data,'$.lead'),'')<>'' AND coalesce(json_extract(data,'$.workspace'),'main')=?) t
       WHERE t.due_at<=? AND t.due_at>? AND NOT EXISTS (SELECT 1 FROM voice_call_queue q WHERE q.workspace_id=? AND q.source_ref=t.id AND q.idempotency_key LIKE '%:'||t.due_at) ORDER BY t.due_at LIMIT 100`,
      ws, now, now - DAY, ws,
    );
    for (const row of rows) {
      const task = { ...JSON.parse(row.data), id: row.id }, call = task.voiceCall ? await s.one("SELECT outcome FROM voice_calls WHERE id=?", task.voiceCall) : null;
      // Other tasks an AI call created are promises that a person will do something.
      const key = call ? (call.outcome === "callback" ? "appointment_callback" : null) : "follow_up", rule = key && keys.includes(key) && ruleFor(w, key);
      if (!rule || (key === "follow_up" && !task.aiCall && !rule.everyTask)) continue;
      const lead = await crm.find(task.lead);
      if (!lead || workspaceOf(lead) !== ws) continue;
      const recent = key === "appointment_callback" && (await s.one("SELECT count(*) AS c_n FROM voice_call_queue WHERE workspace_id=? AND lead_id=? AND trigger=? AND attempts>0 AND created_at>?", ws, lead.id, key, now - 7 * DAY)).c_n;
      const ref = task.id + ":" + row.due_at;
      const r = recent >= MAX_CALLBACKS ? { blocked: "Asked for a callback " + MAX_CALLBACKS + " times this week. A person should call." } : await trigger(ctx, key, lead, { ref, at: now, final: true, sourceRef: task.id });
      if (recent >= MAX_CALLBACKS) await enqueue(ctx, { workspace: w, lead, agentId: rule.agent, mode: rule.mode, runAt: now, key: key + ":" + ref, by: "automation", trigger: key, ref: task.id, blocked: r.blocked, now });
      if (r?.queued) queued++;
      if (r?.blocked && rule.mode === "live") await ctx.notify(task.owner, "Please make this call yourself", task.title + ". The AI did not call: " + r.blocked, "lead", lead.id, now);
    }
  }
  return queued + (await scanReminders(ctx, now));
}
/** Confirmed appointments whose reminder is due. One made at shorter notice than the reminder time needs none. */
async function scanReminders(ctx, now) {
  const { s, crm } = ctx;
  let queued = 0;
  for (const { id: ws } of await s.all("SELECT id FROM voice_workspaces WHERE status='active' AND (settings->'auto'->>'enabled')='true'")) {
    const w = await ctx.workspace(ws), rule = ruleFor(w, "appointment_reminder");
    if (!rule?.agent) continue;
    const ahead = rule.leadMinutes * 60000;
    const rows = await s.all(
      `SELECT a.* FROM voice_appointments a WHERE a.workspace_id=? AND a.status='confirmed' AND a.starts_at>? AND a.starts_at<=? AND coalesce(a.decided_at,a.updated_at)<=a.starts_at-?
       AND NOT EXISTS (SELECT 1 FROM voice_call_queue q WHERE q.workspace_id=a.workspace_id AND q.source_ref=a.id AND q.trigger='appointment_reminder' AND q.idempotency_key LIKE '%:'||a.starts_at) ORDER BY a.starts_at LIMIT 100`,
      ws, now, now + ahead, ahead,
    );
    for (const a of rows) {
      const lead = await crm.find(a.lead_id), agent = await ctx.agent(rule.agent, ws);
      if (!lead || !agent || workspaceOf(lead) !== ws) continue;
      const ref = a.id + ":" + a.starts_at;
      let r;
      // An appointment from a simulation is not real, so nobody is telephoned about it.
      if (!canRemind(agent.config, lead.language) || (a.mode === "simulation" && !lead.demo)) {
        const blocked = a.mode === "simulation" && !lead.demo ? "The appointment comes from a simulation." : "The agent has no reminder wording in this customer’s language.";
        await enqueue(ctx, { workspace: w, lead, agentId: agent.id, mode: rule.mode, runAt: now, key: "appointment_reminder:" + ref, by: "automation", trigger: "appointment_reminder", ref: a.id, blocked, now });
        r = { blocked };
      } else r = await trigger(ctx, "appointment_reminder", lead, { ref, at: now, final: true, sourceRef: a.id });
      if (r?.queued) queued++;
      if (r?.blocked && rule.mode === "live") await ctx.notify(lead.owner, "Please remind " + lead.name + " yourself", "The AI did not call about the appointment: " + r.blocked, "lead", lead.id, now);
    }
  }
  return queued;
}

/**
 * Asked right before every try, in simulation and for real. Returns null when the call may go on, or
 * { reason } to drop it, { reason, hold } to keep it until a person resumes it, { reason, at } to try later.
 */
export async function autoHold(ctx, w, item, now) {
  const { s, crm } = ctx;
  if (item.trigger === "manual" || (item.trigger === "campaign" && item.mode === "simulation")) return null;
  const a = w.settings.auto, rule = a.triggers[item.trigger];
  if (!a.enabled) return { reason: "Automatic calling is switched off.", hold: true };
  if (a.paused) return { reason: "Automatic calling is paused.", at: now };
  if (!rule?.enabled) return { reason: "Automatic calls for “" + AUTO_TRIGGERS[item.trigger].label + "” are switched off.", hold: true };
  if (item.trigger === "campaign") return null;
  if (rule.mode !== item.mode) return { reason: "This rule was changed to " + (rule.mode === "live" ? "real calls" : "simulation") + " after the call was queued." };
  if (item.attempts === 0 && item.expires_at && now > item.expires_at) return { reason: "Too late: it waited more than " + AUTO_EXPIRY_DAYS + " days." };
  if (TASK_TRIGGERS.includes(item.trigger)) {
    const task = await crm.find(item.source_ref);
    if (!task || task.done) return { reason: "The follow-up was finished or removed." };
    if (item.attempts === 0 && !item.idempotency_key.endsWith(":" + task.due)) return { reason: "The follow-up was moved to another time." };
  }
  if (item.trigger === "appointment_reminder") {
    const p = await s.one("SELECT status,starts_at FROM voice_appointments WHERE id=? AND workspace_id=?", item.source_ref, w.id);
    if (p?.status !== "confirmed") return { reason: "The appointment is no longer confirmed." };
    if (!item.idempotency_key.endsWith(":" + p.starts_at)) return { reason: "The appointment was moved to another time." };
    if (p.starts_at <= now) return { reason: "The appointment time has passed." };
  }
  // Not for a callback or an appointment: the customer asked for those.
  if (item.attempts === 0 && !["appointment_callback", "appointment_reminder"].includes(item.trigger) && a.restHours) {
    const last = await s.one("SELECT 1 AS x FROM voice_calls WHERE workspace_id=? AND phone=? AND mode=? AND status<>'failed' AND started_at>? LIMIT 1", w.id, item.phone, item.mode, now - a.restHours * 3600000);
    if (last) return { reason: "This customer was already called in the last " + a.restHours + " hours." };
  }
  const day = startOfLocalDay(now, DEFAULT_ZONE);
  const today = await s.one("SELECT count(*) AS c_n FROM voice_calls c JOIN voice_call_queue q ON q.id=c.queue_id WHERE c.workspace_id=? AND q.trigger=? AND c.mode=? AND c.started_at>=?", w.id, item.trigger, item.mode, day);
  if (today.c_n >= rule.dailyLimit) return { reason: "Daily limit for this rule reached.", at: day + DAY };
  return null;
}

/** Closes the follow-up a call was made for once the customer was reached, or tells its owner that nobody was. */
export async function finishTask(ctx, item, call, now) {
  if (item.trigger === "appointment_reminder") {
    const last = item.attempts >= item.max_attempts, reminder = { attending: "coming", handoff: "change", callback: "change", appointment: "change", no_answer: "no_answer" }[call.outcome] || "unclear";
    if (reminder === "no_answer" && !last) return;
    const a = await ctx.s.one("UPDATE voice_appointments SET reminder=?,reminded_at=? WHERE id=? AND workspace_id=? RETURNING *", reminder, now, item.source_ref, item.workspace_id);
    const who = a && (await ctx.crm.find(a.lead_id)), task = a?.task_id && (await ctx.crm.find(a.task_id));
    // "change" is already passed on as a request for a person.
    const text = { coming: ["Coming to the appointment", " said they are coming."], unclear: ["Appointment reminder unclear", " did not clearly say whether they are coming."], no_answer: ["Appointment reminder not delivered", " did not answer the reminder. Please contact them yourself."] }[reminder];
    if (who && text) await ctx.notify(task?.owner || who.owner, text[0], who.name + text[1] + (call.mode === "simulation" ? " (simulation)" : ""), "lead", who.id, now);
    return;
  }
  if (!TASK_TRIGGERS.includes(item.trigger)) return;
  const task = await ctx.crm.find(item.source_ref), lead = await ctx.crm.find(item.lead_id);
  // A simulation changes only fictional leads.
  if (!task || task.done || !lead || (call.mode === "simulation" && !lead.demo)) return;
  if (REACHED.includes(call.outcome)) await ctx.crm.update({ ...task, done: true, updated: now, doneBy: "aivoice", doneCall: call.id }, now);
  else if (call.outcome === "no_answer" && item.attempts >= item.max_attempts) await ctx.notify(task.owner, "The AI could not reach " + lead.name, task.title + " is still open.", "lead", lead.id, now);
}
