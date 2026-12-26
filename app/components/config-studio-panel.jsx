import { useState } from "react";
import {
  Palette,
  Boxes,
  ListPlus,
  GitBranch,
  Shield,
  LayoutGrid,
  Zap,
  Bell,
  Plug,
  Database,
  Sparkles,
  Download,
  Upload,
  Plus,
  Trash2,
  Check,
  RefreshCw,
} from "lucide-react";
import { useCRM, Field, Select } from "./ui";
import {
  STUDIO_CONFIG_ID,
  CUSTOM_FIELD_TYPES,
  MODULE_CATALOG,
  INDUSTRY_PRESETS,
  defaultRoleModules,
  normalizeStudioConfig,
  stageOutcome,
  applyIndustryPreset,
} from "../config-studio.mjs";
import { tones } from "../workflows.mjs";
import { VOICE_PERMISSIONS, defaultVoiceFlags } from "../voice-config.mjs";

const TABS = [
  ["presets", "Industry Presets", Sparkles],
  ["branding", "Branding", Palette],
  ["modules", "Modules", Boxes],
  ["fields", "Custom Fields", ListPlus],
  ["pipelines", "Pipelines", GitBranch],
  ["roles", "Roles", Shield],
  ["dashboard", "Dashboard", LayoutGrid],
  ["automations", "Automations", Zap],
  ["notifications", "Notifications", Bell],
  ["data", "Data & Install", Database],
];

const outcomes = [{ value: "open", label: "Still open" }, { value: "won", label: "Won" }, { value: "lost", label: "Lost" }];

function downloadJson(filename, obj) {
  const blob = new Blob([JSON.stringify(obj, null, 2)], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

export default function ConfigStudioPanel() {
  const ctx = useCRM();
  const [tab, setTab] = useState("presets");
  const [draft, setDraft] = useState(() => normalizeStudioConfig(ctx.studioConfig));
  const [history, setHistory] = useState({ runs: null, jobs: null });
  const [newField, setNewField] = useState({ label: "", type: "Text", section: "Custom fields", required: false, options: "" });
  const [newStage, setNewStage] = useState({ name: "", color: "#057861", outcome: "open", requiredFields: "" });
  const [newAuto, setNewAuto] = useState({ name: "", trigger: "lead_created", action: "create_task", actionText: "", delayMinutes: 60 });
  const [newRole, setNewRole] = useState({ name: "", scope: "own" });

  const saveConfig = (next = draft, msg = "Configuration saved.") =>
    ctx.run(async () => {
      const normalized = normalizeStudioConfig(next);
      const res = await ctx.api({
        op: "studio",
        data: {
          id: ctx.studioRecord?.id || STUDIO_CONFIG_ID,
          kind: "studio_config",
          rev: ctx.studioRecord?.rev,
          config: normalized,
        },
      });
      ctx.merge(res.saved);
      setDraft(normalizeStudioConfig(res.saved[0].config));
      ctx.notify(msg);
    });

  const exportInstallBundle = () =>
    ctx.run(async () => {
      const bundle = await ctx.api({ op: "config_export" });
      downloadJson(`priority-crm-config-${Date.now()}.json`, bundle);
      ctx.notify("Installation configuration exported.");
    });

  const exportBackup = () =>
    ctx.run(async () => {
      const backup = await ctx.api({ op: "backup" });
      downloadJson(`priority-crm-backup-${Date.now()}.json`, backup);
      ctx.notify("Workspace backup downloaded.");
    });

  const importInstallBundle = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    ctx.run(async () => {
      const bundle = JSON.parse(await file.text());
      const res = await ctx.api({ op: "config_import", bundle });
      setDraft(normalizeStudioConfig(res.studioConfig));
      await ctx.load();
      ctx.notify("Configuration bundle imported.");
    });
  };

  const loadHistory = () =>
    ctx.run(async () => {
      const [runsRes, jobsRes] = await Promise.all([
        ctx.api({ op: "automation_history" }),
        ctx.api({ op: "import_history" }),
      ]);
      setHistory({ runs: runsRes.runs || [], jobs: jobsRes.jobs || [] });
    });

  return (
    <div className="config-studio">
      <div className="row wrap between gap" style={{ marginBottom: 14 }}>
        <div className="row wrap gap">
          {TABS.map(([id, label, Icon]) => (
            <button
              key={id}
              className={"btn " + (tab === id ? "primary" : "")}
              onClick={() => setTab(id)}
            >
              <Icon size={14} /> {label}
            </button>
          ))}
        </div>
        <button className="btn primary" disabled={ctx.busy} onClick={() => saveConfig(draft)}>
          <Check size={14} /> Save Studio Config
        </button>
      </div>

      {tab === "presets" && (
        <div className="panel">
          <h3>Industry Presets</h3>
          <p className="muted">Apply a pre-configured pipeline, custom fields, and accent theme using the same core CRM modules.</p>
          <div className="grid3" style={{ marginTop: 12 }}>
            {INDUSTRY_PRESETS.map((p) => {
              const active = draft.industry === p.id;
              return (
                <div key={p.id} className="card" style={{ borderColor: active ? p.accent : undefined }}>
                  <div className="row between">
                    <strong>{p.name}</strong>
                    <span className="pill" style={{ background: p.accent + "22", color: p.accent }}>
                      {active ? "Active" : "Preset"}
                    </span>
                  </div>
                  <p className="muted" style={{ fontSize: 13, margin: "8px 0" }}>{p.description}</p>
                  <button
                    className={"btn " + (active ? "" : "primary")}
                    onClick={() => {
                      const next = applyIndustryPreset(draft, p.id);
                      setDraft(next);
                      saveConfig(next, `Applied ${p.name} preset.`);
                    }}
                  >
                    {active ? "Re-apply preset" : "Apply preset"}
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {tab === "branding" && (
        <div className="panel">
          <h3>Company & Application Branding</h3>
          <div className="grid2">
            <Field name="Company name">
              <input value={draft.branding.companyName} onChange={(e) => setDraft({ ...draft, branding: { ...draft.branding, companyName: e.target.value } })} />
            </Field>
            <Field name="Application name">
              <input value={draft.branding.appName} onChange={(e) => setDraft({ ...draft, branding: { ...draft.branding, appName: e.target.value } })} />
            </Field>
            <Field name="Login tagline">
              <input value={draft.branding.loginTagline} onChange={(e) => setDraft({ ...draft, branding: { ...draft.branding, loginTagline: e.target.value } })} />
            </Field>
            <Field name="Custom domain">
              <input placeholder="crm.yourcompany.com" value={draft.branding.customDomain} onChange={(e) => setDraft({ ...draft, branding: { ...draft.branding, customDomain: e.target.value } })} />
            </Field>
            <Field name="Logo URL (optional)">
              <input placeholder="https://..." value={draft.branding.logoUrl} onChange={(e) => setDraft({ ...draft, branding: { ...draft.branding, logoUrl: e.target.value } })} />
            </Field>
            <Field name="Favicon URL (optional)">
              <input placeholder="https://..." value={draft.branding.faviconUrl} onChange={(e) => setDraft({ ...draft, branding: { ...draft.branding, faviconUrl: e.target.value } })} />
            </Field>
            <Field name="Contact email">
              <input value={draft.branding.contactEmail} onChange={(e) => setDraft({ ...draft, branding: { ...draft.branding, contactEmail: e.target.value } })} />
            </Field>
            <Field name="Contact phone">
              <input value={draft.branding.contactPhone} onChange={(e) => setDraft({ ...draft, branding: { ...draft.branding, contactPhone: e.target.value } })} />
            </Field>
            <Field name="Default theme">
              <Select value={draft.branding.themeDefault} onChange={(value) => setDraft({ ...draft, branding: { ...draft.branding, themeDefault: value } })}>
                <option value="light">Light</option>
                <option value="dark">Dark</option>
              </Select>
            </Field>
            <Field name="Primary brand colour">
              <div className="row gap">
                {tones.map((c) => (
                  <button
                    key={c}
                    type="button"
                    aria-label={c}
                    className="swatch"
                    style={{ background: c, outline: draft.branding.accent === c ? "2px solid currentColor" : "none" }}
                    onClick={() => setDraft({ ...draft, branding: { ...draft.branding, accent: c } })}
                  />
                ))}
              </div>
            </Field>
          </div>
        </div>
      )}

      {tab === "modules" && (
        <div className="panel">
          <h3>Module Management</h3>
          <p className="muted">Enable, disable, and rename sidebar modules. Dependent modules (like Pipeline & Inbox) automatically follow Leads.</p>
          <div className="stack" style={{ marginTop: 12 }}>
            {MODULE_CATALOG.map((m) => {
              const cur = draft.modules[m.key] || { enabled: true, label: m.label, order: m.order };
              return (
                <div key={m.key} className="row between card">
                  <div className="row gap">
                    <input
                      type="checkbox"
                      checked={cur.enabled}
                      onChange={(e) => {
                        const nextMods = { ...draft.modules, [m.key]: { ...cur, enabled: e.target.checked } };
                        setDraft(normalizeStudioConfig({ ...draft, modules: nextMods }));
                      }}
                    />
                    <strong>{m.label}</strong>
                    {m.dependsOn.length > 0 && <span className="muted" style={{ fontSize: 12 }}>Depends on: {m.dependsOn.join(", ")}</span>}
                  </div>
                  <input
                    style={{ maxWidth: 200 }}
                    value={cur.label}
                    onChange={(e) => {
                      const nextMods = { ...draft.modules, [m.key]: { ...cur, label: e.target.value } };
                      setDraft({ ...draft, modules: nextMods });
                    }}
                  />
                </div>
              );
            })}
          </div>
        </div>
      )}

      {tab === "fields" && (
        <div className="panel">
          <h3>Custom Lead Fields</h3>
          <div className="stack" style={{ marginBottom: 16 }}>
            {draft.leadFields.map((f, idx) => (
              <div key={f.key} className="row between card">
                <div>
                  <strong>{f.label}</strong> <span className="pill">{f.type}</span>{" "}
                  {f.required && <span className="pill">Required</span>}
                  <span className="muted" style={{ fontSize: 12, marginLeft: 8 }}>{f.section}</span>
                </div>
                <button
                  className="btn"
                  onClick={() => setDraft({ ...draft, leadFields: draft.leadFields.filter((_, i) => i !== idx) })}
                >
                  <Trash2 size={14} />
                </button>
              </div>
            ))}
          </div>
          <h4>Add Custom Field</h4>
          <div className="grid3">
            <Field name="Field label">
              <input value={newField.label} onChange={(e) => setNewField({ ...newField, label: e.target.value })} />
            </Field>
            <Field name="Type">
              <Select value={newField.type} onChange={(value) => setNewField({ ...newField, type: value })}>
                {CUSTOM_FIELD_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
              </Select>
            </Field>
            <Field name="Section">
              <input value={newField.section} onChange={(e) => setNewField({ ...newField, section: e.target.value })} />
            </Field>
          </div>
          {["Dropdown", "MultiSelect"].includes(newField.type) && (
            <Field name="Options (comma-separated)">
              <input value={newField.options} onChange={(e) => setNewField({ ...newField, options: e.target.value })} />
            </Field>
          )}
          <div className="row gap" style={{ marginTop: 8 }}>
            <label className="row gap">
              <input type="checkbox" checked={newField.required} onChange={(e) => setNewField({ ...newField, required: e.target.checked })} />
              Mandatory field
            </label>
            <button
              className="btn primary"
              onClick={() => {
                if (!newField.label.trim()) return;
                const key = "cf_" + newField.label.toLowerCase().replace(/[^a-z0-9]+/g, "_").slice(0, 32) + "_" + (draft.leadFields.length + 1);
                const opts = newField.options.split(",").map((s) => s.trim()).filter(Boolean);
                setDraft({
                  ...draft,
                  leadFields: [
                    ...draft.leadFields,
                    {
                      key,
                      label: newField.label.trim(),
                      type: newField.type,
                      required: newField.required,
                      order: draft.leadFields.length + 1,
                      section: newField.section.trim() || "Custom fields",
                      options: opts,
                    },
                  ],
                });
                setNewField({ label: "", type: "Text", section: "Custom fields", required: false, options: "" });
              }}
            >
              <Plus size={14} /> Add Field
            </button>
          </div>
        </div>
      )}

      {tab === "pipelines" && (
        <div className="panel">
          <h3>Pipeline Builder</h3>
          <p className="muted">Reports count a lead as won or lost by what its stage means here.</p>
          {draft.pipelines[0]?.stages.map((s, idx) => (
            <div key={s.id} className="row between card" style={{ marginBottom: 8 }}>
              <div className="row gap">
                <span className="swatch" style={{ background: s.color }} />
                <strong>{s.name}</strong>
                {s.requiredFields?.length > 0 && <span className="muted" style={{ fontSize: 12 }}>Requires: {s.requiredFields.join(", ")}</span>}
              </div>
              <Select
                label={s.name + " means"}
                style={{ maxWidth: 170, marginLeft: "auto" }}
                value={stageOutcome(s)}
                onChange={(outcome) => {
                  const p0 = { ...draft.pipelines[0], stages: draft.pipelines[0].stages.map((v, i) => (i === idx ? { ...v, outcome } : v)) };
                  setDraft({ ...draft, pipelines: [p0, ...draft.pipelines.slice(1)] });
                }}
                options={outcomes}
              />
              {draft.pipelines[0].stages.length > 2 && (
                <button
                  className="btn"
                  onClick={() => {
                    const p0 = { ...draft.pipelines[0], stages: draft.pipelines[0].stages.filter((_, i) => i !== idx) };
                    setDraft({ ...draft, pipelines: [p0, ...draft.pipelines.slice(1)] });
                  }}
                >
                  <Trash2 size={14} />
                </button>
              )}
            </div>
          ))}
          <div className="grid3" style={{ marginTop: 12 }}>
            <Field name="New stage name">
              <input value={newStage.name} onChange={(e) => setNewStage({ ...newStage, name: e.target.value })} />
            </Field>
            <Field name="Colour">
              <Select value={newStage.color} onChange={(value) => setNewStage({ ...newStage, color: value })}>
                {tones.map((c) => <option key={c} value={c}>{c}</option>)}
              </Select>
            </Field>
            <Field name="What this stage means">
              <Select value={newStage.outcome} onChange={(value) => setNewStage({ ...newStage, outcome: value })} options={outcomes} />
            </Field>
            <Field name="Mandatory field keys (optional)">
              <input placeholder="e.g. cf_monthly_budget" value={newStage.requiredFields} onChange={(e) => setNewStage({ ...newStage, requiredFields: e.target.value })} />
            </Field>
          </div>
          <button
            className="btn primary"
            style={{ marginTop: 8 }}
            onClick={() => {
              if (!newStage.name.trim()) return;
              const p0 = draft.pipelines[0];
              const nextStage = {
                id: newStage.name.toLowerCase().replace(/[^a-z0-9]+/g, "_"),
                name: newStage.name.trim(),
                color: newStage.color,
                outcome: newStage.outcome,
                order: p0.stages.length + 1,
                requiredFields: newStage.requiredFields.split(",").map((x) => x.trim()).filter(Boolean),
                allowedRoles: [],
              };
              setDraft({ ...draft, pipelines: [{ ...p0, stages: [...p0.stages, nextStage] }, ...draft.pipelines.slice(1)] });
              setNewStage({ name: "", color: "#057861", outcome: "open", requiredFields: "" });
            }}
          >
            <Plus size={14} /> Add Stage
          </button>
        </div>
      )}

      {tab === "roles" && (
        <div className="panel">
          <h3>Custom Roles & Permissions</h3>
          <p className="muted">Configure custom roles, record scopes (`own`, `team`, `all`), and module permissions enforced on the backend.</p>
          <div className="stack" style={{ marginTop: 12 }}>
            {draft.roles.map((r, idx) => (
              <div key={r.id} className="card stack">
                <div className="row between">
                  <strong>{r.name} {r.system && <span className="pill">System</span>}</strong>
                  <div className="row gap">
                    <Select
                      style={{ maxWidth: 160 }}
                      value={r.scope}
                      disabled={r.name === "Owner"}
                      onChange={(value) => {
                        const next = draft.roles.map((item, i) => (i === idx ? { ...item, scope: value } : item));
                        setDraft({ ...draft, roles: next });
                      }}
                    >
                      <option value="own">Own records</option>
                      <option value="team">Team records</option>
                      <option value="all">All records</option>
                    </Select>
                    {!r.system && (
                      <button
                        className="btn"
                        aria-label={"Delete " + r.name}
                        onClick={() => setDraft({ ...draft, roles: draft.roles.filter((_, i) => i !== idx) })}
                      >
                        <Trash2 size={14} />
                      </button>
                    )}
                  </div>
                </div>
                {r.name !== "Owner" && (
                  <div className="grid3" style={{ fontSize: 12 }}>
                    {["leads", "tasks", "calls", "inbox", "social", "workflows"].map((mod) => {
                      const flags = r.modules?.[mod] || { create: true, read: true, edit: true, delete: false, export: false };
                      return (
                        <div key={mod} style={{ padding: 6, border: "1px solid var(--line)", borderRadius: 6 }}>
                          <b style={{ textTransform: "capitalize" }}>{mod}</b>
                          <div className="row wrap gap" style={{ marginTop: 4 }}>
                            {["read", "create", "edit", "delete", "export", ...(mod === "calls" ? ["listen", "transcript", "aiReview", "download"] : [])].map((act) => (
                              <label key={act} className="row" style={{ gap: 3 }}>
                                <input
                                  type="checkbox"
                                  checked={!!flags[act]}
                                  onChange={(e) => {
                                    const nextMods = {
                                      ...(r.modules || {}),
                                      [mod]: { ...flags, [act]: e.target.checked },
                                    };
                                    const next = draft.roles.map((item, i) => (i === idx ? { ...item, modules: nextMods } : item));
                                    setDraft({ ...draft, roles: next });
                                  }}
                                />
                                {act}
                              </label>
                            ))}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
                {r.name !== "Owner" && draft.modules.aivoice?.enabled && (
                  <details>
                    <summary>AI Voice permissions</summary>
                    <div className="row wrap gap" style={{ marginTop: 8, fontSize: 13 }}>
                      {VOICE_PERMISSIONS.map(([key, label]) => (
                        <label key={key} className="row" style={{ gap: 5 }}>
                          <input
                            type="checkbox"
                            checked={!!r.voice?.[key]}
                            disabled={key !== "view" && !r.voice?.view}
                            onChange={(e) => {
                              const voice = { ...(r.voice || defaultVoiceFlags(r.name)), [key]: e.target.checked };
                              setDraft({ ...draft, roles: draft.roles.map((item, i) => (i === idx ? { ...item, voice } : item)) });
                            }}
                          />
                          {label}
                        </label>
                      ))}
                    </div>
                  </details>
                )}
              </div>
            ))}
          </div>
          <div className="row gap" style={{ marginTop: 12 }}>
            <input
              placeholder="New role name (e.g. Counsellor)"
              value={newRole.name}
              onChange={(e) => setNewRole({ ...newRole, name: e.target.value })}
            />
            <Select
              style={{ maxWidth: 160 }}
              value={newRole.scope}
              onChange={(value) => setNewRole({ ...newRole, scope: value })}
            >
              <option value="own">Own records</option>
              <option value="team">Team records</option>
              <option value="all">All records</option>
            </Select>
            <button
              className="btn primary"
              onClick={() => {
                const n = newRole.name.trim();
                if (!n || draft.roles.some((r) => r.name.toLowerCase() === n.toLowerCase())) return;
                setDraft({
                  ...draft,
                  roles: [
                    ...draft.roles,
                    { id: "role_" + Date.now(), name: n, scope: newRole.scope, system: false, modules: defaultRoleModules(newRole.scope), voice: defaultVoiceFlags(n) },
                  ],
                });
                setNewRole({ name: "", scope: "own" });
              }}
            >
              <Plus size={14} /> Add Role
            </button>
          </div>
        </div>
      )}

      {tab === "dashboard" && (
        <div className="panel">
          <h3>Dashboard Builder</h3>
          <p className="muted">Enable, disable, and reorder dashboard widgets. Changes apply immediately on Dashboard.</p>
          <div className="stack" style={{ marginTop: 12 }}>
            {draft.dashboard.widgets.map((w, idx) => (
              <div key={w.id} className="row between card">
                <label className="row gap">
                  <input
                    type="checkbox"
                    checked={w.enabled}
                    onChange={(e) => {
                      const nextW = draft.dashboard.widgets.map((item, i) => (i === idx ? { ...item, enabled: e.target.checked } : item));
                      setDraft({ ...draft, dashboard: { ...draft.dashboard, widgets: nextW } });
                    }}
                  />
                  <strong>{w.title}</strong>
                </label>
                <div className="row gap">
                  <button
                    className="btn"
                    disabled={idx === 0}
                    onClick={() => {
                      const arr = [...draft.dashboard.widgets];
                      [arr[idx - 1], arr[idx]] = [arr[idx], arr[idx - 1]];
                      setDraft({ ...draft, dashboard: { ...draft.dashboard, widgets: arr.map((x, i) => ({ ...x, order: i + 1 })) } });
                    }}
                  >
                    ↑
                  </button>
                  <button
                    className="btn"
                    disabled={idx === draft.dashboard.widgets.length - 1}
                    onClick={() => {
                      const arr = [...draft.dashboard.widgets];
                      [arr[idx], arr[idx + 1]] = [arr[idx + 1], arr[idx]];
                      setDraft({ ...draft, dashboard: { ...draft.dashboard, widgets: arr.map((x, i) => ({ ...x, order: i + 1 })) } });
                    }}
                  >
                    ↓
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === "automations" && (
        <div className="panel">
          <h3>Workflow Automation Rules</h3>
          <div className="stack" style={{ marginBottom: 14 }}>
            {draft.automations.map((a, idx) => (
              <div key={a.id} className="row between card">
                <label className="row gap">
                  <input
                    type="checkbox"
                    checked={a.enabled}
                    onChange={(e) => {
                      const next = draft.automations.map((item, i) => (i === idx ? { ...item, enabled: e.target.checked } : item));
                      setDraft({ ...draft, automations: next });
                    }}
                  />
                  <div>
                    <strong>{a.name}</strong>
                    <div className="muted" style={{ fontSize: 12 }}>
                      When <b>{a.trigger}</b> → <b>{a.action}</b> {a.actionText ? `("${a.actionText}")` : ""}
                    </div>
                  </div>
                </label>
                <button className="btn" onClick={() => setDraft({ ...draft, automations: draft.automations.filter((_, i) => i !== idx) })}>
                  <Trash2 size={14} />
                </button>
              </div>
            ))}
          </div>
          <h4>Add Automation Rule</h4>
          <div className="grid2">
            <Field name="Rule name">
              <input value={newAuto.name} onChange={(e) => setNewAuto({ ...newAuto, name: e.target.value })} />
            </Field>
            <Field name="Trigger">
              <Select value={newAuto.trigger} onChange={(value) => setNewAuto({ ...newAuto, trigger: value })}>
                <option value="lead_created">Lead created</option>
                <option value="stage_changed">Stage changed</option>
                <option value="task_overdue">Task overdue</option>
                <option value="call_logged">Call logged</option>
              </Select>
            </Field>
            <Field name="Action">
              <Select value={newAuto.action} onChange={(value) => setNewAuto({ ...newAuto, action: value })}>
                <option value="create_task">Create task</option>
                <option value="ai_call">Let the AI call</option>
                <option value="send_notification">Send notification</option>
                <option value="assign_owner">Assign owner</option>
                <option value="set_stage">Set stage</option>
              </Select>
            </Field>
            <Field name="Task / Notification text">
              <input value={newAuto.actionText} onChange={(e) => setNewAuto({ ...newAuto, actionText: e.target.value })} />
            </Field>
            {["create_task", "ai_call"].includes(newAuto.action) && (
              <Field name="Minutes to wait first">
                <input type="number" min={1} max={43200} value={newAuto.delayMinutes} onChange={(e) => setNewAuto({ ...newAuto, delayMinutes: e.target.value })} />
                {newAuto.action === "ai_call" && <small>Creates a follow-up marked for the AI. It is called only if “Follow-up becomes due” is on under AI Voice, Automatic Calling, and the customer agreed to calls.</small>}
              </Field>
            )}
          </div>
          <button
            className="btn primary"
            style={{ marginTop: 8 }}
            onClick={() => {
              if (!newAuto.name.trim()) return;
              setDraft({
                ...draft,
                automations: [
                  ...draft.automations,
                  {
                    id: "auto_" + Date.now(),
                    name: newAuto.name.trim(),
                    enabled: true,
                    trigger: newAuto.trigger,
                    conditionStage: "",
                    conditionService: "",
                    action: newAuto.action,
                    actionTarget: "",
                    actionText: newAuto.actionText.trim(),
                    delayMinutes: Number(newAuto.delayMinutes) || 60,
                  },
                ],
              });
              setNewAuto({ name: "", trigger: "lead_created", action: "create_task", actionText: "", delayMinutes: 60 });
            }}
          >
            <Plus size={14} /> Add Rule
          </button>
        </div>
      )}

      {tab === "notifications" && (
        <div className="panel">
          <h3>Notification & Security Preferences</h3>
          <div className="stack" style={{ marginTop: 12 }}>
            {[
              ["leadAssigned", "Notify employee when a lead is assigned"],
              ["stageChanged", "Notify owner when a lead changes stage"],
              ["taskAssigned", "Notify employee on task assignment"],
              ["followupDue", "Follow-up due reminders"],
            ].map(([k, label]) => (
              <label key={k} className="row gap card">
                <input
                  type="checkbox"
                  checked={draft.notifications[k]}
                  onChange={(e) => setDraft({ ...draft, notifications: { ...draft.notifications, [k]: e.target.checked } })}
                />
                <span>{label}</span>
              </label>
            ))}
            <div className="grid2" style={{ marginTop: 8 }}>
              <Field name="Data retention (days)">
                <input
                  type="number"
                  min="30"
                  max="3650"
                  value={draft.security.retentionDays}
                  onChange={(e) => setDraft({ ...draft, security: { ...draft.security, retentionDays: Number(e.target.value) || 365 } })}
                />
              </Field>
              <Field name="Recording authorization">
                <label className="row gap" style={{ paddingTop: 8 }}>
                  <input
                    type="checkbox"
                    checked={draft.security.requireRecordingConsent}
                    onChange={(e) => setDraft({ ...draft, security: { ...draft.security, requireRecordingConsent: e.target.checked } })}
                  />
                  Require explicit recording consent
                </label>
              </Field>
            </div>
            <h4>Recordings of employee calls</h4>
            <small className="muted">The app takes over a recording that the phone's own dialer made. The customer's agreement is always needed and cannot be switched off.</small>
            {[
              ["enabled", "Allow recordings of employee calls"],
              ["nativeImport", "Import automatically from the phone's dialer"],
              ["manual", "Allow attaching by hand"],
            ].map(([k, label]) => (
              <label key={k} className="row gap card">
                <input type="checkbox" checked={draft.recording[k]} onChange={(e) => setDraft({ ...draft, recording: { ...draft.recording, [k]: e.target.checked } })} />
                <span>{label}</span>
              </label>
            ))}
            <div className="grid2">
              <Field name="Write down and read through with your own AI">
                <select value={draft.recording.analysis} onChange={(e) => setDraft({ ...draft, recording: { ...draft.recording, analysis: e.target.value } })}>
                  <option value="off">Never</option>
                  <option value="manual">On request</option>
                  <option value="auto">Every recording</option>
                </select>
              </Field>
              <Field name="Language of the calls">
                <select value={draft.recording.language} onChange={(e) => setDraft({ ...draft, recording: { ...draft.recording, language: e.target.value } })}>
                  <option value="auto">Kannada and English</option>
                  <option value="kn">Kannada only</option>
                  <option value="en">English only</option>
                </select>
              </Field>
              <Field name="Delete the sound after (days)">
                <input type="number" min="1" max={draft.security.retentionDays} value={draft.recording.audioDays} onChange={(e) => setDraft({ ...draft, recording: { ...draft.recording, audioDays: Number(e.target.value) || draft.security.retentionDays } })} />
              </Field>
              <Field name="What employees say before recording">
                <input maxLength={300} value={draft.recording.disclosure} onChange={(e) => setDraft({ ...draft, recording: { ...draft.recording, disclosure: e.target.value } })} />
              </Field>
            </div>
          </div>
        </div>
      )}

      {tab === "data" && (
        <div className="panel">
          <h3>Independent Installation & Data Management</h3>
          <p className="muted">Export or import portable installation configuration bundles, download full JSON backups, and inspect automation/import logs.</p>
          <div className="row wrap gap" style={{ marginTop: 12 }}>
            <button className="btn primary" onClick={exportInstallBundle}>
              <Download size={14} /> Export Installation Config
            </button>
            <label className="btn" style={{ cursor: "pointer" }}>
              <Upload size={14} /> Import Installation Config
              <input type="file" accept="application/json" style={{ display: "none" }} onChange={importInstallBundle} />
            </label>
            {ctx.user.owner && <button className="btn" onClick={exportBackup}>
              <Database size={14} /> Download Complete Backup (all businesses)
            </button>}
            <button className="btn" onClick={loadHistory}>
              <RefreshCw size={14} /> Load Execution & Import History
            </button>
          </div>
          {history.runs && (
            <div style={{ marginTop: 16 }}>
              <h4>Recent Automation Runs ({history.runs.length})</h4>
              {history.runs.slice(0, 10).map((r) => (
                <div key={r.id} className="row between" style={{ fontSize: 13, padding: "4px 0", borderBottom: "1px solid var(--line)" }}>
                  <span><b>{r.rule_id}</b> on {r.record_id}</span>
                  <span>{r.status} · {r.detail}</span>
                </div>
              ))}
            </div>
          )}
          {history.jobs && (
            <div style={{ marginTop: 16 }}>
              <h4>Recent CSV/Data Imports ({history.jobs.length})</h4>
              {history.jobs.slice(0, 10).map((j) => (
                <div key={j.id} className="row between" style={{ fontSize: 13, padding: "4px 0", borderBottom: "1px solid var(--line)" }}>
                  <span><b>{j.filename}</b> by {j.actor}</span>
                  <span>{j.imported_rows}/{j.total_rows} imported ({j.status})</span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
