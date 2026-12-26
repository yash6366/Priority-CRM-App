// What each kind of background job does. Every one of them may run twice and then changes nothing the second time.
import { handleJob } from "./jobs.mjs";
import { automate, context, enrolNewLeads } from "./aivoice/calls.mjs";
import { leadsArrived, missedCall } from "./aivoice/auto.mjs";
import { fetchMetaLead } from "./aivoice/hooks.mjs";

/** The business rules of a saved record. Each rule remembers for which revision it already ran. */
handleJob("record_event", async (env, { payload: p }, now) => {
  const ctx = context(env), record = await ctx.crm.find(p.id);
  return record ? automate(ctx, p.trigger, { ...record, eventRev: p.rev }, p.previous || null, now, p.by, p.actor) : null;
});
/** New leads meet running campaigns and the automatic-calling rules. An imported list never sets off a call for every row. */
handleJob("lead_arrived", async (env, { payload: p }) => {
  const ctx = context(env), leads = (await Promise.all(p.ids.map((id) => ctx.crm.find(id)))).filter(Boolean);
  if (p.imported) await enrolNewLeads(env, leads, p.by);
  else await leadsArrived(env, leads, p.by, { key: p.key || "new_lead", ref: p.ref || null });
});
handleJob("missed_call", (env, { payload: p }) => missedCall(env, p.lead, p.ref, p.by));
/** A lead form entry Meta told us about but could not hand over at that moment. */
handleJob("meta_lead", (env, { payload: p }) => fetchMetaLead(context(env), p.source, p.id, p.attribution));
