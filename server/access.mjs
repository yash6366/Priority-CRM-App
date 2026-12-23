// Configurable, server-enforced record access shared by the web app and the Android app.
//
// Scope    own  = records assigned to the employee (and customers they own)
//          team = records of members sharing the same non-empty `team`, plus their own
//          all  = every business record
// Modules  leads (incl. notes), tasks, calls, inbox (messages, snippets), social (posts), workflows (records)
// Actions  create, read, edit, delete (delete also covers archiving a lead), export
//
// Unconfigured Sales and Social media roles receive own-scope least privilege.
// Sensitive call-review capabilities are separately opt-in for employees.
import { z } from "zod";
import { check } from "./meta.mjs";

export const modules = ["leads", "tasks", "calls", "inbox", "social", "workflows"];
export const actions = ["create", "read", "edit", "delete", "export"];
export const scopes = ["own", "team", "all"];
const flags = z.object(Object.fromEntries(actions.map((a) => [a, z.boolean()])));
export const callReviewActions = ["listen", "transcript", "aiReview", "download"];
const callFlags = flags.extend(Object.fromEntries(callReviewActions.map((a) => [a, z.boolean().default(false)])));
export const accessSchema = z.object({
  scope: z.enum(scopes).default("all"),
  team: z.string().trim().max(60).default(""),
  modules: z.object(Object.fromEntries(modules.map((m) => [m, (m === "calls" ? callFlags : flags).optional()]))).default({}),
});
const full = (sensitive = false) => Object.fromEntries([...actions, ...(sensitive ? callReviewActions : [])].map((a) => [a, true]));
const allow = (...allowed) => Object.fromEntries([...actions, ...callReviewActions].map((a) => [a, allowed.includes(a)]));

/** Least-privilege defaults for members without an explicit access configuration. */
export function defaultAccessForRole(role) {
  if (role === "Manager") {
    return { scope: "all", team: "", modules: Object.fromEntries(modules.map((m) => [m, full(m === "calls")])) };
  }
  if (role === "Social media") {
    return {
      scope: "own",
      team: "",
      modules: {
        leads: allow("read"),
        tasks: allow("create", "read", "edit"),
      calls: allow("read"),
        inbox: allow("create", "read", "edit"),
        social: allow("create", "read", "edit"),
        workflows: allow("read"),
      },
    };
  }
  return {
    scope: "own",
    team: "",
    modules: {
      leads: allow("create", "read", "edit"),
      tasks: allow("create", "read", "edit"),
      calls: allow("create", "read", "edit"),
      inbox: allow("create", "read", "edit"),
      social: allow("read"),
      workflows: allow("create", "read", "edit"),
    },
  };
}

export const moduleOf = (kind) =>
  ({ lead: "leads", note: "leads", task: "tasks", call: "calls", msg: "inbox", snippet: "inbox", post: "social", workitem: "workflows", workflow: "workflows" })[kind] || null;

/** Resolved access for a signed-in principal. `memberId` is the value used in record `owner` fields. */
export function resolve(owner, member, members = [], studioConfig = null) {
  if (owner) return { owner: true, memberId: "me", scope: "all", team: "", modules: Object.fromEntries(modules.map((m) => [m, full(m === "calls")])) };
  const hasExplicit = !!member?.access;
  let cfg;
  if (hasExplicit) {
    cfg = accessSchema.parse(member.access);
  } else {
    const customRole = Array.isArray(studioConfig?.roles)
      ? studioConfig.roles.find((r) => r.name === member?.role && r.name !== "Owner")
      : null;
    if (customRole) {
      cfg = accessSchema.parse({ scope: customRole.scope, team: "", modules: customRole.modules || {} });
    } else {
      cfg = defaultAccessForRole(member?.role);
    }
  }
  const mods = Object.fromEntries(modules.map((m) => [m, { ...full(m === "calls" && !hasExplicit), ...(cfg.modules[m] || {}) }]));
  // Reading is required for any other action on a module.
  for (const m of modules) if (!mods[m].read) for (const a of actions) mods[m][a] = false;
  const team = new Set([member.id]);
  if (cfg.scope === "team" && cfg.team)
    for (const p of members) if (p.enabled && (p.access?.team || "") === cfg.team) team.add(p.id);
  return { owner: false, memberId: member.id, scope: cfg.scope, team: cfg.team, modules: mods, teamIds: [...team] };
}

/** Public form sent to clients (no internal sets). */
export const describe = (a) => ({ scope: a.scope, team: a.team, modules: a.modules });

export function policy(a, leadOwners, userId, enabledModules = null) {
  const ownerInScope = (o) => a.scope === "all" || (a.scope === "own" ? o === a.memberId : a.teamIds.includes(o));
  const leadInScope = (id) => a.scope === "all" || (leadOwners.has(id) && ownerInScope(leadOwners.get(id)));
  const moduleEnabled = (m) => !enabledModules || enabledModules[m]?.enabled !== false;
  const can = (module, action) => moduleEnabled(module) && !!a.modules[module]?.[action];
  /** Whether the record is inside the employee's scope (ignores module flags). */
  const inScope = (r) => {
    switch (r.kind) {
      case "lead": return ownerInScope(r.owner);
      case "note": return leadInScope(r.lead) || r.author === userId;
      case "task": return ownerInScope(r.owner) || (!!r.lead && leadInScope(r.lead));
      case "call": return r.loggedBy === userId || leadInScope(r.lead);
      case "msg": return leadInScope(r.lead);
      case "workitem": return ownerInScope(r.owner) || (!!r.lead && leadInScope(r.lead));
      case "notification": return r.recipient === a.memberId || (a.owner && r.recipient === "me");
      default: return true;
    }
  };
  const visible = (r) => {
    if (r.kind === "blueprint") return a.owner;
    if (["profile", "studio_config", "member"].includes(r.kind)) return true;
    // Definitions are workspace metadata required to render operational work items.
    // Entries themselves must follow module enablement, read permission and scope.
    if (r.kind === "workflow") return can("workflows", "read");
    if (r.kind === "notification") return inScope(r);
    const m = moduleOf(r.kind);
    return !!m && can(m, "read") && inScope(r);
  };
  return { can, visible, inScope, ownerInScope, leadInScope };
}

/** Loads the lead owner index and builds the policy for this request. */
export async function load({ all, owner, member, userId, studioConfig = null }) {
  const members = owner ? [] : (await all("SELECT id,data FROM records WHERE kind='member'")).map((r) => ({ id: r.id, ...JSON.parse(r.data) }));
  const a = resolve(owner, member, members, studioConfig);
  const leadOwners = new Map();
  if (a.scope !== "all")
    for (const r of await all("SELECT id,json_extract(data,'$.owner') AS o FROM records WHERE kind='lead'")) leadOwners.set(r.id, r.o);
  return { access: a, ...policy(a, leadOwners, userId, studioConfig?.modules || null) };
}

export const deny = (ok, what = "Your access does not allow this. Ask the owner to update your permissions.") => check(ok, what);
