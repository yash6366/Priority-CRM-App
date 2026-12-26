// The lead queue, handovers, intake history and reports for the people of one business.
import { z } from "zod";
import { check } from "../meta.mjs";
import { AI_STATES } from "../../app/lead-lifecycle.mjs";
import { MAIN_WORKSPACE } from "../../app/voice-config.mjs";
import { isBusinessAdmin } from "../../app/config-studio.mjs";
import { context, factsOf } from "../aivoice/calls.mjs";
import { runJobs } from "../jobs.mjs";
import { refreshLeads } from "./lifecycle.mjs";
import { assignHandover, moveHandover } from "./handover.mjs";
import { salesPeople } from "./assignment.mjs";
import { businessReport, consolidate } from "./reports.mjs";

const DAY = 86400000;
const id = z.string().regex(/^[\w-]{1,120}$/);
const rev = z.number().int().positive();

export async function leads({ x, env, gate, owner, member, email, user, name, now, business }) {
  const ctx = context(env), { s } = ctx, ws = business || MAIN_WORKSPACE, a = gate.access;
  check(owner || gate.can("leads", "read"), "Your access does not include leads.");
  const admin = owner || isBusinessAdmin(member?.role), wide = owner || a.scope === "all", me = a.memberId;
  const view = (h) => ({ id: h.id, lead: h.lead_id, leadName: h.name || "", service: h.service || "", reason: h.reason, status: h.status, person: h.assigned_to, why: h.assigned_why, call: h.call_id, simulation: h.simulation, createdAt: h.created_at, assignedAt: h.assigned_at, acceptedAt: h.accepted_at, contactedAt: h.contacted_at, closedAt: h.closed_at, rev: h.rev });
  const HANDOVERS = "SELECT h.*,r.data::jsonb->>'name' AS name,r.data::jsonb->>'service' AS service FROM handovers h JOIN records r ON r.id=h.lead_id WHERE h.business_id=?";
  /** A handover is for its person, for people who see the customer anyway, and for those who assign. */
  const mayOpen = (h) => wide || h.assigned_to === me || gate.leadInScope(h.lead_id);
  const handover = async (key) => {
    const h = await s.one(HANDOVERS + " AND h.id=?", ws, id.parse(key));
    check(h && mayOpen(h), "This handover was not found.");
    return h;
  };
  const leadHere = async (key) => {
    const lead = await ctx.crm.find(id.parse(key));
    check(lead?.kind === "lead" && (lead.workspace || MAIN_WORKSPACE) === ws && gate.visible(lead), "Lead not found.");
    return lead;
  };
  const run = {
    /** Every lead this person may see, with the five separate statuses. */
    async queue() {
      await refreshLeads(ctx, { business: ws, now });
      const rows = await s.all("SELECT r.*,l.ai_state,l.ai_reason,l.call_state,l.assignment,l.attempts,l.next_at,l.since_at,(SELECT e.source FROM lead_enquiries e WHERE e.lead_id=r.id ORDER BY e.received_at LIMIT 1) AS source,(SELECT count(*) FROM lead_enquiries e WHERE e.lead_id=r.id) AS enquiries_n FROM records r JOIN lead_lifecycle l ON l.lead_id=r.id WHERE r.business_id=? AND r.kind='lead' AND coalesce(r.data::jsonb->>'archived','false')<>'true' ORDER BY l.since_at DESC LIMIT 20000", ws);
      const seen = rows.map((r) => ({ row: r, lead: { ...JSON.parse(r.data), id: r.id, kind: "lead" } })).filter((v) => gate.visible(v.lead));
      const counts = Object.fromEntries(Object.keys(AI_STATES).map((k) => [k, 0]));
      for (const v of seen) counts[v.row.ai_state]++;
      const state = x.state && Object.hasOwn(AI_STATES, x.state) ? x.state : null, group = x.group ? Object.keys(AI_STATES).filter((k) => AI_STATES[k].group === x.group) : null;
      const chosen = seen.filter((v) => (state ? v.row.ai_state === state : !group || group.includes(v.row.ai_state))), from = Math.max(0, Number(x.from) || 0);
      return {
        counts, total: chosen.length,
        leads: chosen.slice(from, from + 100).map(({ row: r, lead: l }) => ({ id: l.id, name: l.name, service: l.service, city: l.city, owner: l.owner, stage: l.stage, demo: l.demo === true, source: r.source || "", enquiries: r.enquiries_n, state: r.ai_state, reason: r.ai_reason, call: r.call_state, assignment: r.assignment, attempts: r.attempts, nextAt: r.next_at, since: r.since_at })),
      };
    },
    async lead() {
      const lead = await leadHere(x.id);
      await refreshLeads(ctx, { lead: lead.id, now });
      const l = await s.one("SELECT * FROM lead_lifecycle WHERE lead_id=?", lead.id);
      return {
        status: { ai: l.ai_state, reason: l.ai_reason, call: l.call_state, assignment: l.assignment, stage: lead.stage, attempts: l.attempts, nextAt: l.next_at, since: l.since_at },
        history: (await s.all("SELECT from_state,to_state,reason,at FROM lead_state_history WHERE lead_id=? ORDER BY at DESC,id LIMIT 50", lead.id)).map((h) => ({ from: h.from_state, to: h.to_state, reason: h.reason, at: h.at })),
        enquiries: (await s.all("SELECT source,status,service,attribution,received_at FROM lead_enquiries WHERE lead_id=? ORDER BY received_at DESC LIMIT 50", lead.id)).map((e) => ({ source: e.source, status: e.status, service: e.service, attribution: e.attribution, at: e.received_at })),
        handovers: (await s.all(HANDOVERS + " AND h.lead_id=? ORDER BY h.created_at DESC LIMIT 20", ws, lead.id)).map(view),
      };
    },
    async handovers() {
      const open = x.closed === true ? "h.status='closed'" : "h.status<>'closed'";
      const list = (await s.all(HANDOVERS + ` AND ${open} ORDER BY h.status='unassigned' DESC,h.created_at DESC LIMIT 300`, ws)).filter(mayOpen);
      return { handovers: list.map(view), mayAssign: wide && (owner || gate.can("leads", "edit")), people: wide ? (await salesPeople(ctx, ws)).map((m) => ({ id: m.id, name: m.name, role: m.role, available: m.work?.available !== false })) : [] };
    },
    /** What the customer said, what the AI concluded and who gets it. The parts are kept apart on purpose. */
    async handover() {
      const h = await handover(x.id), lead = await ctx.crm.find(h.lead_id), mine = h.assigned_to === me || admin || gate.voice("transcripts");
      const call = h.call_id && (await s.one("SELECT c.id,c.mode,c.language,c.outcome,c.seconds,c.started_at,m.summary,t.turns FROM voice_calls c LEFT JOIN voice_summaries m ON m.call_id=c.id LEFT JOIN voice_transcripts t ON t.call_id=c.id WHERE c.id=? AND c.workspace_id=?", h.call_id, ws));
      return {
        handover: view(h),
        lead: { id: lead.id, name: lead.name, phone: lead.phone, service: lead.service, city: lead.city, company: lead.company, stage: lead.stage, owner: lead.owner },
        call: call && { id: call.id, simulation: call.mode === "simulation", language: call.language, outcome: call.outcome, seconds: call.seconds, at: call.started_at },
        // Each fact with the customer's own sentence. Suggestions of the AI are marked and never called facts.
        facts: call ? await factsOf(s, ws, call.id) : [],
        summary: call?.summary || null,
        transcript: mine ? call?.turns || [] : null,
      };
    },
    async assign() {
      check(wide && (owner || gate.can("leads", "edit")), "Only a manager or the business admin can assign customers.");
      const r = await assignHandover(ctx, { business: ws, id: id.parse(x.id), person: id.parse(x.person), rev: rev.parse(x.rev), by: email, byName: name, now });
      await refreshLeads(ctx, { business: ws, now });
      return r;
    },
    async move() {
      const h = await handover(x.id), to = z.enum(["accepted", "contacted", "closed"]).parse(x.to);
      check(h.assigned_to === me || wide, "This customer is with a colleague.");
      const r = await moveHandover(ctx, { business: ws, id: h.id, rev: rev.parse(x.rev), to, by: email, now });
      await refreshLeads(ctx, { lead: h.lead_id, now });
      return r;
    },
    /** What arrived and what became of it. */
    async intake() {
      check(wide, "Only people who see all leads can open the intake history.");
      const rows = await s.all("SELECT e.*,r.data::jsonb->>'name' AS name FROM lead_enquiries e LEFT JOIN records r ON r.id=e.lead_id WHERE e.business_id=? ORDER BY e.received_at DESC LIMIT 200", ws);
      return { enquiries: rows.map((e) => ({ id: e.id, lead: e.lead_id, leadName: e.name || "", source: e.source, status: e.status, detail: e.detail, service: e.service, attribution: e.attribution, at: e.received_at })) };
    },
    async jobs() {
      check(admin, "Only the business admin can see background work.");
      const rows = await s.all("SELECT id,kind,state,attempts,max_attempts,run_at,error,updated_at FROM jobs WHERE business_id=? AND state<>'done' ORDER BY state='failed' DESC,updated_at DESC LIMIT 100", ws);
      const counts = await s.all("SELECT state,count(*) AS all_n FROM jobs WHERE business_id=? GROUP BY state", ws);
      return { jobs: rows.map((j) => ({ id: j.id, kind: j.kind, state: j.state, attempts: j.attempts, max: j.max_attempts, runAt: j.run_at, error: j.error, at: j.updated_at })), counts: Object.fromEntries(counts.map((c) => [c.state, c.all_n])) };
    },
    async job_retry() {
      check(admin, "Only the business admin can repeat background work.");
      const j = await s.one("UPDATE jobs SET state='queued',attempts=0,run_at=?,error='',updated_at=? WHERE id=? AND business_id=? AND state='failed' RETURNING dedupe_key", now, now, id.parse(x.id), ws);
      check(j, "Only failed work can be repeated.");
      await s.audit(ws, email, "Repeated background work", x.id, {}, now);
      const [r] = await runJobs(env, { keys: [j.dedupe_key], now });
      return { ok: !!r?.ok };
    },
    async job_cancel() {
      check(admin, "Only the business admin can cancel background work.");
      check(await s.run("UPDATE jobs SET state='cancelled',updated_at=? WHERE id=? AND business_id=? AND state IN ('queued','failed')", now, id.parse(x.id), ws), "This work is already running or finished.");
      await s.audit(ws, email, "Cancelled background work", x.id, {}, now);
      return { ok: true };
    },
    /** One business, or all of them side by side for the Super Admin. */
    async report() {
      check(wide, "Reports need access to all records.");
      const to = Math.min(Number(x.to) || now, now) + 1, from = Math.max(to - 366 * DAY, Number(x.from) || to - 30 * DAY);
      check(from < to, "Choose a valid period.");
      if (x.all === true) {
        check(owner, "Only the Super Admin can compare businesses.");
        const rows = [];
        for (const b of await s.all("SELECT id,name,status FROM voice_workspaces ORDER BY id<>'main',lower(name)")) rows.push({ id: b.id, name: b.name, status: b.status, ...(await businessReport(ctx, b.id, { from, to })) });
        return { from, to, businesses: rows, total: consolidate(rows) };
      }
      return { from, to, business: await businessReport(ctx, ws, { from, to }) };
    },
  };
  check(Object.hasOwn(run, x.action), "Unknown lead action.");
  return run[x.action]();
}
