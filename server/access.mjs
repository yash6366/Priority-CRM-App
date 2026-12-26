// Configurable, server-enforced record access shared by the web app and the Android app.
//
// Scope    own  = records assigned to the employee (and customers they own)
//          team = records of members sharing the same non-empty `team`, plus their own
//          all  = every business record
// Modules  leads (incl. notes), tasks, calls, inbox (messages, snippets), social (posts), workflows (records)
// Actions  create, read, edit, delete (delete also covers archiving a lead), export
//
// Workspace  every member belongs to one workspace (the agency's "main" or a client). Records of other
//            workspaces are invisible whatever the scope is. Only the installation owner spans workspaces.
// Voice    AI Voice permissions, see VOICE_PERMISSIONS in app/voice-config.mjs
//
// Unconfigured Sales and Social media roles receive own-scope least privilege.
// Sensitive call-review capabilities are separately opt-in for employees.
import { z } from "zod";
import { check } from "./meta.mjs";
import { MAIN_WORKSPACE, defaultVoiceFlags, normalizeVoiceFlags, workspaceOf } from "../app/voice-config.mjs";
import { ACCESS_ACTIONS, ACCESS_MODULES, CALL_REVIEW_ACTIONS, memberAccess } from "../app/config-studio.mjs";

export const modules = ACCESS_MODULES;
export const actions = ACCESS_ACTIONS;
export const scopes = ["own", "team", "all"];
const flags = z.object(Object.fromEntries(actions.map((a) => [a, z.boolean()])));
export const callReviewActions = CALL_REVIEW_ACTIONS;
const callFlags = flags.extend(Object.fromEntries(callReviewActions.map((a) => [a, z.boolean().default(false)])));
export const accessSchema = z.object({
  // Left out means "as the role has it", see memberAccess in app/config-studio.mjs.
  scope: z.enum(scopes).optional(),
  team: z.string().trim().max(60).default(""),
  modules: z.object(Object.fromEntries(modules.map((m) => [m, (m === "calls" ? callFlags : flags).optional()]))).default({}),
  voice: z.record(z.string(), z.boolean()).optional(),
});
const full = (sensitive = false) => Object.fromEntries([...actions, ...(sensitive ? callReviewActions : [])].map((a) => [a, true]));

export const moduleOf = (kind) =>
  ({ lead: "leads", note: "leads", task: "tasks", call: "calls", msg: "inbox", snippet: "inbox", post: "social", workitem: "workflows", workflow: "workflows" })[kind] || null;

/** Resolved access for a signed-in principal. `memberId` is the value used in record `owner` fields. */
export function resolve(owner, member, members = [], studioConfig = null) {
  if (owner) return { owner: true, memberId: "me", workspace: null, voice: defaultVoiceFlags("Owner"), scope: "all", team: "", modules: Object.fromEntries(modules.map((m) => [m, full(m === "calls")])) };
  const workspace = workspaceOf(member);
  const studioRole = Array.isArray(studioConfig?.roles) ? studioConfig.roles.find((r) => r.name === member?.role && r.name !== "Owner") : null;
  const voice = normalizeVoiceFlags(member?.access?.voice ?? studioRole?.voice, member?.role === "Owner" ? "" : member?.role);
  const cfg = memberAccess(member?.access ? { ...member, access: accessSchema.parse(member.access) } : member, studioConfig), mods = cfg.modules;
  // A client sign-in placed in the agency's own workspace must not see the agency's customers.
  if (member?.role === "Client" && workspace === MAIN_WORKSPACE) cfg.scope = "own";
  // Reading is required for any other action on a module.
  for (const m of modules) if (!mods[m].read) for (const a of Object.keys(mods[m])) mods[m][a] = false;
  const team = new Set([member.id]);
  if (cfg.scope === "team" && cfg.team)
    for (const p of members) if (p.enabled && workspaceOf(p) === workspace && (p.access?.team || "") === cfg.team) team.add(p.id);
  return { owner: false, memberId: member.id, workspace, voice, scope: cfg.scope, team: cfg.team, modules: mods, teamIds: [...team] };
}

/** Public form sent to clients (no internal sets). */
export const describe = (a) => ({ scope: a.scope, team: a.team, modules: a.modules, workspace: a.workspace || MAIN_WORKSPACE, voice: a.voice });

/** `tenants` is null while the installation has a single workspace; otherwise it maps leads and members to workspaces. */
export function policy(a, leadOwners, userId, enabledModules = null, tenants = null, shared = []) {
  const single = !tenants;
  const mine = (ws) => single || ws === a.workspace;
  const leadHere = (id) => mine(tenants?.leads.get(id));
  // "me" is the Super Admin. A record that names nobody else and no business belongs to the first one.
  const memberHere = (id) => mine(id === "me" ? MAIN_WORKSPACE : tenants?.members.get(id));
  const inWorkspace = (r) => {
    // Settings: only those that apply in the open business, never the ones of another.
    if (["profile", "studio_config"].includes(r.kind)) return !shared.length || shared.includes(r.id);
    if (single) return true;
    if (["note", "call", "msg"].includes(r.kind)) return leadHere(r.lead);
    if (["task", "workitem"].includes(r.kind)) return r.lead ? leadHere(r.lead) : r.workspace ? mine(r.workspace) : memberHere(r.owner);
    if (r.kind === "notification") return r.workspace ? mine(r.workspace) : r.linkKind === "lead" && tenants.leads.has(r.linkId) ? leadHere(r.linkId) : memberHere(r.recipient);
    return mine(workspaceOf(r));
  };
  const ownerInScope = (o) => memberHere(o) && ownerMatches(o);
  const ownerMatches = (o) => a.scope === "all" || (a.scope === "own" ? o === a.memberId : a.teamIds.includes(o));
  const leadInScope = (id) => leadHere(id) && (a.scope === "all" || (leadOwners.has(id) && ownerMatches(leadOwners.get(id))));
  const moduleEnabled = (m) => !enabledModules || enabledModules[m]?.enabled !== false;
  const can = (module, action) => moduleEnabled(module) && !!a.modules[module]?.[action];
  /** Whether the record is inside the employee's scope (ignores module flags). */
  const inScope = (r) => {
    if (!inWorkspace(r)) return false;
    switch (r.kind) {
      case "lead": return ownerMatches(r.owner);
      case "note": return leadInScope(r.lead) || r.author === userId;
      case "task": return ownerMatches(r.owner) || (!!r.lead && leadInScope(r.lead));
      case "call": return r.loggedBy === userId || leadInScope(r.lead);
      case "msg": return leadInScope(r.lead);
      case "workitem": return ownerMatches(r.owner) || (!!r.lead && leadInScope(r.lead));
      case "notification": return r.recipient === a.memberId || (a.owner && r.recipient === "me");
      default: return true;
    }
  };
  const visible = (r) => {
    if (r.kind === "blueprint") return a.owner;
    if (["profile", "studio_config", "member"].includes(r.kind)) return inWorkspace(r);
    // Definitions are workspace metadata required to render operational work items.
    // Entries themselves must follow module enablement, read permission and scope.
    if (r.kind === "workflow") return can("workflows", "read") && inWorkspace(r);
    if (r.kind === "notification") return inScope(r);
    const m = moduleOf(r.kind);
    return !!m && can(m, "read") && inScope(r);
  };
  /** AI Voice permission; the module must also be switched on for the installation. */
  const voice = (action) => enabledModules?.aivoice?.enabled === true && !!a.voice?.[action];
  return { can, visible, inScope, inWorkspace, ownerInScope, leadInScope, voice };
}

/** Loads the lead owner index and builds the policy for this request. */
export async function load({ all, owner, member, userId, studioConfig = null, business = null, shared = [] }) {
  const members = owner && !business ? [] : (await all("SELECT id,data FROM records WHERE kind='member'")).map((r) => ({ id: r.id, ...JSON.parse(r.data) }));
  const a = resolve(owner, member, members, studioConfig);
  // The Super Admin who opened one business sees only that one.
  if (owner && business) a.workspace = business;
  const leadOwners = new Map();
  const multi = owner ? !!business : (a.workspace !== MAIN_WORKSPACE || (await all("SELECT 1 AS x FROM voice_workspaces WHERE id<>'main' LIMIT 1")).length > 0);
  const tenants = multi ? { leads: new Map(), members: new Map(members.map((m) => [m.id, workspaceOf(m)])) } : null;
  if (a.scope !== "all" || multi)
    for (const r of await all("SELECT id,json_extract(data,'$.owner') AS o,json_extract(data,'$.workspace') AS w FROM records WHERE kind='lead'")) {
      leadOwners.set(r.id, r.o);
      tenants?.leads.set(r.id, r.w || MAIN_WORKSPACE);
    }
  return { access: a, multi, ...policy(a, leadOwners, userId, studioConfig?.modules || null, tenants, shared) };
}

export const deny = (ok, what = "Your access does not allow this. Ask the owner to update your permissions.") => check(ok, what);
