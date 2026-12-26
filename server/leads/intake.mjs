// One way in for every enquiry, whatever its source. The business always comes from the verified connection that
// delivered the enquiry, never from its content. An enquiry is not permission to call.
import { MAIN_WORKSPACE } from "../../app/voice-config.mjs";
import { pipelineOf } from "../../app/config-studio.mjs";
import { phone as normal } from "../meta.mjs";
import { uid } from "../aivoice/store.mjs";
import { jobKey, jobStatement } from "../jobs.mjs";

const clip = (v, n) => String(v ?? "").trim().slice(0, n);
/** Campaign details a source may name. Anything else is dropped. */
export const attributionOf = (raw = {}) => Object.fromEntries(["campaign", "campaignId", "adset", "adsetId", "ad", "adId", "form", "formId", "page", "platform", "medium", "keyword"].map((k) => [k, clip(raw?.[k], 160)]).filter(([, v]) => v));

/** Notes one arrival. Returns false when this very enquiry was already taken in. */
export async function noteEnquiry(s, { business, lead = null, source, sourceId = "", externalId, status, detail = "", service = "", attribution = {}, at = Date.now(), now = Date.now() }) {
  return !!(await s.run(
    `INSERT INTO lead_enquiries(id,business_id,lead_id,source,source_id,external_id,status,detail,service,attribution,received_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)
     ON CONFLICT (business_id,source,source_id,external_id) DO UPDATE SET lead_id=excluded.lead_id,status=excluded.status,detail=excluded.detail,service=excluded.service,attribution=excluded.attribution,updated_at=excluded.updated_at
     WHERE lead_enquiries.status IN ('pending','failed') AND excluded.status<>lead_enquiries.status`,
    uid("le"), business, lead, source, sourceId, clip(externalId, 200), status, clip(detail, 300), clip(service, 200), JSON.stringify(attribution), at, now,
  ));
}
/**
 * Stores one enquiry and its lead in one transaction, together with the work that follows from it.
 * `event` is the automatic-calling rule this source belongs to. Returns { duplicate } or { lead, created, jobs }.
 */
export async function receiveLead(ctx, { business, source, sourceId = "", sourceName = "", externalId, person, channel, owner = "me", attribution = {}, event = "new_lead", by, seen = null, afterLead = null, now = Date.now() }) {
  const { s, crm, env } = ctx, phone = normal(person.phone), { config } = await ctx.config(business);
  const stmt = (sql, ...a) => env.DB.prepare(sql).bind(...a);
  return s.tx(async () => {
    await s.lock(business);
    if (seen && !(await seen())) return { duplicate: true };
    const known = phone ? await crm.byPhone(business, phone) : null, created = !known;
    if (!(await noteEnquiry(s, { business, lead: null, source, sourceId, externalId, status: "pending", now })) && !(await s.one("SELECT 1 AS x FROM lead_enquiries WHERE business_id=? AND source=? AND source_id=? AND external_id=? AND status IN ('pending','failed')", business, source, sourceId, clip(externalId, 200)))) return { duplicate: true };
    let lead = known;
    if (!lead) {
      lead = {
        id: uid("l"), kind: "lead", name: person.name, phone: phone ? "+" + phone : "", normalized: phone, email: person.email || "", city: person.city || "", company: person.company || "", service: person.service || "General enquiry", channel, stage: pipelineOf(config).first,
        value: 0, owner, permission: "Unknown", archived: false, tags: sourceName, created: now, stageHistory: [], ...(person.language ? { language: person.language } : {}), ...(business === MAIN_WORKSPACE ? {} : { workspace: business }),
      };
      await crm.insert(lead, now);
    }
    await noteEnquiry(s, { business, lead: lead.id, source, sourceId, externalId, status: created ? "created" : "repeat", detail: created ? "" : "The customer was already known.", service: person.service, attribution: attributionOf(attribution), now });
    await afterLead?.(lead);
    const jobs = [];
    const add = async (kind, key, payload) => {
      jobs.push(jobKey(kind, key));
      await jobStatement(stmt, { business, kind, key: jobKey(kind, key), payload, now }).run();
    };
    if (created) await add("record_event", lead.id + ":1", { trigger: "lead_created", id: lead.id, rev: 1, by: "AI Voice" });
    else if (lead.owner && lead.owner !== "me") await ctx.notify(lead.owner, "Your customer asked again", lead.name + (person.service ? ": " + person.service : "") + (sourceName ? " (" + sourceName + ")" : ""), "lead", lead.id, now, business);
    if (config.modules.aivoice.enabled) await add("lead_arrived", source + ":" + sourceId + ":" + externalId, { ids: [lead.id], key: event, ref: sourceId ? sourceId + ":" + externalId : lead.id, by });
    return { lead: { ...lead, rev: lead.rev || 1 }, created, jobs };
  });
}
