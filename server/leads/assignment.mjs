// Decides which employee gets a qualified customer. Only people of the same business are ever considered.
import { MAIN_WORKSPACE } from "../../app/voice-config.mjs";
import { isBusinessAdmin, memberAccess } from "../../app/config-studio.mjs";

const same = (a, b) => String(a).trim().toLowerCase() === String(b).trim().toLowerCase();
/** Everyone who can take a customer over: enabled, can work with leads, and not marked as away. */
export async function salesPeople(ctx, business) {
  const { config } = await ctx.config(business);
  const rows = await ctx.s.all("SELECT * FROM records WHERE kind='member' AND business_id=? ORDER BY id", business);
  return rows.map((r) => ({ ...JSON.parse(r.data), id: r.id, kind: "member", rev: r.rev })).filter((m) => m.enabled && !["Client", "Accounts"].includes(m.role) && memberAccess(m, config).modules.leads.read && memberAccess(m, config).modules.leads.edit);
}
/**
 * Returns { id, why } or { why } when nobody fits. Order: a named person, the customer's own salesperson, then the
 * business rule. Language and service only exclude people who listed theirs; an empty list means "any".
 */
export async function chooseEmployee(ctx, { w, lead, language = "", service = "", named = "" }) {
  const cfg = w.settings.crm, rule = { mode: "auto", team: "", matchLanguage: true, matchService: true, ...cfg.assignment };
  const people = await salesPeople(ctx, w.id), by = (id) => people.find((p) => p.id === id), here = (m) => m.work?.available !== false;
  if (named === "me" && w.id === MAIN_WORKSPACE) return { id: "me", why: "Named in the agent" };
  if (named && by(named) && here(by(named))) return { id: named, why: "Named in the agent" };
  if (rule.mode === "manual") return { why: "This business assigns by hand." };
  if (by(lead.owner) && here(by(lead.owner))) return { id: lead.owner, why: "Already looks after this customer" };
  if (rule.mode === "auto") {
    if (cfg.assignTo && by(cfg.assignTo) && here(by(cfg.assignTo))) return { id: cfg.assignTo, why: "Named in the settings" };
    // In the agency's own business the Super Admin sells too. Elsewhere the Business Admin decides.
    return w.id === MAIN_WORKSPACE ? { id: "me", why: "No other person is set" } : { why: "Nobody is named in the settings." };
  }
  // Business admins hand out customers. They get one themselves only by name or by hand.
  let list = people.filter((m) => here(m) && !isBusinessAdmin(m.role));
  if (rule.team) list = list.filter((m) => same(m.access?.team || "", rule.team));
  if (!list.length) return { why: rule.team ? "Nobody in team " + rule.team + " is available." : "Nobody is available." };
  if (rule.matchLanguage && language) list = list.filter((m) => !m.work?.languages?.length || m.work.languages.some((l) => same(l, language)));
  if (!list.length) return { why: "Nobody available speaks " + language + "." };
  const wanted = service || lead.service;
  if (rule.matchService && wanted) list = list.filter((m) => !m.work?.services?.length || m.work.services.some((x) => same(x, wanted)));
  if (!list.length) return { why: "Nobody available handles " + wanted + "." };
  const load = new Map((await ctx.s.all("SELECT assigned_to,count(*) FILTER (WHERE status IN ('assigned','accepted')) AS open_n,max(assigned_at) AS last_at FROM handovers WHERE business_id=? AND assigned_to IS NOT NULL GROUP BY assigned_to", w.id)).map((r) => [r.assigned_to, r]));
  const open = (m) => load.get(m.id)?.open_n || 0, last = (m) => load.get(m.id)?.last_at || 0, first = (m) => m.work?.priority || 2;
  list = list.filter((m) => !m.work?.maxOpen || open(m) < m.work.maxOpen);
  if (!list.length) return { why: "Everyone suitable has reached their limit of open customers." };
  list.sort((a, b) => first(a) - first(b) || (rule.mode === "least_busy" ? open(a) - open(b) : 0) || last(a) - last(b) || (a.id < b.id ? -1 : 1));
  return { id: list[0].id, why: rule.mode === "least_busy" ? "Fewest open customers" : "Next in turn" };
}
