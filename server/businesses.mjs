// Businesses and memberships. A business is a row of voice_workspaces (view: businesses). A membership is the
// employee's member record in that business; the sign-in account is separate and is matched by its e-mail, so one
// person can have different roles in several businesses. The business of a request is always decided here.
import { z } from "zod";
import { STUDIO_CONFIG_ID, defaultStudioConfig, isBusinessAdmin, normalizeStudioConfig } from "../app/config-studio.mjs";
import { MAIN_WORKSPACE, defaultWorkspaceSettings } from "../app/voice-config.mjs";
import { businessId as PROFILE_ID, tones } from "../app/workflows.mjs";
import { check } from "./meta.mjs";

/** Settings and profile of a business. The first business keeps the ids that every installed app already knows. */
export const configId = (business) => (business === MAIN_WORKSPACE ? STUDIO_CONFIG_ID : STUDIO_CONFIG_ID + "_" + business);
export const profileId = (business) => (business === MAIN_WORKSPACE ? PROFILE_ID : PROFILE_ID + "_" + business);
export const isConfigId = (id) => String(id).startsWith(STUDIO_CONFIG_ID) || String(id).startsWith(PROFILE_ID);

/** The settings that apply in a business: its own, or those of the first business until it has its own. */
export async function businessConfig(find, business = MAIN_WORKSPACE) {
  const own = await find(configId(business)), row = own?.kind === "studio_config" ? own : business === MAIN_WORKSPACE ? null : await find(STUDIO_CONFIG_ID);
  return { row: row?.kind === "studio_config" ? row : null, config: row?.kind === "studio_config" ? normalizeStudioConfig(row.config) : defaultStudioConfig() };
}
export async function businessProfileOf(find, business = MAIN_WORKSPACE) {
  const own = await find(profileId(business)), row = own?.kind === "profile" ? own : business === MAIN_WORKSPACE ? null : await find(PROFILE_ID);
  return row?.kind === "profile" ? row : null;
}

/** The query behind live updates. Always one business, except for the Super Admin's view of everything. */
export function liveQuery(business, owner) {
  check(business || owner, "Choose a business.", "business_unavailable");
  if (business) check(/^[\w-]+$/.test(business), "Choose a business.", "business_unavailable");
  return "SELECT id, kind, data, rev, updated FROM records WHERE " + (business ? "business_id = '" + business + "'" : "true") + (owner ? "" : " AND kind <> 'blueprint'") + " ORDER BY id";
}
/** Enabled memberships of one sign-in e-mail, first business first. Deactivated businesses are left out. */
export async function membershipsOf(all, email) {
  const rows = await all(
    "SELECT r.*,b.name AS business_name,b.status AS business_status FROM records r JOIN voice_workspaces b ON b.id=r.business_id WHERE r.kind='member' AND lower(r.data::jsonb->>'email')=? AND r.data::jsonb->'enabled'='true'::jsonb ORDER BY r.business_id<>'main',b.created_at,r.id",
    email,
  );
  return rows.map((r) => ({ business: r.business_id, name: r.business_name, active: r.business_status === "active", member: { ...JSON.parse(r.data), id: r.id, kind: "member", rev: r.rev } }));
}
/** Tells an app that the business it had open is no longer open to this person. */
const CLOSED = "business_unavailable";
/**
 * Decides the business of a request. `wanted` is only a wish: an employee gets it when they are a member of it, the
 * Super Admin when it exists. Without a wish an employee works in their first business and the Super Admin sees all.
 */
export async function resolveBusiness({ all, one, owner, email, wanted }) {
  const asked = wanted ? z.string().regex(/^[\w-]{1,100}$/).parse(wanted) : "";
  if (owner) {
    if (!asked) return { business: null, member: null, memberships: [] };
    const b = await one("SELECT id,name,status FROM voice_workspaces WHERE id=?", asked);
    check(b, "This business does not exist.", CLOSED);
    return { business: b.id, member: null, memberships: [] };
  }
  const memberships = await membershipsOf(all, email);
  if (!memberships.length) return { business: null, member: null, memberships };
  const open = memberships.filter((m) => m.active), m = asked ? open.find((x) => x.business === asked) : open[0];
  check(open.length, "This business is suspended. Ask the Super Admin.", CLOSED);
  check(m, "You are not a member of this business.", CLOSED);
  return { business: m.business, member: m.member, memberships };
}

const line = z.string().trim();
export const businessSchema = z.object({
  name: line.min(2).max(80),
  services: z.array(line.min(1).max(80)).min(1).max(30),
  accent: z.enum(tones).default(tones[0]),
  copyFrom: z.string().regex(/^[\w-]{0,100}$/).default(""), // Whose pipeline, fields and roles to start with. Never people, leads or credentials.
  aivoice: z.boolean().default(true),
});
/** Creates a business with its own settings and profile. Returns its id. */
export async function createBusiness({ stmt, one, all, find, transaction, email, now }, raw) {
  const d = businessSchema.parse(raw), id = "ws_" + crypto.randomUUID().replaceAll("-", "");
  check(!(await one("SELECT id FROM voice_workspaces WHERE lower(name)=lower(?)", d.name)), "A business with this name exists.");
  check(new Set(d.services.map((s) => s.toLowerCase())).size === d.services.length, "Remove duplicate products or services.");
  if (d.copyFrom) check(await one("SELECT id FROM voice_workspaces WHERE id=?", d.copyFrom), "The business to copy does not exist.");
  const base = d.copyFrom ? (await businessConfig(find, d.copyFrom)).config : defaultStudioConfig();
  // Rules name people and stages of the other business, so they stay behind.
  const config = normalizeStudioConfig({ ...base, automations: [], branding: { ...defaultStudioConfig().branding, companyName: d.name, appName: base.branding.appName }, modules: { ...base.modules, aivoice: { ...base.modules.aivoice, enabled: d.aivoice } } });
  const settings = defaultWorkspaceSettings();
  settings.branding.name = d.name;
  settings.crm.assignment.mode = "round_robin";
  const record = (rid, kind, data) => stmt("INSERT INTO records(id,kind,data,updated) VALUES(?,?,?,?)", rid, kind, JSON.stringify({ id: rid, kind, created: now, updated: now, workspace: id, config: data }), now).run();
  await transaction(async () => {
    await stmt("INSERT INTO voice_workspaces(id,name,settings,created_at,updated_at) VALUES(?,?,?,?,?)", id, d.name, JSON.stringify(settings), now, now).run();
    await record(configId(id), "studio_config", config);
    await record(profileId(id), "profile", { name: d.name, owner: (await find(profileId(MAIN_WORKSPACE)))?.config?.owner || "Super Admin", accent: d.accent, services: d.services });
    await stmt("INSERT INTO voice_audit_logs(id,workspace_id,actor,action,target,detail,at) VALUES(?,?,?,?,?,'{}',?)", "va_" + crypto.randomUUID(), id, email, "Created business", d.name, now).run();
    await stmt("INSERT INTO actions(id,actor,what,at,state,business_id) VALUES(?,?,?,?,'saved',?)", crypto.randomUUID(), email, "Created business " + d.name, now, id).run();
  });
  return id;
}

/** Super Admin only: list, create, rename, activate and deactivate. */
export async function businesses({ x, owner, stmt, one, all, find, transaction, email, now }) {
  check(owner, "Only the Super Admin can manage businesses.");
  if (x.action === "list") {
    const rows = await all(
      `SELECT b.id,b.name,b.status,b.rev,b.created_at,
        (SELECT count(*) FROM records r WHERE r.business_id=b.id AND r.kind='lead') AS leads,
        (SELECT count(*) FROM handovers h WHERE h.business_id=b.id AND h.status='unassigned') AS waiting,
        (SELECT count(*) FROM voice_agents a WHERE a.workspace_id=b.id AND a.status<>'archived') AS agents
       FROM voice_workspaces b ORDER BY b.id<>'main',lower(b.name)`,
    );
    const people = (await all("SELECT id,business_id,data FROM records WHERE kind='member'")).map((r) => ({ ...JSON.parse(r.data), id: r.id, business: r.business_id }));
    return {
      businesses: rows.map((r) => {
        const team = people.filter((p) => p.business === r.id);
        return { id: r.id, name: r.name, status: r.status, rev: r.rev, createdAt: Number(r.created_at), leads: Number(r.leads), waiting: Number(r.waiting), agents: Number(r.agents), people: team.filter((p) => p.enabled).length, admins: team.filter((p) => p.enabled && isBusinessAdmin(p.role)).map((p) => ({ id: p.id, name: p.name, email: p.email })) };
      }),
    };
  }
  if (x.action === "create") return { id: await createBusiness({ stmt, one, all, find, transaction, email, now }, x.data) };
  if (x.action === "update") {
    const b = await one("SELECT * FROM voice_workspaces WHERE id=?", z.string().max(100).parse(x.id));
    check(b, "This business does not exist.");
    const d = z.object({ name: line.min(2).max(80).optional(), status: z.enum(["active", "suspended"]).optional() }).parse(x.data);
    check(!(d.status === "suspended" && b.id === MAIN_WORKSPACE), "The first business cannot be deactivated.");
    if (d.name) check(!(await one("SELECT id FROM voice_workspaces WHERE lower(name)=lower(?) AND id<>?", d.name, b.id)), "A business with this name exists.");
    await transaction(async () => {
      const r = await stmt("UPDATE voice_workspaces SET name=?,status=?,rev=rev+1,updated_at=? WHERE id=? AND rev=?", d.name || b.name, d.status || b.status, now, b.id, x.rev ?? -1).run();
      check(r.meta.changes, "This changed somewhere else. Refresh and try again.");
      // Waiting calls stop with the business. They need a person to resume them.
      if (d.status === "suspended" && b.status !== "suspended") await stmt("UPDATE voice_call_queue SET state='suspended',reason='Business deactivated',lease_token=NULL,updated_at=? WHERE workspace_id=? AND state IN ('queued','leased')", now, b.id).run();
      await stmt("INSERT INTO actions(id,actor,what,at,state,business_id) VALUES(?,?,?,?,'saved',?)", crypto.randomUUID(), email, d.status && d.status !== b.status ? (d.status === "active" ? "Activated business " : "Deactivated business ") + b.name : "Edited business " + (d.name || b.name), now, b.id).run();
    });
    return { ok: true };
  }
  check(false, "Unknown business action.");
}
