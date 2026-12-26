// Figures for one business or for all of them, counted from stored records only. Simulated calls are counted apart.
import { stageOutcome } from "../../app/config-studio.mjs";

const pct = (part, whole) => (whole ? Math.round((part / whole) * 1000) / 10 : null);
const median = (list) => (list.length ? [...list].sort((a, b) => a - b)[Math.floor((list.length - 1) / 2)] : null);

/** One business over a period. */
export async function businessReport(ctx, business, { from, to }) {
  const { s } = ctx, { config } = await ctx.config(business);
  const span = [business, from, to], count = async (sql, ...a) => (await s.one(sql, ...a)).c_n;
  const won = config.pipelines[0].stages.filter((x) => stageOutcome(x) === "won").map((x) => x.name);
  const wonSql = won.length ? `r.data::jsonb->>'stage' IN (${won.map(() => "?").join(",")})` : "false";
  const [sources, leads, converted, calls, attempts, handovers, handoverWon, tasks, campaigns, usage, states] = await Promise.all([
    s.all("SELECT source,count(*) AS all_n,count(*) FILTER (WHERE status='created') AS new_n,count(*) FILTER (WHERE status='repeat') AS repeat_n,count(*) FILTER (WHERE status='failed') AS failed_n FROM lead_enquiries WHERE business_id=? AND received_at>=? AND received_at<? GROUP BY source ORDER BY all_n DESC", ...span),
    count("SELECT count(*) AS c_n FROM records r WHERE r.business_id=? AND r.kind='lead' AND (r.data::jsonb->>'created')::numeric>=? AND (r.data::jsonb->>'created')::numeric<?", ...span),
    count(`SELECT count(*) AS c_n FROM records r WHERE r.business_id=? AND r.kind='lead' AND (r.data::jsonb->>'created')::numeric>=? AND (r.data::jsonb->>'created')::numeric<? AND ${wonSql}`, ...span, ...won),
    s.all("SELECT mode,outcome,status,count(*) AS all_n,coalesce(sum(seconds),0) AS seconds_n FROM voice_calls WHERE workspace_id=? AND started_at>=? AND started_at<? GROUP BY mode,outcome,status", ...span),
    s.all("SELECT mode,count(DISTINCT lead_id) AS leads_n,count(*) AS calls_n FROM voice_calls WHERE workspace_id=? AND started_at>=? AND started_at<? AND direction='outbound' GROUP BY mode", ...span),
    s.all("SELECT lead_id,status,assigned_at,accepted_at,contacted_at,simulation FROM handovers WHERE business_id=? AND created_at>=? AND created_at<?", ...span),
    count(`SELECT count(DISTINCT h.lead_id) AS c_n FROM handovers h JOIN records r ON r.id=h.lead_id WHERE h.business_id=? AND h.created_at>=? AND h.created_at<? AND NOT h.simulation AND ${wonSql}`, ...span, ...won),
    s.one("SELECT count(*) AS all_n,count(*) FILTER (WHERE r.data::jsonb->>'done'='true') AS done_n,count(*) FILTER (WHERE r.data::jsonb->>'done'<>'true' AND (r.data::jsonb->>'due')::numeric<?) AS late_n FROM records r WHERE r.business_id=? AND r.kind='task' AND (r.data::jsonb->>'due')::numeric>=? AND (r.data::jsonb->>'due')::numeric<?", Math.min(Date.now(), to), ...span),
    s.all("SELECT c.id,c.name,c.status,c.mode,(SELECT count(*) FROM voice_campaign_leads l WHERE l.campaign_id=c.id) AS leads_n,(SELECT count(*) FROM voice_calls k WHERE k.campaign_id=c.id AND k.started_at>=? AND k.started_at<?) AS calls_n,(SELECT count(*) FROM voice_calls k WHERE k.campaign_id=c.id AND k.started_at>=? AND k.started_at<? AND k.outcome IN ('qualified','appointment')) AS qualified_n FROM voice_campaigns c WHERE c.workspace_id=? ORDER BY c.updated_at DESC LIMIT 50", from, to, from, to, business),
    s.all("SELECT mode,coalesce(sum(seconds),0) AS seconds_n,coalesce(sum(cost_minor),0) AS cost_minor FROM voice_usage WHERE workspace_id=? AND at>=? AND at<? GROUP BY mode", ...span),
    s.all("SELECT ai_state,count(*) AS all_n FROM lead_lifecycle WHERE business_id=? GROUP BY ai_state", business),
  ]);
  const ai = (mode) => {
    const rows = calls.filter((c) => c.mode === mode), n = (f) => rows.filter(f).reduce((t, r) => t + r.all_n, 0), talked = n((r) => r.seconds_n > 0), qualified = n((r) => ["qualified", "appointment"].includes(r.outcome));
    return { calls: n(() => true), leads: attempts.find((a) => a.mode === mode)?.leads_n || 0, talked, qualified, qualificationRate: pct(qualified, talked), outcomes: Object.fromEntries([...new Set(rows.map((r) => r.outcome || "unfinished"))].map((o) => [o, n((r) => (r.outcome || "unfinished") === o)])), minutes: Math.round((usage.find((u) => u.mode === mode)?.seconds_n || 0) / 60), costMinor: usage.find((u) => u.mode === mode)?.cost_minor || 0 };
  };
  const live = ai("live"), real = handovers.filter((h) => !h.simulation), waits = real.filter((h) => h.contacted_at && h.assigned_at).map((h) => h.contacted_at - h.assigned_at);
  return {
    leads, converted, conversionRate: pct(converted, leads),
    sources: sources.map((r) => ({ source: r.source, enquiries: r.all_n, created: r.new_n, repeat: r.repeat_n, failed: r.failed_n })),
    ai: live, simulation: ai("simulation"),
    handovers: { all: real.length, simulated: handovers.length - real.length, unassigned: real.filter((h) => h.status === "unassigned").length, contacted: real.filter((h) => h.contacted_at).length, rate: pct(real.length, live.qualified), responseMinutes: waits.length ? Math.round(median(waits) / 60000) : null, won: handoverWon, wonRate: pct(handoverWon, new Set(real.map((h) => h.lead_id)).size) },
    tasks: { all: tasks.all_n, done: tasks.done_n, late: tasks.late_n, completion: pct(tasks.done_n, tasks.all_n) },
    campaigns: campaigns.map((c) => ({ id: c.id, name: c.name, status: c.status, mode: c.mode, leads: c.leads_n, calls: c.calls_n, qualified: c.qualified_n })),
    states: Object.fromEntries(states.map((r) => [r.ai_state, r.all_n])),
  };
}
/** Sums that may be added up. Rates and middle values are worked out again, never averaged. */
export function consolidate(rows) {
  const sum = (f) => rows.reduce((t, r) => t + (f(r) || 0), 0), leads = sum((r) => r.leads), converted = sum((r) => r.converted), qualified = sum((r) => r.ai.qualified), talked = sum((r) => r.ai.talked), all = sum((r) => r.handovers.all), done = sum((r) => r.tasks.done), tasks = sum((r) => r.tasks.all);
  return { leads, converted, conversionRate: pct(converted, leads), aiCalls: sum((r) => r.ai.calls), simulated: sum((r) => r.simulation.calls), qualified, qualificationRate: pct(qualified, talked), handovers: all, unassigned: sum((r) => r.handovers.unassigned), handoverRate: pct(all, qualified), tasks, tasksDone: done, completion: pct(done, tasks), costMinor: sum((r) => r.ai.costMinor) };
}
