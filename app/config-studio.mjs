// Universal Configuration Studio schema, validation, module dependencies, and industry presets.
// Shared between the web app, Node backend, and configuration export/import.

import { defaultVoiceFlags, normalizeVoiceFlags } from "./voice-config.mjs";
import { normalizeRecording } from "./recordings.mjs";

export const STUDIO_CONFIG_ID = "priority_studio_config";

export const CUSTOM_FIELD_TYPES = [
  "Text",
  "Number",
  "Currency",
  "Email",
  "Phone",
  "Date",
  "DateTime",
  "Dropdown",
  "MultiSelect",
  "Checkbox",
  "File",
  "Notes",
];

export const MODULE_CATALOG = [
  { key: "leads", label: "Leads", order: 1, dependsOn: [] },
  { key: "pipeline", label: "Pipeline", order: 2, dependsOn: ["leads"] },
  { key: "workflows", label: "Workflows", order: 3, dependsOn: [] },
  { key: "tasks", label: "Tasks", order: 4, dependsOn: [] },
  { key: "calls", label: "Calls", order: 5, dependsOn: [] },
  { key: "inbox", label: "Inbox", order: 6, dependsOn: ["leads"] },
  { key: "social", label: "Social planner", order: 7, dependsOn: [] },
  { key: "reports", label: "Reports", order: 8, dependsOn: [] },
  { key: "ai", label: "AI assistant", order: 9, dependsOn: [] },
  // Optional: installations that never switch this on behave exactly as before.
  { key: "aivoice", label: "AI Voice", order: 10, dependsOn: ["leads"], optional: true },
];

export const DASHBOARD_WIDGETS = [
  { id: "sales_performance", title: "Sales performance" },
  { id: "lead_conversion", title: "Lead conversion" },
  { id: "employee_activity", title: "Employee activity" },
  { id: "followup_metrics", title: "Follow-up metrics" },
  { id: "task_completion", title: "Task completion" },
  { id: "pipeline_summary", title: "Pipeline summary" },
];

export const DEFAULT_PIPELINE_STAGES = [
  { id: "new", name: "New", color: "#3755bc", order: 1, requiredFields: [], allowedRoles: [] },
  { id: "contacted", name: "Contacted", color: "#136782", order: 2, requiredFields: [], allowedRoles: [] },
  { id: "qualified", name: "Qualified", color: "#8248ba", order: 3, requiredFields: [], allowedRoles: [] },
  { id: "proposal", name: "Proposal", color: "#ae5331", order: 4, requiredFields: [], allowedRoles: [] },
  { id: "won", name: "Won", color: "#057861", order: 5, requiredFields: [], allowedRoles: [] },
  { id: "lost", name: "Lost", color: "#6b7280", order: 6, requiredFields: [], allowedRoles: [] },
];

export const STAGE_OUTCOMES = ["open", "won", "lost"];
const wonName = /^(closed )?(won|enrolled|booked|completed|handed over|delivered|converted|sold)$/i, lostName = /\blost\b|^(dropped|cancell?ed|rejected|not interested)$/i;
/** Whether a stage ends in a sale, ends without one, or is still open. Stages saved before this was a setting are read by name. */
export const stageOutcome = (s) => (STAGE_OUTCOMES.includes(s?.outcome) ? s.outcome : wonName.test(s?.name) ? "won" : lostName.test(s?.name) ? "lost" : s?.id === "won" ? "won" : s?.id === "lost" ? "lost" : "open");
/** The stages of the sales pipeline as every list, board and report needs them. */
export function pipelineOf(studioConfig) {
  const saved = studioConfig?.pipelines?.[0]?.stages, stages = saved?.length ? saved : DEFAULT_PIPELINE_STAGES, names = stages.map((s) => s.name);
  const ends = new Map(stages.map((s) => [s.name, stageOutcome(s)]));
  const outcome = (name) => ends.get(name) || stageOutcome({ name }), at = stages.findIndex((s) => s.id === "qualified" || s.name === "Qualified"), from = at < 0 ? 2 : at;
  return {
    names,
    first: names[0],
    outcome,
    isWon: (name) => outcome(name) === "won",
    isOpen: (name) => outcome(name) === "open",
    isQualified: (name) => outcome(name) === "won" || (outcome(name) === "open" && names.indexOf(name) >= from),
    /** The configured stages, and after them any stage that some lead still has but the settings no longer list. */
    columns: (leads) => [...new Set([...names, ...leads.map((l) => l.stage)])],
    /** Colour class: won and lost keep theirs, the others follow their order. */
    tone: (name) => (outcome(name) === "won" ? 4 : outcome(name) === "lost" ? 5 : names.includes(name) ? Math.min(3, names.indexOf(name)) : 5),
  };
}

const fullModFlags = () => ({ create: true, read: true, edit: true, delete: true, export: true });
const fullCallFlags = () => ({ ...fullModFlags(), listen: true, transcript: true, aiReview: true, download: true });
const allowModFlags = (...allowed) => ({
  create: allowed.includes("create"),
  read: allowed.includes("read"),
  edit: allowed.includes("edit"),
  delete: allowed.includes("delete"),
  export: allowed.includes("export"),
});
export const defaultRoleModules = (scopeOrRole = "Sales") => {
  if (scopeOrRole === "Owner" || scopeOrRole === "Manager" || isBusinessAdmin(scopeOrRole) || scopeOrRole === "all") {
    return { leads: fullModFlags(), tasks: fullModFlags(), calls: fullCallFlags(), inbox: fullModFlags(), social: fullModFlags(), workflows: fullModFlags() };
  }
  if (scopeOrRole === "Social media") {
    return {
      leads: allowModFlags("read"),
      tasks: allowModFlags("create", "read", "edit"),
      calls: allowModFlags("read"),
      inbox: allowModFlags("create", "read", "edit"),
      social: allowModFlags("create", "read", "edit"),
      workflows: allowModFlags("read"),
    };
  }
  if (["Accounts", "Client"].includes(scopeOrRole)) {
    return { leads: allowModFlags("read"), tasks: allowModFlags("read"), calls: allowModFlags(), inbox: allowModFlags(), social: allowModFlags(), workflows: allowModFlags() };
  }
  return {
    leads: allowModFlags("create", "read", "edit"),
    tasks: allowModFlags("create", "read", "edit"),
    calls: allowModFlags("create", "read", "edit"),
    inbox: allowModFlags("create", "read", "edit"),
    social: allowModFlags("read"),
    workflows: allowModFlags("create", "read", "edit"),
  };
};

/** Roles that manage one whole business: its people, settings and agents. Only the Super Admin can give them. */
export const ADMIN_ROLES = ["Business Admin", "Business Owner"];
export const isBusinessAdmin = (role) => ADMIN_ROLES.includes(role);
export const ACCESS_MODULES = ["leads", "tasks", "calls", "inbox", "social", "workflows"];
export const ACCESS_ACTIONS = ["create", "read", "edit", "delete", "export"];
export const CALL_REVIEW_ACTIONS = ["listen", "transcript", "aiReview", "download"];
const noFlags = (m) => Object.fromEntries([...ACCESS_ACTIONS, ...(m === "calls" ? CALL_REVIEW_ACTIONS : [])].map((a) => [a, false]));
/** What a role may do when a member has no access rules of their own. Unknown roles get the least. */
export function roleAccess(role, studioConfig = null) {
  const set = role !== "Owner" && Array.isArray(studioConfig?.roles) ? studioConfig.roles.find((r) => r.name === role) : null;
  const base = defaultRoleModules(role === "Owner" || role === "all" ? "" : role);
  return {
    scope: set?.scope || ((role === "Manager" || isBusinessAdmin(role)) ? "all" : "own"),
    team: "",
    modules: Object.fromEntries(ACCESS_MODULES.map((m) => [m, { ...noFlags(m), ...(set?.modules?.[m] || base[m]) }])),
  };
}
/**
 * The complete access of a member: their own rules where they have them, the role's everywhere else. Whatever was
 * left out never widens access. The server decides with this and the team form shows it, so both always agree.
 */
export function memberAccess(member, studioConfig = null) {
  const role = roleAccess(member?.role, studioConfig), own = member?.access;
  if (!own) return role;
  const modules = Object.fromEntries(ACCESS_MODULES.map((m) => [m, own.modules?.[m] ? { ...noFlags(m), ...own.modules[m] } : { ...role.modules[m] }]));
  // Listening to and reading calls is granted by name, never by leaving calls out.
  if (!own.modules?.calls) for (const a of CALL_REVIEW_ACTIONS) modules.calls[a] = false;
  return { scope: own.scope || role.scope, team: own.team || "", modules };
}

/** Roles available on every installation. They can be reconfigured but not removed. */
const SYSTEM_ROLES = [
  ["role_owner", "Owner", "all"],
  ["role_manager", "Manager", "all"],
  ["role_sales", "Sales", "own"],
  ["role_social", "Social media", "own"],
  ["role_business_admin", "Business Admin", "all"],
  ["role_business_owner", "Business Owner", "all"],
  ["role_team_leader", "Team Leader", "team"],
  ["role_sales_executive", "Sales Executive", "own"],
  ["role_telecaller", "Telecaller", "own"],
  ["role_accounts", "Accounts", "all"],
  ["role_client", "Client", "all"],
];
const systemRoles = () => SYSTEM_ROLES.map(([id, name, scope]) => ({ id, name, scope, system: true, modules: defaultRoleModules(name), voice: defaultVoiceFlags(name) }));

export function defaultStudioConfig() {
  return {
    version: 1,
    industry: "digital-marketing",
    branding: {
      companyName: "Priority Ads Agency",
      appName: "Priority CRM",
      accent: "#057861",
      secondaryColor: "#3755bc",
      logoUrl: "",
      faviconUrl: "",
      loginTagline: "Customer relationships, calls, and workflows in one workspace.",
      contactEmail: "",
      contactPhone: "",
      contactAddress: "",
      customDomain: "",
      themeDefault: "light",
    },
    modules: Object.fromEntries(
      MODULE_CATALOG.map((m) => [
        m.key,
        { enabled: !m.optional, label: m.label, order: m.order, dependsOn: [...m.dependsOn] },
      ]),
    ),
    leadFields: [
      {
        key: "cf_source_detail",
        label: "Campaign / Source Detail",
        type: "Text",
        required: false,
        order: 1,
        section: "Qualification",
        options: [],
        placeholder: "e.g. Meta Lead Form - Q4",
      },
      {
        key: "cf_monthly_budget",
        label: "Monthly Budget",
        type: "Currency",
        required: false,
        order: 2,
        section: "Qualification",
        options: [],
        placeholder: "50000",
      },
    ],
    pipelines: [
      {
        id: "default",
        name: "Primary Sales Pipeline",
        stages: DEFAULT_PIPELINE_STAGES.map((s) => ({ ...s })),
      },
    ],
    roles: systemRoles(),
    dashboard: {
      defaultPeriod: "30d",
      widgets: DASHBOARD_WIDGETS.map((w, idx) => ({
        id: w.id,
        title: w.title,
        enabled: true,
        order: idx + 1,
        roles: [],
      })),
    },
    automations: [
      {
        id: "auto_welcome_task",
        name: "Create follow-up task on new lead",
        enabled: false,
        trigger: "lead_created",
        conditionStage: "",
        conditionService: "",
        action: "create_task",
        actionTarget: "",
        actionText: "Initial discovery call",
        delayMinutes: 60,
      },
    ],
    notifications: {
      leadAssigned: true,
      followupDue: true,
      taskAssigned: true,
      stageChanged: true,
    },
    security: {
      retentionDays: 365,
      requireRecordingConsent: true,
    },
    recording: normalizeRecording(null, 365),
  };
}

/**
 * Resolves module enablement respecting `dependsOn` relationships.
 * If a parent module is disabled, dependent modules are automatically disabled.
 */
export function resolveModules(rawModules = {}) {
  const base = defaultStudioConfig().modules;
  const out = {};
  for (const m of MODULE_CATALOG) {
    const incoming = rawModules[m.key] || {};
    out[m.key] = {
      enabled: m.optional ? incoming.enabled === true : incoming.enabled !== false,
      label: typeof incoming.label === "string" && incoming.label.trim() ? incoming.label.trim().slice(0, 40) : m.label,
      order: Number.isFinite(Number(incoming.order)) ? Number(incoming.order) : m.order,
      dependsOn: [...m.dependsOn],
    };
  }
  let changed = true;
  while (changed) {
    changed = false;
    for (const m of MODULE_CATALOG) {
      if (out[m.key].enabled && m.dependsOn.some((dep) => !out[dep]?.enabled)) {
        out[m.key].enabled = false;
        changed = true;
      }
    }
  }
  return out;
}

const cleanStr = (v, max = 160) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const safeColor = (v, fallback) => (/^#[0-9a-fA-F]{6}$/.test(String(v || "")) ? String(v) : fallback);

/** Validates and normalizes a complete Studio configuration object. */
export function normalizeStudioConfig(raw) {
  const def = defaultStudioConfig();
  if (!raw || typeof raw !== "object") return def;
  const b = raw.branding && typeof raw.branding === "object" ? raw.branding : {};
  const branding = {
    companyName: cleanStr(b.companyName, 80) || def.branding.companyName,
    appName: cleanStr(b.appName, 40) || def.branding.appName,
    accent: safeColor(b.accent, def.branding.accent),
    secondaryColor: safeColor(b.secondaryColor, def.branding.secondaryColor),
    logoUrl: cleanStr(b.logoUrl, 500),
    faviconUrl: cleanStr(b.faviconUrl, 500),
    loginTagline: cleanStr(b.loginTagline, 180) || def.branding.loginTagline,
    contactEmail: cleanStr(b.contactEmail, 120),
    contactPhone: cleanStr(b.contactPhone, 40),
    contactAddress: cleanStr(b.contactAddress, 220),
    customDomain: cleanStr(b.customDomain, 120),
    themeDefault: b.themeDefault === "dark" ? "dark" : "light",
  };
  const modules = resolveModules(raw.modules);
  const rawFields = Array.isArray(raw.leadFields) ? raw.leadFields : def.leadFields;
  const seenKeys = new Set();
  const leadFields = [];
  for (let i = 0; i < Math.min(rawFields.length, 40); i++) {
    const f = rawFields[i];
    if (!f || typeof f !== "object") continue;
    const key = cleanStr(f.key, 48).replace(/[^a-zA-Z0-9_]/g, "");
    const label = cleanStr(f.label, 60);
    if (!key || !label || seenKeys.has(key)) continue;
    seenKeys.add(key);
    const type = CUSTOM_FIELD_TYPES.includes(f.type) ? f.type : "Text";
    const options = Array.isArray(f.options)
      ? f.options.map((o) => cleanStr(o, 60)).filter(Boolean).slice(0, 40)
      : [];
    leadFields.push({
      key,
      label,
      type,
      required: f.required === true,
      order: Number.isFinite(Number(f.order)) ? Number(f.order) : i + 1,
      section: cleanStr(f.section, 40) || "Custom fields",
      options,
      placeholder: cleanStr(f.placeholder, 80),
      pattern: cleanStr(f.pattern, 120),
    });
  }
  leadFields.sort((a, z) => a.order - z.order);

  const rawPipelines = Array.isArray(raw.pipelines) && raw.pipelines.length ? raw.pipelines : def.pipelines;
  const pipelines = rawPipelines.slice(0, 10).map((p, pi) => {
    const stagesIn = Array.isArray(p.stages) && p.stages.length >= 2 ? p.stages : DEFAULT_PIPELINE_STAGES;
    const stages = stagesIn.slice(0, 15).map((s, si) => ({
      id: cleanStr(s.id, 40) || `stage_${si + 1}`,
      name: cleanStr(s.name, 40) || `Stage ${si + 1}`,
      color: safeColor(s.color, "#057861"),
      outcome: stageOutcome(s),
      order: Number.isFinite(Number(s.order)) ? Number(s.order) : si + 1,
      requiredFields: Array.isArray(s.requiredFields) ? s.requiredFields.map((x) => cleanStr(x, 48)).filter(Boolean) : [],
      allowedRoles: Array.isArray(s.allowedRoles) ? s.allowedRoles.map((x) => cleanStr(x, 40)).filter(Boolean) : [],
    }));
    stages.sort((a, z) => a.order - z.order);
    return {
      id: cleanStr(p.id, 40) || `pipeline_${pi + 1}`,
      name: cleanStr(p.name, 60) || "Pipeline",
      stages,
    };
  });

  const accessMods = ["leads", "tasks", "calls", "inbox", "social", "workflows"];
  const roles = Array.isArray(raw.roles) && raw.roles.length
    ? raw.roles.slice(0, 30).map((r, ri) => {
        const name = cleanStr(r.name, 40) || "Role";
        const scope = name === "Owner" ? "all" : ["own", "team", "all"].includes(r.scope) ? r.scope : "own";
        const baseMods = defaultRoleModules(name === "Owner" || name === "Manager" ? "Manager" : name);
        const mods = {};
        for (const m of accessMods) {
          const srcM = r.modules?.[m];
          if (name === "Owner") {
            mods[m] = m === "calls" ? fullCallFlags() : fullModFlags();
          } else if (srcM && typeof srcM === "object") {
            const read = srcM.read !== false;
            mods[m] = {
              read,
              create: read && srcM.create === true,
              edit: read && srcM.edit === true,
              delete: read && srcM.delete === true,
              export: read && srcM.export === true,
              ...(m === "calls" ? {
                listen: read && srcM.listen === true,
                transcript: read && srcM.transcript === true,
                aiReview: read && srcM.aiReview === true,
                download: read && srcM.download === true,
              } : {}),
            };
          } else {
            mods[m] = baseMods[m];
          }
        }
        return {
          id: cleanStr(r.id, 40) || `role_${ri + 1}`,
          name,
          scope,
          system: SYSTEM_ROLES.some(([, n]) => n === name),
          modules: mods,
          voice: normalizeVoiceFlags(r.voice, name),
        };
      })
    : def.roles;
  // Installations saved before these roles existed receive them with their default permissions.
  for (const role of def.roles) if (!roles.some((r) => r.name === role.name)) roles.push(role);

  const dashIn = raw.dashboard && typeof raw.dashboard === "object" ? raw.dashboard : def.dashboard;
  const widgetsIn = Array.isArray(dashIn.widgets) && dashIn.widgets.length ? dashIn.widgets : def.dashboard.widgets;
  const dashboard = {
    defaultPeriod: ["7d", "30d", "90d"].includes(dashIn.defaultPeriod) ? dashIn.defaultPeriod : "30d",
    widgets: widgetsIn.slice(0, 20).map((w, wi) => ({
      id: cleanStr(w.id, 40) || `widget_${wi}`,
      title: cleanStr(w.title, 60) || "Widget",
      enabled: w.enabled !== false,
      order: Number.isFinite(Number(w.order)) ? Number(w.order) : wi + 1,
      roles: Array.isArray(w.roles) ? w.roles.map((x) => cleanStr(x, 40)).filter(Boolean) : [],
    })),
  };

  const autosIn = Array.isArray(raw.automations) ? raw.automations : def.automations;
  const automations = autosIn.slice(0, 30).map((a, ai) => ({
    id: cleanStr(a.id, 48) || `auto_${ai + 1}`,
    name: cleanStr(a.name, 80) || `Rule ${ai + 1}`,
    enabled: a.enabled === true,
    trigger: ["lead_created", "stage_changed", "task_overdue", "call_logged"].includes(a.trigger)
      ? a.trigger
      : "lead_created",
    conditionStage: cleanStr(a.conditionStage, 40),
    conditionService: cleanStr(a.conditionService, 80),
    action: ["assign_owner", "create_task", "ai_call", "set_stage", "send_notification"].includes(a.action)
      ? a.action
      : "send_notification",
    actionTarget: cleanStr(a.actionTarget, 80),
    actionText: cleanStr(a.actionText, 240),
    delayMinutes: Math.max(0, Math.min(43200, Number(a.delayMinutes) || 0)),
  }));

  const notifIn = raw.notifications && typeof raw.notifications === "object" ? raw.notifications : {};
  const notifications = {
    leadAssigned: notifIn.leadAssigned !== false,
    followupDue: notifIn.followupDue !== false,
    taskAssigned: notifIn.taskAssigned !== false,
    stageChanged: notifIn.stageChanged !== false,
  };

  const secIn = raw.security && typeof raw.security === "object" ? raw.security : {};
  const security = {
    retentionDays: Math.max(30, Math.min(3650, Number(secIn.retentionDays) || 365)),
    requireRecordingConsent: secIn.requireRecordingConsent !== false,
  };
  const recording = normalizeRecording(raw.recording, security.retentionDays);

  return {
    version: Number(raw.version) || 1,
    industry: cleanStr(raw.industry, 40) || "digital-marketing",
    branding,
    modules,
    leadFields,
    pipelines,
    roles,
    dashboard,
    automations,
    notifications,
    security,
    recording,
  };
}

/** Validates custom field values for a lead against configured `leadFields`. */
export function validateCustomFields(customValues = {}, fieldDefs = []) {
  const out = {};
  const src = customValues && typeof customValues === "object" ? customValues : {};
  for (const f of fieldDefs) {
    const raw = src[f.key];
    if (f.type === "Checkbox") {
      const val = raw === true || raw === "true" || raw === "1";
      if (f.required && !val) throw Error(`${f.label} must be checked.`);
      out[f.key] = val;
      continue;
    }
    if (f.type === "MultiSelect") {
      const arr = Array.isArray(raw)
        ? raw.map((x) => cleanStr(x, 80)).filter(Boolean)
        : typeof raw === "string" && raw.trim()
          ? raw.split(",").map((x) => x.trim()).filter(Boolean)
          : [];
      if (f.required && !arr.length) throw Error(`${f.label} is required.`);
      if (f.options?.length && arr.some((v) => !f.options.includes(v))) {
        throw Error(`Choose valid options for ${f.label}.`);
      }
      out[f.key] = arr;
      continue;
    }
    const str = raw == null ? "" : String(raw).trim();
    if (f.required && !str) throw Error(`${f.label} is required.`);
    if (str) {
      if (str.length > (f.type === "Notes" ? 2400 : 300)) {
        throw Error(`${f.label} is too long.`);
      }
      if ((f.type === "Number" || f.type === "Currency") && !Number.isFinite(Number(str))) {
        throw Error(`${f.label} must be a valid number.`);
      }
      if (f.type === "Email" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(str)) {
        throw Error(`${f.label} must be a valid email address.`);
      }
      if (f.type === "Phone" && !/^\d{7,15}$/.test(str.replace(/\D/g, ""))) {
        throw Error(`${f.label} must be a valid phone number.`);
      }
      if (f.type === "Dropdown" && f.options?.length && !f.options.includes(str)) {
        throw Error(`Choose a valid option for ${f.label}.`);
      }
    }
    out[f.key] = str;
  }
  return out;
}

/** Seven configurable industry presets reusing the same core CRM modules. */
export const INDUSTRY_PRESETS = [
  {
    id: "digital-marketing",
    name: "Digital Marketing Agency",
    description: "Client retainers, campaign enquiries, creative approvals, and social planning.",
    accent: "#057861",
    services: ["Performance Ads", "SEO & Content", "Social Media Management", "Branding & Design", "Web Development"],
    stages: DEFAULT_PIPELINE_STAGES,
    leadFields: [
      { key: "cf_monthly_budget", label: "Monthly Ad Budget", type: "Currency", required: false, order: 1, section: "Campaign", options: [] },
      { key: "cf_channels", label: "Target Channels", type: "MultiSelect", required: false, order: 2, section: "Campaign", options: ["Meta Ads", "Google Ads", "Instagram", "LinkedIn", "YouTube"] },
    ],
  },
  {
    id: "education",
    name: "Education & Admissions",
    description: "Student enquiries, counselling, demo classes, document checks, and enrollment.",
    accent: "#3755bc",
    services: ["Undergraduate", "Postgraduate", "Test Prep", "Skill Bootcamp", "Online Certification"],
    stages: [
      { id: "new", name: "Enquiry", color: "#3755bc", order: 1, requiredFields: [], allowedRoles: [] },
      { id: "contacted", name: "Counselling", color: "#136782", order: 2, requiredFields: [], allowedRoles: [] },
      { id: "qualified", name: "Demo Attended", color: "#8248ba", order: 3, requiredFields: [], allowedRoles: [] },
      { id: "proposal", name: "Documents", color: "#ae5331", order: 4, requiredFields: [], allowedRoles: [] },
      { id: "won", name: "Enrolled", color: "#057861", order: 5, requiredFields: [], allowedRoles: [] },
      { id: "lost", name: "Dropped", color: "#6b7280", order: 6, requiredFields: [], allowedRoles: [] },
    ],
    leadFields: [
      { key: "cf_course", label: "Course / Program", type: "Text", required: false, order: 1, section: "Admissions", options: [] },
      { key: "cf_intake", label: "Intake Batch", type: "Dropdown", required: false, order: 2, section: "Admissions", options: ["Spring", "Summer", "Fall", "Weekend"] },
    ],
  },
  {
    id: "real-estate",
    name: "Real Estate",
    description: "Property enquiries, site visits, shortlisting, negotiation, and bookings.",
    accent: "#ae5331",
    services: ["Residential Sale", "Commercial Lease", "Plot / Land", "Luxury Villa", "Property Management"],
    stages: [
      { id: "new", name: "Enquiry", color: "#3755bc", order: 1, requiredFields: [], allowedRoles: [] },
      { id: "contacted", name: "Shortlisted", color: "#136782", order: 2, requiredFields: [], allowedRoles: [] },
      { id: "qualified", name: "Site Visit", color: "#8248ba", order: 3, requiredFields: [], allowedRoles: [] },
      { id: "proposal", name: "Negotiating", color: "#ae5331", order: 4, requiredFields: [], allowedRoles: [] },
      { id: "won", name: "Booked", color: "#057861", order: 5, requiredFields: [], allowedRoles: [] },
      { id: "lost", name: "Closed Lost", color: "#6b7280", order: 6, requiredFields: [], allowedRoles: [] },
    ],
    leadFields: [
      { key: "cf_locality", label: "Preferred Locality", type: "Text", required: false, order: 1, section: "Property", options: [] },
      { key: "cf_budget", label: "Property Budget", type: "Currency", required: false, order: 2, section: "Property", options: [] },
      { key: "cf_visit_date", label: "Site Visit Date", type: "Date", required: false, order: 3, section: "Property", options: [] },
    ],
  },
  {
    id: "healthcare",
    name: "Healthcare & Clinics",
    description: "Patient enquiries, appointment scheduling, consultations, and follow-up care.",
    accent: "#136782",
    services: ["Consultation", "Diagnostics", "Dental Care", "Physiotherapy", "Preventive Checkup"],
    stages: [
      { id: "new", name: "New Request", color: "#3755bc", order: 1, requiredFields: [], allowedRoles: [] },
      { id: "contacted", name: "Scheduled", color: "#136782", order: 2, requiredFields: [], allowedRoles: [] },
      { id: "qualified", name: "Consulted", color: "#8248ba", order: 3, requiredFields: [], allowedRoles: [] },
      { id: "proposal", name: "Treatment Plan", color: "#ae5331", order: 4, requiredFields: [], allowedRoles: [] },
      { id: "won", name: "Completed", color: "#057861", order: 5, requiredFields: [], allowedRoles: [] },
      { id: "lost", name: "Cancelled", color: "#6b7280", order: 6, requiredFields: [], allowedRoles: [] },
    ],
    leadFields: [
      { key: "cf_department", label: "Department", type: "Dropdown", required: false, order: 1, section: "Clinical", options: ["General", "Dental", "Ortho", "Dermatology", "Diagnostics"] },
      { key: "cf_appt_date", label: "Appointment Date", type: "DateTime", required: false, order: 2, section: "Clinical", options: [] },
    ],
  },
  {
    id: "interior-design",
    name: "Interior Design",
    description: "Design briefs, site measurements, 3D proposals, execution, and handover.",
    accent: "#8248ba",
    services: ["Full Home Interior", "Modular Kitchen", "Commercial Fit-out", "3D Consultation", "Renovation"],
    stages: [
      { id: "new", name: "Brief", color: "#3755bc", order: 1, requiredFields: [], allowedRoles: [] },
      { id: "contacted", name: "Site Visit", color: "#136782", order: 2, requiredFields: [], allowedRoles: [] },
      { id: "qualified", name: "3D & Quote", color: "#8248ba", order: 3, requiredFields: [], allowedRoles: [] },
      { id: "proposal", name: "Execution", color: "#ae5331", order: 4, requiredFields: [], allowedRoles: [] },
      { id: "won", name: "Handed Over", color: "#057861", order: 5, requiredFields: [], allowedRoles: [] },
      { id: "lost", name: "Dropped", color: "#6b7280", order: 6, requiredFields: [], allowedRoles: [] },
    ],
    leadFields: [
      { key: "cf_area_sqft", label: "Area (sq. ft.)", type: "Number", required: false, order: 1, section: "Project", options: [] },
      { key: "cf_possession", label: "Possession Status", type: "Dropdown", required: false, order: 2, section: "Project", options: ["Ready", "Under Construction", "Renovation"] },
    ],
  },
  {
    id: "retail",
    name: "Retail & Distribution",
    description: "Dealer & customer orders, stock confirmation, dispatch, and delivery tracking.",
    accent: "#a6386d",
    services: ["Wholesale Order", "Direct Retail", "Custom Bulk", "Repeat Restock"],
    stages: [
      { id: "new", name: "Enquiry", color: "#3755bc", order: 1, requiredFields: [], allowedRoles: [] },
      { id: "contacted", name: "Quote Sent", color: "#136782", order: 2, requiredFields: [], allowedRoles: [] },
      { id: "qualified", name: "Confirmed", color: "#8248ba", order: 3, requiredFields: [], allowedRoles: [] },
      { id: "proposal", name: "Dispatched", color: "#ae5331", order: 4, requiredFields: [], allowedRoles: [] },
      { id: "won", name: "Delivered", color: "#057861", order: 5, requiredFields: [], allowedRoles: [] },
      { id: "lost", name: "Cancelled", color: "#6b7280", order: 6, requiredFields: [], allowedRoles: [] },
    ],
    leadFields: [
      { key: "cf_gst_number", label: "GST / Tax ID", type: "Text", required: false, order: 1, section: "Billing", options: [] },
      { key: "cf_order_qty", label: "Estimated Quantity", type: "Number", required: false, order: 2, section: "Order", options: [] },
    ],
  },
  {
    id: "general-service",
    name: "General Service Business",
    description: "Balanced B2B/B2C service pipeline for agencies, consultants, and local services.",
    accent: "#057861",
    services: ["Consultation", "Annual Maintenance", "Project Delivery", "Support Retainer"],
    stages: DEFAULT_PIPELINE_STAGES,
    leadFields: [
      { key: "cf_requirement", label: "Requirement Summary", type: "Notes", required: false, order: 1, section: "Details", options: [] },
    ],
  },
];

export function applyIndustryPreset(currentConfig, presetId) {
  const base = normalizeStudioConfig(currentConfig);
  const preset = INDUSTRY_PRESETS.find((p) => p.id === presetId);
  if (!preset) return base;
  return normalizeStudioConfig({
    ...base,
    industry: preset.id,
    branding: {
      ...base.branding,
      accent: preset.accent,
    },
    leadFields: preset.leadFields,
    pipelines: [
      {
        id: base.pipelines[0]?.id || "default",
        name: `${preset.name} Pipeline`,
        stages: preset.stages,
      },
    ],
  });
}
