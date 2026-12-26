import { AccessTools, SessionButtons } from "../auth";
import { PhoneSetup } from "./voice";
import { LeadVoice } from "./aivoice/lead";
import { LeadStatus } from "./lead-desk";
import { LeadCalls } from "./recordings";
import { isBusinessAdmin } from "../config-studio.mjs";
import { useState } from "react";
import {
  Archive,
  Edit3,
  MessageCircle,
  Phone,
  Plus,
  Users,
  CalendarDays,
  Clock3,
  NotebookPen,
  LockKeyhole,
  RefreshCw,
  Copy,
  Send,
  Trash2,
  Download,
  Info,
} from "lucide-react";
import {
  day,
  uid,
  date,
  time,
  dateTime,
  parseDate,
  readCSV,
  newLead,
  fresh,
  digits,
  channels,
  money,
  fmt,
} from "../crm-utils.mjs";
import {
  Brand,
  Avatar,
  Stage,
  Field,
  Modal,
  Select,
  useCRM,
  Empty,
} from "./ui";
import { LANGUAGES } from "../voice-config.mjs";
import { ACCESS_ACTIONS, CALL_REVIEW_ACTIONS, memberAccess } from "../config-studio.mjs";
import { ownerOptions, SearchBox } from "./pages";
import { TaskRow } from "./dashboard";
function Foot({ label = "Save", remove, children }) {
  const { busy, close, open } = useCRM();
  return (
    <div className="footer span">
      {remove && (
        <button
          type="button"
          className="icon danger"
          aria-label="Delete"
          onClick={() => open("remove", remove)}
        >
          <Trash2 />
        </button>
      )}
      <span className="grow" />
      {children || (
        <>
          <button className="btn" type="button" disabled={busy} onClick={close}>
            Cancel
          </button>
          <button className="primary" disabled={busy}>
            {busy ? "Please wait…" : label}
          </button>
        </>
      )}
    </div>
  );
}
function Edit({ kind, row, extra }) {
  const {
    save,
    open,
    byId,
    owners,
    leads,
    user,
    now,
    go,
    connections,
    studioConfig,
    pipeline,
    workspace,
    company: { services },
  } = useCRM();
  const leadFields = studioConfig?.leadFields || [];
  const roleChoices = (studioConfig?.roles || [])
    .map((ro) => ro.name)
    .filter((n) => n !== "Owner" && n !== "Business Owner" && (user?.owner || !isBusinessAdmin(n)));
  const selectRoleList = roleChoices.length ? roleChoices : ["Sales", "Social media", "Manager"];
  if (row?.role && !selectRoleList.includes(row.role)) selectRoleList.push(row.role);
  // Employees limited to their own or team records create records assigned to themselves.
  const self = user?.owner ? "me" : user?.memberId || "me";
  const presets = {
    lead: { ...newLead(pipeline.first), owner: self, service: services[0] || "General enquiry" },
    task: {
      title: "",
      owner: byId[extra?.lead]?.owner || self,
      lead: "",
      due: Math.floor(now / 60000) * 60000 + 3600000,
      done: false,
    },
    call: {
      lead: "",
      outcome: "Connected",
      minutes: 0,
      note: "",
      direction: "Outgoing",
    },
    note: { body: "" },
    snippet: { title: "", body: "" },
    member: { name: "", email: "", role: "Sales", enabled: false },
    post: { body: "", due: null, image: "", channel: "Facebook" },
  };
  const [r, set] = useState(() => ({
    ...fresh(kind, presets[kind]),
    ...extra,
    ...row,
  }));
  const [query, Q] = useState("");
  const field = (k) => (v) => set((old) => ({ ...old, [k]: v }));
  const input = (key, name, attrs = {}, full = false) => (
    <Field name={name} full={full}>
      <input
        value={r[key] ?? ""}
        maxLength={220}
        {...attrs}
        onChange={(e) =>
          field(key)(
            attrs.type === "number"
              ? e.target.value === ""
                ? ""
                : Number(e.target.value)
              : e.target.value,
          )
        }
      />
    </Field>
  );
  const select = (key, name, options, props = {}, full = false) => (
    <Field name={name} full={full}>
      <Select
        label={name}
        value={r[key]}
        options={options}
        onChange={field(key)}
        {...props}
      />
    </Field>
  );
  const area = (key, name, max = 2500) => (
    <Field name={name} full>
      <textarea
        value={r[key]}
        maxLength={max}
        onChange={(e) => field(key)(e.target.value)}
        required={key !== "note"}
        rows={4}
      />
    </Field>
  );
  const pickLead = (
    <Field name="Related lead" full>
      <input
        placeholder="Find by name or phone"
        value={query}
        onChange={(e) => {
          Q(e.target.value);
          field("lead")("");
        }}
      />
      <Select
        label="Choose lead"
        value={r.lead}
        onChange={field("lead")}
        required={kind === "call"}
        options={[
          { value: "", label: kind === "call" ? "Choose a lead" : "No lead" },
          ...leads
            .filter(
              (l) =>
                l.id === r.lead ||
                (l.name + " " + l.phone)
                  .toLowerCase()
                  .includes(query.toLowerCase()),
            )
            .map((l) => ({
              label: l.name + (l.company ? " · " + l.company : ""),
              value: l.id,
            })),
        ]}
      />
    </Field>
  );
  const names = {
    lead: "lead",
    task: "task",
    note: "note",
    post: "post",
    member: "member",
    call: "call",
    snippet: "quick reply",
  };
  const title =
    kind === "call"
      ? "Call & log outcome"
      : (row?.id ? "Edit " : kind === "post" ? "Create " : "Add ") +
        names[kind];
  const l = byId[r.lead];
  const submit = (e) => {
    e.preventDefault();
    save(
      r,
      kind === "call"
        ? "Call logged"
        : kind === "note"
          ? "Note added"
          : kind === "post"
            ? "Draft saved"
            : "Saved",
      (saved) => {
        if (kind === "note") open("detail", byId[r.lead]);
        if (kind === "call") go("Calls", { id: saved.id });
        if (kind === "call" && r.outcome === "Callback")
          open("task", null, { lead: r.lead, title: "Call back " + l.name });
        if (kind === "lead" && row?.id) open("detail", saved);
      },
    );
  };
  return (
    <Modal title={title} wide={kind === "lead"}>
      <form onSubmit={submit} className="formgrid">
        {kind === "lead" && (
          <>
            {input("name", "Full name", {
              required: true,
              placeholder: "Contact name",
              autoFocus: true,
            })}
            {input("company", "Business", { placeholder: "Company or brand" })}
            {input("phone", "Phone", {
              type: "tel",
              placeholder: "+91",
              disabled: !!r.remote && r.channel === "WhatsApp",
            })}
            {input("email", "Email", { type: "email" })}
            {select("channel", "Channel", channels, { disabled: !!r.remote })}
            {select("stage", "Stage", pipeline.columns(r.stage ? [r] : []))}
            <Field name="Service">
              <input
                list="svcs"
                required
                maxLength={180}
                value={r.service}
                onChange={(e) => field("service")(e.target.value)}
                onFocus={(e) => e.target.select()}
              />
              <datalist id="svcs">
                {services.map((s) => (
                  <option key={s} value={s} />
                ))}
              </datalist>
            </Field>
            {input("value", "Deal value (₹)", {
              type: "number",
              min: 0,
              max: 1000000000,
              required: true,
            })}
            {select("owner", "Assigned to", ownerOptions(owners))}
            {input("city", "City")}
            {input("tags", "Tags", { placeholder: "e.g. priority, callback" })}
            {select("permission", "Messaging permission", [
              "Unknown",
              "Opted in",
              "Opted out",
            ])}
            {!row?.id && (
              <Field name="Enquiry date · IST" full>
                <input
                  type="date"
                  required
                  value={dateTime(r.created).slice(0, 10)}
                  max={dateTime(Date.now()).slice(0, 10)}
                  onChange={(e) => {
                    if (e.target.value)
                      field("created")(parseDate(e.target.value + "T00:00"));
                  }}
                />
              </Field>
            )}
            {leadFields.map((cf) => {
              const cur = r.custom?.[cf.key];
              const setCf = (val) => set({ ...r, custom: { ...(r.custom || {}), [cf.key]: val } });
              if (cf.type === "Checkbox") {
                return (
                  <Field key={cf.key} name={cf.label}>
                    <label className="row gap">
                      <input type="checkbox" checked={cur === true || cur === "true"} onChange={(e) => setCf(e.target.checked)} />
                      <span>{cf.label}</span>
                    </label>
                  </Field>
                );
              }
              if (cf.type === "Dropdown") {
                return (
                  <Field key={cf.key} name={cf.label}>
                    <select required={cf.required} value={cur || ""} onChange={(e) => setCf(e.target.value)}>
                      <option value="">Select…</option>
                      {(cf.options || []).map((opt) => <option key={opt} value={opt}>{opt}</option>)}
                    </select>
                  </Field>
                );
              }
              if (cf.type === "Notes") {
                return (
                  <Field key={cf.key} name={cf.label} full>
                    <textarea required={cf.required} rows={2} value={cur || ""} onChange={(e) => setCf(e.target.value)} />
                  </Field>
                );
              }
              const inputType =
                cf.type === "Number" || cf.type === "Currency" ? "number"
                  : cf.type === "Email" ? "email"
                  : cf.type === "Phone" ? "tel"
                  : cf.type === "Date" ? "date"
                  : cf.type === "DateTime" ? "datetime-local"
                  : "text";
              return (
                <Field key={cf.key} name={cf.label}>
                  <input
                    type={inputType}
                    required={cf.required}
                    placeholder={cf.placeholder || ""}
                    value={Array.isArray(cur) ? cur.join(", ") : (cur ?? "")}
                    onChange={(e) => setCf(e.target.value)}
                  />
                </Field>
              );
            })}
            <small className="span">
              Select “Opted in” only if the person agreed to your follow-up
              messages. Keep a record in Notes.
            </small>
          </>
        )}
        {kind === "task" && (
          <>
            {input(
              "title",
              "Task",
              { required: true, placeholder: "What needs to happen?" },
              true,
            )}
            <Field name="Due · IST">
              <input
                type="datetime-local"
                required
                value={r.due ? dateTime(r.due) : ""}
                onChange={(e) =>
                  field("due")(
                    e.target.value ? parseDate(e.target.value) : null,
                  )
                }
              />
            </Field>
            {select("owner", "Assigned to", ownerOptions(owners))}
            {pickLead}
            {studioConfig?.modules?.aivoice?.enabled === true && r.lead && (
              <label className="checkbox span">
                <input
                  type="checkbox"
                  checked={!!r.aiCall}
                  onChange={(e) => field("aiCall")(e.target.checked)}
                />
                Let the AI call at this time, if automatic calls for follow-ups are on
              </label>
            )}
            <label className="checkbox span">
              <input
                type="checkbox"
                checked={r.done}
                onChange={(e) => field("done")(e.target.checked)}
              />
              Completed
            </label>
          </>
        )}
        {kind === "call" && (
          <>
            {pickLead}
            {l && (
              <div className="notice span">
                {digits(l.phone) && l.permission !== "Opted out" ? (
                  <a className="primary" href={"tel:+" + digits(l.phone)}>
                    <Phone />
                    Dial {l.phone}
                  </a>
                ) : l.permission === "Opted out" ? (
                  "This lead opted out."
                ) : (
                  <button
                    type="button"
                    className="link"
                    onClick={() => open("lead", l)}
                  >
                    Add a phone number
                  </button>
                )}
              </div>
            )}
            {l && l.permission !== "Opted out" && (
              <div className="span stack">
                <small>Calls use your phone's native SIM dialer. After saving this call log, attach a recording if your phone's dialer saved one and everyone agreed to recording.</small>
              </div>
            )}
            {select("direction", "Direction", ["Outgoing", "Incoming"])}
            {select("outcome", "Outcome", [
              "Connected",
              "No answer",
              "Callback",
              "Busy",
              "Missed",
              "Not interested",
              "Wrong number",
            ])}
            {input("minutes", "Duration (minutes)", {
              min: 0,
              max: 1440,
              type: "number",
              required: true,
            })}
            {area("note", "Shared call notes")}
            <small className="span">
              Everyone in your workspace can read these notes. Add a private
              recording or transcript after saving the log.
            </small>
          </>
        )}
        {kind === "note" && area("body", "Internal note")}
        {kind === "member" && (
          <>
            {user?.owner && user.businesses?.length > 1 && (
              <div className="notice span">
                This role applies in {user.businesses.find((b) => b.id === workspace)?.name} only. The same person can have another role in another business with the same email.
              </div>
            )}
            {input("name", "Full name", { required: true }, true)}
            {input(
              "email",
              "Sign-in email",
              { type: "email", required: r.enabled },
              true,
            )}
            {select(
              "role",
              "Role",
              selectRoleList,
              {},
              true,
            )}
            <label className="checkbox span">
              <input
                type="checkbox"
                checked={r.enabled}
                onChange={(e) => field("enabled")(e.target.checked)}
              />
              Allow workspace access with this email
            </label>
            <AccessEditor
              member={r}
              studioConfig={studioConfig}
              onChange={(access) => field("access")(access)}
            />
            <WorkProfile value={r.work} services={services} set={field("work")} />
            <small className="span">
              Create a sign-in code from Team after saving. No email will be
              sent. Record access applies to the web CRM and the Android app
              and is enforced by the server. Managers and social staff can
              publish posts.
            </small>
          </>
        )}
        {kind === "post" && (
          <>
            {select("channel", "Publish to", ["Facebook", "Instagram"])}
            <Field name="Reminder · IST (optional)">
              <input
                type="datetime-local"
                value={r.due ? dateTime(r.due) : ""}
                onChange={(e) =>
                  field("due")(
                    e.target.value ? parseDate(e.target.value) : null,
                  )
                }
              />
            </Field>
            {area("body", "Caption", 2200)}
            {input(
              "image",
              "Public image URL",
              {
                type: "url",
                pattern: "https://.+",
                placeholder: "https://…/photo.jpg",
                maxLength: 2048,
              },
              true,
            )}
            <small className="span">
              Instagram needs a public JPEG when publishing. Facebook also
              supports text only. Reminders appear here in the app. Posts stay
              private until you publish.
            </small>
          </>
        )}
        {kind === "snippet" && (
          <>
            {input("title", "Reply name", { required: true }, true)}
            {area("body", "Message", 2000)}
            <small className="span">
              Use {"{name}"} and {"{service}"} to personalise replies.
            </small>
          </>
        )}
        <Foot
          label={
            kind === "call"
              ? "Log call"
              : kind === "post"
                ? "Save draft"
                : row?.id
                  ? "Save changes"
                  : "Save " + names[kind]
          }
          remove={
            row?.id && ["member", "post", "snippet", "task"].includes(kind)
              ? r
              : null
          }
        />
      </form>
    </Modal>
  );
}
/** Which qualified customers of the AI this person gets. */
function WorkProfile({ value, services, set }) {
  const w = { available: true, languages: [], services: [], maxOpen: 0, priority: 2, ...value }, put = (x) => set({ ...w, ...x });
  const pick = (key, items) => items.map((v) => (
    <label key={v} className="checkbox">
      <input type="checkbox" checked={w[key].includes(v)} onChange={(e) => put({ [key]: e.target.checked ? [...w[key], v] : w[key].filter((k) => k !== v) })} />
      {v}
    </label>
  ));
  return (
    <fieldset className="span stack">
      <legend>Customers from the AI</legend>
      <label className="checkbox">
        <input type="checkbox" checked={w.available} onChange={(e) => put({ available: e.target.checked })} />
        Can take over qualified customers now
      </label>
      <div><small>Speaks (nothing ticked means any language)</small><div className="row wrap gap">{pick("languages", LANGUAGES)}</div></div>
      <div><small>Knows (nothing ticked means everything)</small><div className="row wrap gap">{pick("services", services)}</div></div>
      <div className="row wrap gap">
        <Field name="Most open customers at once (0 = no limit)">
          <input type="number" min={0} max={1000} value={w.maxOpen} onChange={(e) => put({ maxOpen: Math.max(0, Math.floor(Number(e.target.value) || 0)) })} />
        </Field>
        <Field name="Order">
          <Select label="Order" value={w.priority} options={[{ value: 1, label: "First choice" }, { value: 2, label: "Normal" }, { value: 3, label: "Only when nobody else can" }]} onChange={(priority) => put({ priority })} />
        </Field>
      </div>
    </fieldset>
  );
}
function Detail({ l }) {
  const { owners, tasks, calls, notes, open, go, save, messages, api, studioConfig, notify } =
    useCRM();
  const [aiSummary, setAiSummary] = useState(null);
  const [aiFollowup, setAiFollowup] = useState(null);
  const [aiBusy, setAiBusy] = useState(false);
  const related = [...calls, ...notes, ...(messages[l.id] || [])]
    .filter((x) => x.lead === l.id)
    .sort((a, b) => b.created - a.created);
  const customFields = studioConfig?.leadFields || [];
  const aiEnabled = studioConfig?.modules?.ai?.enabled !== false;
  async function runAi(action) {
    setAiBusy(true);
    try {
      const res = await api({ op: "ai", action, leadId: l.id });
      if (action === "summarize_lead") setAiSummary({ ...res.summary, _source: res.source });
      if (action === "suggest_followup") setAiFollowup({ ...res.suggestion, _source: res.source });
    } catch (e) {
      notify(e.message || "AI request failed");
    } finally {
      setAiBusy(false);
    }
  }
  return (
    <Modal title="Lead details">
      <div className="stack">
        <div className="person">
          <Avatar big name={l.name} channel={l.channel} />
          <div className="grow">
            <h2>{l.name}</h2>
            <small>
              {[l.company, l.city].filter(Boolean).join(" · ") || l.channel}
            </small>
          </div>
          <button className="btn" onClick={() => open("lead", l)}>
            <Edit3 />
            Edit
          </button>
        </div>
        <div className="buttons">
          <Stage value={l.stage} />
          <b>{l.service}</b>
          <b>{money(l.value)}</b>
        </div>
        {l.permission !== "Opted out" &&
          l.phone &&
          !l.archived &&
          l.channel === "WhatsApp" && (
            <a
              className="link"
              target="_blank"
              rel="noreferrer"
              href={"https://wa.me/" + digits(l.phone)}
            >
              Open chat in WhatsApp
            </a>
          )}
        <div className="notice">
          <div>
            {[l.phone, l.email].filter(Boolean).join(" · ") ||
              "No phone or email saved"}
          </div>
          Owner · {owners[l.owner]}
          <br />
          Messaging · {l.permission}
          {l.tags && <div>Tags · {l.tags}</div>}
          {customFields.map((cf) => {
            const val = l.custom?.[cf.key];
            if (val === undefined || val === "" || (Array.isArray(val) && !val.length)) return null;
            return (
              <div key={cf.key}>
                {cf.label} · {Array.isArray(val) ? val.join(", ") : String(val)}
              </div>
            );
          })}
        </div>
        {aiEnabled && (
          <div className="panel stack" style={{ padding: 12 }}>
            <div className="buttons">
              <button className="btn" disabled={aiBusy} onClick={() => runAi("summarize_lead")}>
                AI Conversation Summary
              </button>
              <button className="btn" disabled={aiBusy} onClick={() => runAi("suggest_followup")}>
                AI Follow-up Suggestion
              </button>
            </div>
            {aiSummary && (
              <div className="notice stack" style={{ fontSize: 13 }}>
                <small className="muted">
                  {aiSummary._source === "ai"
                    ? "AI-generated summary"
                    : "Context fallback (AI provider not configured)"}
                </small>
                <div><b>Requirements:</b> {aiSummary.requirements}</div>
                <div><b>History:</b> {aiSummary.history}</div>
                <div><b>Objections:</b> {aiSummary.objections}</div>
                <div><b>Discussion:</b> {aiSummary.discussionPoints}</div>
                <div><b>Pending:</b> {aiSummary.pendingActions}</div>
                <div><b>Next steps:</b> {aiSummary.nextSteps}</div>
              </div>
            )}
            {aiFollowup && (
              <div className="notice stack" style={{ fontSize: 13 }}>
                <small className="muted">
                  {aiFollowup._source === "ai"
                    ? "AI-generated suggestion"
                    : "Template fallback (AI provider not configured)"}
                </small>
                <div><b>Suggested timing:</b> {aiFollowup.suggestedTiming}</div>
                <div><b>Next action:</b> {aiFollowup.nextAction}</div>
                <textarea
                  rows={3}
                  value={aiFollowup.message}
                  onChange={(e) => setAiFollowup({ ...aiFollowup, message: e.target.value })}
                />
                <small className="muted">Review and edit before sending in Inbox or WhatsApp.</small>
              </div>
            )}
          </div>
        )}
        {!l.archived && <LeadStatus lead={l} />}
        {!l.archived && <LeadVoice lead={l} />}
        <LeadCalls lead={l} />
        {Array.isArray(l.stageHistory) && l.stageHistory.length > 0 && (
          <div className="notice" style={{ fontSize: 12 }}>
            <b>Stage history</b>
            {l.stageHistory.slice(-5).map((h, idx) => (
              <div key={idx}>
                {(h.from ? h.from + " → " : "") + h.to} · {h.byName || "User"} · {date(h.at)}
              </div>
            ))}
          </div>
        )}
        {!l.archived && (
          <div className="buttons">
            {l.channel !== "Other" && (
              <button
                className="primary"
                onClick={() => go("Inbox", { active: l.id })}
              >
                <MessageCircle />
                Message
              </button>
            )}
            <button
              className="btn"
              onClick={() => open("call", null, { lead: l.id })}
            >
              <Phone />
              Call
            </button>
            <button
              className="btn"
              onClick={() => open("task", null, { lead: l.id })}
            >
              <CalendarDays />
              Task
            </button>
            <button
              className="btn"
              onClick={() => open("note", null, { lead: l.id })}
            >
              <NotebookPen />
              Note
            </button>
          </div>
        )}
        {tasks
          .filter((t) => t.lead === l.id)
          .map((t) => (
            <TaskRow key={t.id} item={t} />
          ))}
        <h4>Activity</h4>
        {related.slice(0, 20).map((r) => (
          <div className="event" key={r.id}>
            <small>
              {r.kind === "msg"
                ? r.dir === "in"
                  ? "Received"
                  : "Replied"
                : r.kind === "note"
                  ? "Internal note"
                  : r.direction + " call · " + r.outcome}{" "}
              · {date(r.created)} {time(r.created)}
            </small>
            <div>
              {r.body || r.note}
              {r.kind === "call" && (
                <button
                  className="link"
                  onClick={() => go("Calls", { id: r.id })}
                >
                  Open call review
                </button>
              )}
            </div>
          </div>
        ))}
        <small>
          Lead added · {date(l.created)} {time(l.created)}
        </small>
        <button
          className="link"
          onClick={() =>
            save(
              { ...l, archived: !l.archived },
              l.archived ? "Restored" : "Archived",
            )
          }
        >
          <Archive />
          {l.archived ? "Restore lead" : "Archive lead"}
        </button>
      </div>
    </Modal>
  );
}
function Connect({ channel }) {
  const { open, busy, connections, external } = useCRM(),
    wa = channel === "WhatsApp";
  const linked = connections.find((c) => c.name === channel);
  const submit = (e) => {
    e.preventDefault();
    const data = Object.fromEntries(new FormData(e.target));
    if (data.relay) data.relay = data.relay.trim().replace(/\/$/, "");
    external(
      { op: "connect", data: { channel, ...data } },
      channel + " verified and connected",
    );
  };
  return (
    <Modal title={"Connect " + channel}>
      <form className="stack" onSubmit={submit}>
        {linked && (
          <div className="notice">
            Linked to {linked.label}. Reconnecting replaces the current
            credentials.
          </div>
        )}
        <div className="person">
          <Brand size={32} name={channel} />
          <b>
            {wa ? "WhatsApp Cloud API" : "Facebook Login · Page access token"}
          </b>
        </div>
        <p>
          {wa
            ? "In Meta for Developers, open WhatsApp → API Setup. Use your Phone Number ID, not your mobile number. For ongoing use, choose a business system user token with WhatsApp messaging and management permissions."
            : channel === "Instagram"
              ? "Link a professional Instagram account to your Facebook Page. Use that Page’s token with instagram_basic, instagram_manage_messages, instagram_manage_comments, instagram_content_publish and Page read access."
              : "Use your Page ID and a Page token with pages_messaging, pages_manage_posts, pages_read_engagement, pages_read_user_content and pages_manage_engagement."}
        </p>
        <a
          className="link"
          href="https://developers.facebook.com/apps/"
          target="_blank"
          rel="noreferrer"
        >
          Open Meta for Developers
        </a>
        {wa && (
          <button type="button" className="link" onClick={() => open("guide")}>
            How to receive incoming messages
          </button>
        )}
        <Field name={wa ? "Phone Number ID" : "Facebook Page ID"}>
          <input
            name="asset"
            required
            pattern="[0-9]{5,32}"
            inputMode="numeric"
          />
        </Field>
        <Field name={wa ? "Access token" : "Page access token"}>
          <input
            name="token"
            required
            type="password"
            minLength={15}
            autoComplete="new-password"
          />
        </Field>
        {wa && (
          <>
            <Field name="Receiver URL (optional for outbound only)">
              <input
                name="relay"
                type="url"
                placeholder="https://receiver.yours.workers.dev"
              />
            </Field>
            <Field name="Receiver read key">
              <input
                name="readKey"
                type="password"
                autoComplete="new-password"
                minLength={32}
              />
            </Field>
          </>
        )}
        <small>
          Only enter credentials for this business. Verification checks the
          asset with Meta. It sends no messages or posts.
        </small>
        <div className="buttons">
          <button className="primary" disabled={busy}>
            Verify & connect
          </button>
          {linked && (
            <button
              type="button"
              className="btn danger"
              onClick={() => open("disconnect", channel)}
            >
              Disconnect
            </button>
          )}
        </div>
      </form>
    </Modal>
  );
}
function Import() {
  const { run, api, place, merge, close, notify, allLeads, setError, busy, pipeline } =
    useCRM();
  const [raw, T] = useState("");
  let rows = [],
    fail = "";
  try {
    if (raw) rows = readCSV(raw, pipeline.first);
  } catch (e) {
    fail = e.message;
  }
  const numbers = new Set(allLeads.map((l) => digits(l.phone)).filter(Boolean));
  const unique = rows.filter((r) => {
    let p = digits(r.phone);
    if (p && numbers.has(p)) return false;
    if (p) numbers.add(p);
    return true;
  });
  const commit = () =>
    run(async () => {
      const saved = (await api({ op: "batch", rows: unique })).saved;
      merge(saved);
      close();
      notify(saved.length + " leads imported");
    });
  return (
    <Modal title="Import leads">
      <div className="stack">
        <p>
          Upload a CSV or paste rows below. Use Name, Phone, Company, Service,
          Channel, Email, City, Tags, Value and Date. Date is optional
          (DD/MM/YYYY). Up to 200 at a time.
        </p>
        <input
          type="file"
          accept=".csv,text/csv"
          onChange={async (e) => {
            const f = e.target.files?.[0];
            if (f) {
              if (f.size > 800000) {
                setError("Use a file under 800 KB.");
                T("");
              } else {
                setError("");
                T(await f.text());
              }
            }
          }}
        />
        <textarea
          rows={5}
          placeholder={
            "Name,Phone,Service,Channel,Date"
          }
          value={raw}
          onChange={(e) => T(e.target.value)}
        />
        {fail ? (
          <div className="warning">{fail}</div>
        ) : (
          <b>
            {unique.length} new · {rows.length - unique.length} duplicate
            numbers skipped
          </b>
        )}
        <small>
          Imported leads start with unknown messaging permission. Check consent
          individually. Ten-digit numbers default to India (+91).
        </small>
        <button
          className="primary"
          disabled={!unique.length || busy}
          onClick={commit}
        >
          Import {unique.length} leads
        </button>
      </div>
    </Modal>
  );
}
function Find() {
  const { leads, tasks, posts, open, go, messages } = useCRM();
  const [q, Q] = useState("");
  const query = q.trim().toLowerCase();
  const m = (s) => !!query && s?.toLowerCase().includes(query);
  const matchingLeads = leads.filter(
    (l) =>
      m([l.name, l.company, l.phone, l.email, l.service].join(" ")) ||
      messages[l.id]?.some((t) => m(t.body)),
  );
  const matchingTasks = tasks.filter((t) => m(t.title));
  const matchingPosts = posts.filter((p) => m(p.body));
  const matchCount = matchingLeads.length + matchingTasks.length + matchingPosts.length;
  return (
    <Modal title="Search workspace">
      <div className="stack">
        <SearchBox
          value={q}
          set={Q}
          placeholder="Name, phone, message, task or post"
          autoFocus
        />
        {matchingLeads
          .slice(0, 7)
          .map((l) => (
            <button
              key={l.id}
              className="person"
              onClick={() => open("detail", l)}
            >
              <Avatar name={l.name} channel={l.channel} />
              <div>
                <b>{l.name}</b>
                <small>{l.company || l.service}</small>
              </div>
            </button>
          ))}
        {matchingTasks
          .slice(0, 4)
          .map((t) => (
            <button key={t.id} className="link" onClick={() => open("task", t)}>
              Task · {t.title}
            </button>
          ))}
        {matchingPosts
          .slice(0, 3)
          .map((p) => (
            <button
              key={p.id}
              className="link truncate"
              onClick={() =>
                p.published ? go("Social planner") : open("post", p)
              }
            >
              Post · {p.body.slice(0, 50)}
            </button>
          ))}
        {query && !matchingLeads.length && !matchingTasks.length && !matchingPosts.length && (
          <small>No matches. Try a name, phone number or keyword.</small>
        )}
        <small>
          {query
            ? matchCount
              ? `Showing top matches: ${Math.min(7, matchingLeads.length)} leads, ${Math.min(4, matchingTasks.length)} tasks, ${Math.min(3, matchingPosts.length)} posts.`
              : "No results found."
            : "Type to search leads, messages, tasks and posts."}
        </small>
      </div>
    </Modal>
  );
}
function Approved({ lead }) {
  const { busy, external, connections, go, open } = useCRM();
  const [nonce, N] = useState(uid);
  return (
    <Modal title="WhatsApp template">
      <form
        className="stack"
        onSubmit={async (e) => {
          e.preventDefault();
          const v = Object.fromEntries(new FormData(e.target));
          if (
            !(await external(
              {
                op: "send",
                id: lead.id,
                rev: lead.rev,
                nonce,
                channel: "WhatsApp",
                data: {
                  body: "",
                  template: v.template,
                  language: v.lang,
                  parameters: v.params
                    ? v.params.split("|").map((s) => s.trim())
                    : [],
                },
              },
              "Template accepted by Meta",
            ))
          )
            N(uid());
        }}
      >
        <p>
          To {lead.name} · {lead.phone}
        </p>
        <p>
          Use the exact name and language approved in WhatsApp Manager. Supports
          text templates with optional numbered body fields. Meta charges may
          apply.
        </p>
        {!connections.some((c) => c.name === "WhatsApp") ? (
          <button type="button" className="btn" onClick={() => go("Channels")}>
            Connect WhatsApp
          </button>
        ) : lead.permission !== "Opted in" ? (
          <button
            type="button"
            className="btn"
            onClick={() => open("lead", lead)}
          >
            Review opt-in status
          </button>
        ) : (
          <>
            <Field name="Approved template name">
              <input
                required
                name="template"
                placeholder="enquiry_follow_up"
                pattern="[a-z0-9_]+"
              />
            </Field>
            <Field name="Language code">
              <input required name="lang" placeholder="en_US or kn" />
            </Field>
            <Field name="Values in order, separated by |">
              <input name="params" placeholder="Name | Service" />
            </Field>
            <button className="primary" disabled={busy}>
              Send approved template
            </button>
          </>
        )}
      </form>
    </Modal>
  );
}
export default function Forms() {
  const {
    modal: { type, item, extra },
    company,
    user,
    byId,
    open,
    go,
    close,
    busy,
    connections,
    external,
    remove,
    now,
    today,
    tasks,
    posts,
    notifications = [],
    api,
    merge,
    run,
    load,
    notify,
    workspace,
    switchBusiness,
  } = useCRM();
  if (["invite", "password"].includes(type))
    return <AccessTools action={type} member={item} />;
  if (type === "phoneSetup") return <PhoneSetup />;
  if (type === "workspace")
    return (
      <Modal title={company.name}>
        <div className="stack">
          {user.businesses?.length > 1 && user.businesses.map((b) => (
            <button key={b.id} className="btn" aria-pressed={b.id === workspace} disabled={busy || b.id === workspace || b.status !== "active"} onClick={() => switchBusiness(b.id)}>
              {b.name}
              <small>{b.id === workspace ? "Open now" : b.status !== "active" ? "Deactivated" : b.role === "Owner" ? "Super Admin" : b.role}</small>
            </button>
          ))}
          <button
            className="btn"
            disabled={busy}
            onClick={() =>
              run(async () => {
                await load();
                close();
                notify("Refreshed");
              })
            }
          >
            <RefreshCw />
            Refresh workspace
          </button>
          <button className="link" onClick={() => go("Channels")}>
            Manage channels
          </button>
          <button className="link" onClick={() => go("Team")}>
            Team & permissions
          </button>
          <SessionButtons />
          <small>All dates and reminders use India Standard Time.</small>
        </div>
      </Modal>
    );
  if (type === "alerts") {
    const pending = tasks.filter((t) => !t.done && t.due < today + day),
      planned = posts.filter((p) => !p.published && p.due && p.due <= now);
    const unreadNotifs = notifications.filter((n) => !n.read);
    return (
      <Modal title="Notifications & Reminders">
        <div className="stack">
          {unreadNotifs.length > 0 && (
            <div className="between">
              <b>Workspace notifications ({unreadNotifs.length} unread)</b>
              <button
                className="link"
                onClick={() =>
                  run(async () => {
                    await api({ op: "notifications", action: "markAllRead" });
                    await load();
                    notify("All notifications marked read");
                  })
                }
              >
                Mark all read
              </button>
            </div>
          )}
          {notifications.slice(0, 10).map((n) => (
            <div key={n.id} className="line" style={{ opacity: n.read ? 0.65 : 1 }}>
              <div className="grow">
                <b>{n.title}</b>
                <div style={{ fontSize: 13 }}>{n.body}</div>
              </div>
              {!n.read && (
                <button
                  className="btn"
                  onClick={() =>
                    run(async () => {
                      const res = await api({ op: "notifications", action: "markRead", id: n.id });
                      if (res.saved) merge(res.saved);
                    })
                  }
                >
                  Read
                </button>
              )}
            </div>
          ))}
          {pending.map((t) => (
            <TaskRow item={t} key={t.id} />
          ))}
          {planned.map((p) => (
            <button
              className="line"
              key={p.id}
              onClick={() => open("publish", p)}
            >
              <Brand name={p.channel} />
              Post due · {date(p.due)}
            </button>
          ))}
          {!pending.length && !planned.length && !notifications.length && (
            <Empty title="You’re up to date" />
          )}
          <button className="btn" onClick={() => go("Tasks")}>
            All tasks
          </button>
        </div>
      </Modal>
    );
  }
  if (type === "detail") return <Detail l={byId[item.id]} />;
  if (type === "search") return <Find />;
  if (type === "template") return <Approved lead={item} />;
  if (type === "import") return <Import />;
  if (type === "connect") return <Connect channel={item} />;
  if (type === "guide")
    return (
      <Modal title="WhatsApp receiver setup">
        <div className="stack">
          <p>
            Meta needs a public HTTPS webhook. Deploy this small receiver
            separately so your CRM stays private. It queues new WhatsApp text
            and media descriptions, not your phone’s chat history.
          </p>
          <a
            href="/whatsapp-receiver.mjs"
            download="whatsapp-receiver.mjs"
            className="btn"
          >
            <Download />
            Download receiver code
          </a>
          <ol>
            <li>
              Create a Cloudflare Worker, paste the downloaded module and bind a
              new D1 database as <b>DB</b>.
            </li>
            <li>
              Add <b>PHONE_ID</b> (Phone Number ID) and secrets{" "}
              <b>APP_SECRET</b> (from your Meta app), <b>VERIFY_TOKEN</b> and{" "}
              <b>READ_KEY</b>. Generate separate random keys of at least 32
              characters for the last two.
            </li>
            <li>
              Deploy. In Meta’s WhatsApp webhook settings, enter the Worker URL
              ending with <b>/webhook</b> and your verify token. Subscribe to{" "}
              <b>messages</b> and link your WhatsApp Business account.
            </li>
            <li>
              In the CRM enter the base Worker URL without /webhook, plus
              READ_KEY and WhatsApp credentials. Use Sync inbox regularly. Up to
              100 queued events are read per sync. Old uncollected events expire
              after 7 days on the next request.
            </li>
          </ol>
          <button
            className="primary"
            onClick={() => open("connect", "WhatsApp")}
          >
            WhatsApp settings
          </button>
        </div>
      </Modal>
    );
  if (type === "disconnect" || type === "remove")
    return (
      <Modal
        title={
          type === "remove"
            ? "Remove " + item.kind + "?"
            : "Disconnect " + item + "?"
        }
      >
        <div className="stack">
          <p>
            {type === "remove"
              ? "This removes the selected record from the workspace."
              : "Stored credentials will be removed. Your saved leads and conversations will remain. Revoke Meta access and stop any external receiver separately."}
          </p>
          <button
            disabled={busy}
            className="btn danger"
            onClick={() =>
              type === "remove"
                ? remove(item)
                : external({ op: "disconnect", channel: item }, "Disconnected")
            }
          >
            {type === "remove" ? "Remove" : "Disconnect"}
          </button>
        </div>
      </Modal>
    );
  if (type === "publish") {
    const c = connections.find((c) => c.name === item.channel);
    return (
      <Modal title="Review post">
        <div className="stack">
          <div className="inline">
            <Brand name={item.channel} />
            <b>{c?.label || item.channel}</b>
          </div>
          <p className="prose">{item.body}</p>
          {item.image && (
            <a
              href={item.image}
              className="link"
              target="_blank"
              rel="noreferrer"
            >
              Check attached image
            </a>
          )}
          {!user.canPublish ? (
            <p>Ask your manager to publish this draft.</p>
          ) : !c ? (
            <button className="btn" onClick={() => go("Channels")}>
              Connect {item.channel}
            </button>
          ) : (
            <button
              className="primary"
              disabled={busy}
              onClick={() =>
                external(
                  {
                    op: "publish",
                    channel: item.channel,
                    id: item.id,
                    rev: item.rev,
                  },
                  "Published to " + item.channel,
                )
              }
            >
              Publish now on {item.channel}
            </button>
          )}
          <button className="btn" onClick={() => open("post", item)}>
            Edit draft
          </button>
        </div>
      </Modal>
    );
  }
  return <Edit kind={type} row={item} extra={extra} />;
}

const modules = [
  ["leads", "Leads & notes"],
  ["tasks", "Follow-ups"],
  ["calls", "Calls"],
  ["inbox", "Inbox"],
  ["social", "Social planner"],
  ["workflows", "Workflow records"],
];
const allAccessVerbs = [...ACCESS_ACTIONS, ...CALL_REVIEW_ACTIONS];
/** Shows what the member can really do. Changing one box saves the whole table, so nothing else changes with it. */
function AccessEditor({ member, studioConfig, onChange }) {
  const a = memberAccess(member, studioConfig);
  const flags = (m) => a.modules[m];
  const set = (next) => onChange({ ...member.access, ...a, ...next });
  return (
    <div className="span stack">
      <div className="between">
        <small>
          {member.access
            ? "This person has their own access rules. Changing the role does not change them."
            : "This person has the access of their role. Change a box below to give them their own rules."}
        </small>
        {member.access && (
          <button type="button" className="btn" onClick={() => onChange(null)}>
            Use role defaults
          </button>
        )}
      </div>
      <Field name="Record access" full>
        <select
          value={a.scope}
          onChange={(e) => set({ scope: e.target.value })}
        >
          <option value="own">Own records only</option>
          <option value="team">Team records</option>
          <option value="all">All business records</option>
        </select>
      </Field>
      {a.scope === "team" && (
        <Field name="Team name" full>
          <input
            value={a.team}
            maxLength={60}
            placeholder="e.g. North sales"
            onChange={(e) => set({ team: e.target.value })}
          />
        </Field>
      )}
      <table className="permissions">
        <thead>
          <tr>
            <th>Module</th>
            {allAccessVerbs.map((v) => (
              <th key={v}>{v[0].toUpperCase() + v.slice(1)}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {modules.map(([m, label]) => (
            <tr key={m}>
              <td>{label}</td>
              {allAccessVerbs.map((v) => (
                <td key={v}>
                  {m === "calls" || !CALL_REVIEW_ACTIONS.includes(v) ? <input
                    type="checkbox"
                    aria-label={label + " " + v}
                    checked={flags(m)[v]}
                    disabled={v !== "read" && !flags(m).read}
                    onChange={(e) =>
                      set({
                        modules: {
                          ...a.modules,
                          [m]: v === "read" && !e.target.checked
                            ? Object.fromEntries(Object.keys(flags(m)).map((k) => [k, false]))
                            : { ...flags(m), [v]: e.target.checked },
                        },
                      })
                    }
                  /> : null}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
