import { useState, useRef } from "react";
import {
  SlidersHorizontal,
  Plus,
  ChevronRight,
  ArrowLeft,
  ArrowUp,
  ArrowDown,
  X,
  Check,
  Layers3,
  FilePlus2,
  CalendarCheck,
  Store,
  ClipboardList,
  Wrench,
  Factory,
  GraduationCap,
  Building,
  BriefcaseBusiness,
  KeyRound,
  IdCard,
  ReceiptIndianRupee,
  Headphones,
  Truck,
  Contact,
  Ticket,
  ShoppingBag,
  Package,
  Upload,
  Download,
  Archive,
  ArchiveRestore,
  SquareCheckBig,
  Clock3,
  Search,
  Save,
  Copy,
  PenLine,
  FolderLock,
} from "lucide-react";
import {
  presets,
  tones,
  types,
  template,
  validEntry,
  businessProfile,
  businessId,
} from "../workflows.mjs";
import { useCRM, Add, Page, Field, Select, Empty, Modal } from "./ui";
import ConfigStudioPanel from "./config-studio-panel";
import {
  fresh,
  uid,
  dateTime,
  parseDate,
  day,
  date,
  time,
  money,
  csv,
} from "../crm-utils.mjs";
const symbols = [
  FilePlus2,
  ClipboardList,
  Store,
  CalendarCheck,
  Wrench,
  Factory,
  GraduationCap,
  Building,
  BriefcaseBusiness,
  KeyRound,
  IdCard,
  ReceiptIndianRupee,
  Headphones,
  Truck,
  Contact,
  Ticket,
  ShoppingBag,
  Package,
];
function download(name, body, type = "application/json") {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([body], { type }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 3000);
}
function useStudio() {
  const ctx = useCRM();
  function write(r, after) {
    return ctx.run(async () => {
      let data = { ...r };
      if (r.kind === "workitem")
        Object.assign(data, validEntry(r, ctx.byId[r.board].config));
      else
        data.config = (r.kind === "profile" ? businessProfile : template)(
          r.config,
        );
      const saved = (await ctx.api({ op: "studio", data })).saved;
      ctx.merge(saved);
      ctx.notify(
        {
          blueprint: "Design saved",
          workflow: "Workflow added",
          profile: "Business profile saved",
          workitem: "Record saved",
        }[r.kind],
      );
      after?.(saved[0]);
    });
  }
  return { ...ctx, write };
}
function Colour({ value, change }) {
  return (
    <div className="buttons st-colours" role="group" aria-label="Accent colour">
      {tones.map((v, i) => (
        <button
          key={v}
          type="button"
          style={{ background: v }}
          aria-label={["Teal", "Blue", "Purple", "Copper", "Ocean", "Rose"][i]}
          aria-pressed={value === v}
          onClick={() => change(v)}
        >
          {v === value && <Check size={17} />}
        </button>
      ))}
    </div>
  );
}
function Business({ close }) {
  const { company, profile, write, busy } = useStudio();
  const [p, P] = useState(company);
  return (
    <Modal title="Business profile" close={close}>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          write(
            { ...profile, id: profile?.id || businessId, kind: "profile", config: p },
            close,
          );
        }}
      >
        <p>
          Applies to everyone in this workspace. The owner’s sign-in stays the
          same.
        </p>
        <Field name="Business name">
          <input
            required
            maxLength={72}
            value={p.name}
            onChange={(e) => P({ ...p, name: e.target.value })}
          />
        </Field>
        <Field name="Owner display name">
          <input
            required
            maxLength={55}
            value={p.owner}
            onChange={(e) => P({ ...p, owner: e.target.value })}
          />
        </Field>
        <Field name="Products or services · one per line">
          <textarea
            rows={5}
            value={p.services.join("\n")}
            onChange={(e) => P({ ...p, services: e.target.value.split("\n") })}
          />
        </Field>
        <Colour value={p.accent} change={(accent) => P({ ...p, accent })} />
        <div className="footer">
          <button type="button" className="btn" onClick={close}>
            Cancel
          </button>
          <button className="primary" disabled={busy}>
            Save profile
          </button>
        </div>
      </form>
    </Modal>
  );
}
export default function Studio() {
  const { company, designs, boards, go, opts, byId, run, setError, user } =
    useStudio();
  const [row, R] = useState(() =>
    opts.copy && byId[opts.copy]?.kind === "workflow"
      ? fresh("blueprint", { config: byId[opts.copy].config })
      : null,
  );
  const [tab, T] = useState("Configuration"),
    [profile, P] = useState(false);
  const file = useRef();
  function choose(config, source) {
    setError("");
    R(source || fresh("blueprint", { config }));
    window.scrollTo(0, 0);
  }
  function importDesign(e) {
    const f = e.target.files?.[0];
    e.target.value = "";
    if (f)
      run(async () => {
        if (f.size > 512000)
          throw Error("Choose a workflow file under 500 KB.");
        let v;
        try {
          v = JSON.parse(await f.text());
        } catch {
          throw Error("Choose an exported workflow JSON file.");
        }
        choose(template(v));
      });
  }
  if (row)
    return (
      <Designer
        original={row}
        back={() => {
          setError("");
          R(null);
        }}
        saved={(v) => {
          R(null);
          T("Saved designs");
        }}
      />
    );
  return (
    <>
      <Page
        title="CRM Studio"
        hint="Choose a starting point or design your own workflow."
      >
        <button className="btn" onClick={() => P(true)}>
          <SlidersHorizontal />
          Business profile
        </button>
        <button className="btn" onClick={() => file.current.click()}>
          <Upload />
          Import setup
        </button>
        <input
          ref={file}
          type="file"
          accept=".json,application/json"
          hidden
          onChange={importDesign}
        />
        <Add
          label="Blank workflow"
          click={() =>
            choose({ ...presets[0], name: "", accent: company.accent })
          }
        />
      </Page>
      <div className="stack studio">
        <div className="between st-nav">
          <div className="tabs">
            {["Configuration", "Templates", ...(user.owner ? ["Saved designs"] : []), "Installed"].map((x) => (
              <button
                className={tab === x ? "active" : ""}
                key={x}
                onClick={() => T(x)}
              >
                {x}
                {["Saved designs", "Installed"].includes(x)
                  ? " · " + (x === "Installed" ? boards : designs).length
                  : ""}
              </button>
            ))}
          </div>
          <small className="inline">
            <FolderLock size={15} />
            {user.owner ? "Super Admin" : "Business admin"}
          </small>
        </div>
        {tab === "Configuration" ? (
          <ConfigStudioPanel />
        ) : tab === "Templates" ? (
          <div className="st-grid">
            {presets.slice(1).map((v, i) => {
              const Icon = symbols[i + 1];
              return (
                <button
                  key={v.name}
                  className="panel st-card"
                  onClick={() => choose(v)}
                >
                  <span
                    className="st-symbol"
                    style={{ color: v.accent, background: v.accent + "11" }}
                  >
                    <Icon size={21} />
                  </span>
                  <span className="grow">
                    <b>{v.name}</b>
                    <small>
                      {v.record} · {v.stages.length} stages
                    </small>
                  </span>
                  <ChevronRight size={16} />
                </button>
              );
            })}
            <button
              className="panel st-card blank"
              onClick={() =>
                choose({ ...presets[0], name: "", accent: company.accent })
              }
            >
              <span className="st-symbol">
                <Plus />
              </span>
              <span className="grow">
                <b>Start from scratch</b>
                <small>Any business or team</small>
              </span>
            </button>
          </div>
        ) : (
          <div className="panel">
            {(tab === "Installed" ? boards : designs).map((r) => (
              <div className="line st-line" key={r.id}>
                <span
                  className="st-symbol"
                  style={{
                    background: r.config.accent + "11",
                    color: r.config.accent,
                  }}
                >
                  <Layers3 size={20} />
                </span>
                <div className="grow">
                  <b>{r.config.name}</b>
                  <small>
                    {r.config.business || "Reusable"} · {r.config.fields.length}{" "}
                    custom fields
                  </small>
                </div>
                <div className="buttons">
                  <button className="btn" onClick={() => choose(r.config)}>
                    <Copy />
                    Copy
                  </button>
                  {r.kind === "blueprint" ? (
                    <button className="btn" onClick={() => choose(null, r)}>
                      <PenLine />
                      Edit
                    </button>
                  ) : (
                    <button
                      className="primary"
                      onClick={() => go("Workflows", { id: r.id })}
                    >
                      Open
                    </button>
                  )}
                </div>
              </div>
            ))}
            {!(tab === "Installed" ? boards : designs).length && (
              <Empty
                title={
                  tab === "Installed"
                    ? "No workflows installed"
                    : "No saved designs"
                }
                sub="Choose a template or start with a blank workflow."
                action={
                  <button className="link" onClick={() => T("Templates")}>
                    Browse templates
                  </button>
                }
                Icon={Layers3}
              />
            )}
          </div>
        )}
      </div>
      {profile && (
        <Business
          close={() => {
            setError("");
            P(false);
          }}
        />
      )}
    </>
  );
}
function Designer({ original, back, saved }) {
  const { write, go, company, busy, setError, boards, user } = useStudio();
  const [v, V] = useState(original.config),
    [ask, A] = useState(false);
  const patch = (o) => V({ ...v, ...o });
  const change = (key, value) => patch({ [key]: value });
  const field = (i, o) =>
    patch({ fields: v.fields.map((f, k) => (k === i ? { ...f, ...o } : f)) });
  function stage(i, n) {
    const a = [...v.stages];
    [a[i], a[n]] = [a[n], a[i]];
    change("stages", a);
  }
  const label = (k, name, max = 32, ph = "") => (
    <Field name={name}>
      <input
        value={v[k]}
        maxLength={max}
        placeholder={ph}
        onChange={(e) => change(k, e.target.value)}
      />
    </Field>
  );
  let checked, problem;
  try {
    checked = template(v);
  } catch (e) {
    problem = e.message;
  }
  const ready = () => {
    if (problem) {
      setError(problem);
      window.scrollTo(0, 0);
      return false;
    }
    setError("");
    return true;
  };
  const exportConfig = () => {
    if (ready())
      download(
        "Workflow-" + checked.name.replace(/[^\p{L}\p{N}_-]+/gu, "-") + ".json",
        JSON.stringify(checked, null, 2),
      );
  };
  const install = () =>
    write(fresh("workflow", { config: checked }), (r) =>
      go("Workflows", { id: r.id }),
    );
  return (
    <div className="studio">
      <Page
        title="Workflow editor"
        hint="Save a private design, export it for a client or add it to this workspace."
      >
        <button className="btn" onClick={back}>
          <ArrowLeft />
          Studio
        </button>
        <button className="btn" onClick={exportConfig}>
          <Download />
          Export setup
        </button>
        {user.owner && <button
          className="btn"
          disabled={busy}
          onClick={() =>
            ready() && write({ ...original, config: checked }, saved)
          }
        >
          <Save />
          Save design
        </button>}
        <button
          className="primary"
          disabled={busy}
          onClick={() => ready() && A(true)}
        >
          Use workflow
          <ChevronRight />
        </button>
      </Page>
      <div className="st-config">
        <div className="stack">
          <section className="panel pad stack">
            <h2>Basics</h2>
            <div className="formgrid">
              {label("name", "Workflow name", 55, "e.g. Tailoring orders")}
              {label(
                "business",
                "Business label · optional",
                72,
                "Any business",
              )}
              {label("record", "What do you track?", 32, "Order")}
              {label("party", "Who is it for?", 32, "Customer")}
              <Field name="Follow up after (days)">
                <input
                  type="number"
                  value={v.days}
                  min={0}
                  max={365}
                  onChange={(e) =>
                    change("days", e.target.value === "" ? "" : +e.target.value)
                  }
                />
              </Field>
              <label className="checkbox">
                <input
                  type="checkbox"
                  checked={v.trackValue}
                  onChange={(e) => change("trackValue", e.target.checked)}
                />
                Track value in ₹
              </label>
            </div>
            <Colour value={v.accent} change={(x) => change("accent", x)} />
          </section>
          <section className="panel pad stack">
            <div className="between">
              <h2>Stages</h2>
              <button
                className="link"
                disabled={v.stages.length >= 14}
                onClick={() => change("stages", [...v.stages, ""])}
              >
                <Plus />
                Add stage
              </button>
            </div>
            <div className="st-steps">
              {v.stages.map((s, i) => (
                <div key={i} className="inline">
                  <small>{i + 1}</small>
                  <input
                    aria-label={"Stage " + (i + 1)}
                    placeholder="Stage name"
                    maxLength={32}
                    value={s}
                    onChange={(e) =>
                      change(
                        "stages",
                        v.stages.map((a, k) => (k === i ? e.target.value : a)),
                      )
                    }
                  />
                  <button
                    className="icon"
                    disabled={!i}
                    aria-label={"Move stage " + (i + 1) + " up"}
                    onClick={() => stage(i, i - 1)}
                  >
                    <ArrowUp />
                  </button>
                  <button
                    className="icon"
                    disabled={i === v.stages.length - 1}
                    aria-label={"Move stage " + (i + 1) + " down"}
                    onClick={() => stage(i, i + 1)}
                  >
                    <ArrowDown />
                  </button>
                  <button
                    className="icon"
                    disabled={v.stages.length <= 2}
                    aria-label={"Remove stage " + (i + 1)}
                    onClick={() =>
                      change(
                        "stages",
                        v.stages.filter((a, k) => k !== i),
                      )
                    }
                  >
                    <X />
                  </button>
                </div>
              ))}
            </div>
            <small>
              The last stage marks work complete. Due reminders stop there.
            </small>
          </section>
          <section className="panel pad stack">
            <div className="between">
              <h2>Custom fields</h2>
              <button
                className="link"
                disabled={v.fields.length >= 24}
                onClick={() =>
                  change("fields", [
                    ...v.fields,
                    {
                      key: "f" + uid(),
                      type: "Text",
                      label: "",
                      required: false,
                      options: [],
                    },
                  ])
                }
              >
                <Plus />
                Add field
              </button>
            </div>
            {v.fields.length === 0 && (
              <small>
                Add details such as size, job number or a delivery date.
              </small>
            )}
            {v.fields.map((f, i) => (
              <div key={f.key} className="st-field">
                <input
                  value={f.label}
                  aria-label={"Field " + (i + 1)}
                  maxLength={55}
                  placeholder="Field name"
                  onChange={(e) => field(i, { label: e.target.value })}
                />
                <Select
                  label={"Type " + (i + 1)}
                  options={types}
                  value={f.type}
                  onChange={(type) => field(i, { type })}
                />
                <label className="checkbox">
                  <input
                    type="checkbox"
                    checked={f.required}
                    onChange={(e) => field(i, { required: e.target.checked })}
                  />
                  Required
                </label>
                <button
                  className="icon"
                  aria-label={"Remove field " + (i + 1)}
                  onClick={() =>
                    change(
                      "fields",
                      v.fields.filter((a, k) => k !== i),
                    )
                  }
                >
                  <X />
                </button>
                {f.type === "Choice" && (
                  <Field name="Options · one per line" full>
                    <textarea
                      value={f.options.join("\n")}
                      placeholder={"Small\nMedium\nLarge"}
                      onChange={(e) =>
                        field(i, { options: e.target.value.split("\n") })
                      }
                    />
                  </Field>
                )}
              </div>
            ))}
          </section>
        </div>
        <div className="stack st-preview">
          <article className="panel" style={{ "--brand": v.accent }}>
            <div className="between st-top">
              <span>{v.business || company.name}</span>
              <small>Preview</small>
            </div>
            <div className="pad stack">
              <h2>{v.name || "Untitled workflow"}</h2>
              <div className="buttons st-pills">
                {v.stages.map((s, i) => (
                  <span key={i}>{s || "Stage"}</span>
                ))}
              </div>
              <b>New {v.record || "record"}</b>
              {[
                v.party || "Contact",
                ...(v.trackValue ? ["Value (₹)"] : []),
              ].map((label, i) => (
                <div key={i} className="st-placeholder">
                  {label}
                </div>
              ))}
              {v.fields.map((f) => (
                <div key={f.key} className="st-placeholder">
                  {f.label || "Custom field"}
                  {f.required ? " *" : ""}
                  <small>{f.type}</small>
                </div>
              ))}
              <small className="inline">
                <Clock3 size={15} />
                {v.days === 0
                  ? "Follow up today"
                  : "Follow up in " +
                    v.days +
                    (v.days === 1 ? " day" : " days")}
              </small>
            </div>
          </article>
          <small>
            Export includes these labels and settings only. Keep personal
            information out of field names.
          </small>
        </div>
      </div>
      {ask && (
        <Modal
          title="Add this workflow?"
          close={() => {
            A(false);
            setError("");
          }}
        >
          <div className="stack">
            <p>
              All enabled team members at <b>{company.name}</b> will be able to
              see and edit records in <b>{v.name}</b>. To set up a different
              company, import the setup on its own installation.
            </p>
            <p>
              This creates a separate board. Future design changes leave
              existing records unchanged.
            </p>
            {boards.some((b) => b.config.name === v.name) && (
              <div className="warning">
                Another board already has this name. Choose a different name to
                distinguish them.
              </div>
            )}
            <div className="footer">
              <button className="btn" onClick={() => A(false)}>
                Cancel
              </button>
              <button
                className="primary"
                disabled={busy || boards.some((b) => b.config.name === v.name)}
                onClick={install}
              >
                Add to workspace
              </button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}
function ItemEditor({ board, initial, close }) {
  const { write, owners, leads, byId, busy, open } = useStudio();
  const c = board.config;
  const [r, R] = useState(initial);
  const change = (key, value) => R((old) => ({ ...old, [key]: value }));
  const save = (e, task = false) => {
    e.preventDefault();
    write(r, (saved) => {
      close();
      if (task)
        open("task", null, {
          title: ("Follow up · " + saved.title).slice(0, 215),
          due: saved.due || Date.now() + day,
          owner: saved.owner,
          lead: saved.lead,
        });
    });
  };
  const input = (f) => {
    const set = (v) => change("values", { ...r.values, [f.key]: v });
    const attrs = {
      required: f.required,
      value: r.values[f.key] ?? "",
      onChange: (e) => set(e.target.value),
    };
    if (f.type === "Choice")
      return (
        <Select
          label={f.label}
          {...attrs}
          onChange={set}
          options={[{ label: "Choose…", value: "" }, ...f.options]}
        />
      );
    if (f.type === "Notes")
      return <textarea {...attrs} maxLength={2400} rows={3} />;
    return (
      <input
        {...attrs}
        type={
          { Number: "number", Phone: "tel", Amount: "number", Date: "date" }[
            f.type
          ] || "text"
        }
        step={
          f.type === "Number" ? "any" : f.type === "Amount" ? "0.01" : undefined
        }
        min={f.type === "Amount" ? 0 : undefined}
        maxLength={250}
      />
    );
  };
  const choices = [
    { value: "", label: "No linked lead" },
    ...leads.map((l) => ({ label: l.name, value: l.id })),
  ];
  if (r.lead && !leads.some((l) => l.id === r.lead))
    choices.push({ label: byId[r.lead]?.name || "Archived", value: r.lead });
  return (
    <Modal wide title={(r.rev ? "Edit " : "New ") + c.record} close={close}>
      <form
        className="stack"
        onSubmit={(e) => save(e, e.nativeEvent.submitter?.value === "task")}
      >
        <div className="formgrid">
          <Field name={c.record + " title *"} full>
            <input
              maxLength={200}
              required
              autoFocus
              value={r.title}
              onChange={(e) => change("title", e.target.value)}
            />
          </Field>
          <Field name={c.party}>
            <input
              maxLength={200}
              value={r.contact}
              onChange={(e) => change("contact", e.target.value)}
            />
          </Field>
          <Field name="Linked CRM lead">
            <Select
              label="Linked CRM lead"
              value={r.lead}
              options={choices}
              onChange={(id) =>
                R({ ...r, lead: id, contact: byId[id]?.name || r.contact })
              }
            />
          </Field>
          <Field name="Stage">
            <Select
              label="Stage"
              value={r.stage}
              options={c.stages}
              onChange={(v) => change("stage", v)}
            />
          </Field>
          <Field name="Assigned to">
            <Select
              label="Assigned to"
              value={r.owner}
              options={Object.entries(owners).map(([value, label]) => ({
                value,
                label,
              }))}
              onChange={(v) => change("owner", v)}
            />
          </Field>
          <Field name="Follow-up (IST)">
            <input
              type="datetime-local"
              value={r.due ? dateTime(r.due) : ""}
              onChange={(e) =>
                change("due", e.target.value ? parseDate(e.target.value) : null)
              }
            />
          </Field>
          {c.trackValue && (
            <Field name="Value (₹)">
              <input
                type="number"
                step="0.01"
                min={0}
                value={r.amount}
                onChange={(e) => change("amount", Number(e.target.value))}
              />
            </Field>
          )}
          {c.fields.map((f) => (
            <Field
              key={f.key}
              name={
                f.label +
                (f.type === "Amount" ? " (₹)" : "") +
                (f.required ? " *" : "")
              }
              full={f.type === "Notes"}
            >
              {input(f)}
            </Field>
          ))}
          <Field name="Team notes" full>
            <textarea
              value={r.note}
              maxLength={2500}
              rows={2}
              onChange={(e) => change("note", e.target.value)}
            />
          </Field>
        </div>
        <div className="footer buttons">
          {r.rev && (
            <button
              type="button"
              className="btn"
              disabled={busy}
              onClick={() =>
                write({ ...initial, archived: !initial.archived }, close)
              }
            >
              {r.archived ? <ArchiveRestore /> : <Archive />}
              {r.archived ? "Restore" : "Archive"}
            </button>
          )}
          <span className="grow" />
          <button className="btn" type="submit" value="task" disabled={busy}>
            <SquareCheckBig />
            Save & plan task
          </button>
          <button className="primary" type="submit" disabled={busy}>
            Save record
          </button>
        </div>
      </form>
    </Modal>
  );
}
export function WorkflowDesk() {
  const {
    opts,
    boards,
    workitems,
    user,
    go,
    owners,
    setError,
    now,
    busy,
    write,
    company,
  } = useStudio();
  const [item, I] = useState(null),
    [q, Q] = useState(""),
    [filter, F] = useState("Open & complete");
  const board = boards.find((b) => b.id === opts.id) || boards[0];
  const studio = () => go("CRM Studio");
  if (!board)
    return (
      <>
        <Page title="Workflows" hint="Your team’s custom processes." />
        {
          <div className="panel">
            <Empty
              Icon={Layers3}
              title="No workflows yet"
              sub={
                user.admin
                  ? "Set up orders, appointments, tickets or a process of your own."
                  : "The owner can add workflows in CRM Studio."
              }
              action={
                user.admin && <Add label="Open CRM Studio" click={studio} />
              }
            />
          </div>
        }
      </>
    );
  const c = board.config;
  const records = workitems.filter((r) => r.board === board.id);
  const due = (r) =>
    r.due && r.due <= now && r.stage !== c.stages.at(-1) && !r.archived;
  const active = records.filter((r) => !r.archived);
  const visible = records.filter(
    (r) =>
      (filter === "Archived"
        ? r.archived
        : filter === "Follow-up due"
          ? due(r)
          : !r.archived) &&
      [
        r.title,
        r.contact,
        r.note,
        owners[r.owner],
        ...Object.values(r.values),
      ].some((v) => v?.toLowerCase().includes(q.trim().toLowerCase())),
  );
  const add = (stage) =>
    I(
      fresh("workitem", {
        board: board.id,
        title: "",
        contact: "",
        lead: "",
        stage,
        owner: "me",
        note: "",
        amount: 0,
        due: Date.now() + c.days * day,
        values: {},
        archived: false,
      }),
    );
  const exportRows = () =>
    download(
      "Workflow-records.csv",
      "\ufeff" +
        csv([
          [
            c.record,
            c.party,
            "Stage",
            "Owner",
            "Follow-up (IST)",
            ...(c.trackValue ? ["Value (INR)"] : []),
            ...c.fields.map((f) => f.label),
            "Notes",
            "Archived",
          ],
          ...visible.map((r) => [
            r.title,
            r.contact,
            r.stage,
            owners[r.owner],
            r.due ? dateTime(r.due) : "",
            ...(c.trackValue ? [r.amount] : []),
            ...c.fields.map((f) => r.values[f.key]),
            r.note,
            r.archived ? "Yes" : "No",
          ]),
        ]),
      "text/csv;charset=utf-8",
    );
  return (
    <div className="studio" style={{ "--green": c.accent }}>
      <Page
        title={c.name}
        hint={
          (c.business || company.name) +
          " · " +
          active.length +
          (active.length === 1 ? " record · " : " records · ") +
          active.filter(due).length +
          (active.filter(due).length === 1
            ? " follow-up due"
            : " follow-ups due") +
          (c.trackValue
            ? " · " + money(active.reduce((n, r) => n + r.amount, 0)) + " total"
            : "")
        }
      >
        {user.admin && (
          <button
            className="btn"
            onClick={() => go("CRM Studio", { copy: board.id })}
          >
            <Copy />
            Copy design
          </button>
        )}
        <button className="btn" disabled={!visible.length} onClick={exportRows}>
          <Download />
          Export CSV
        </button>
        <Add
          label={"New " + c.record}
          click={() => {
            F("Open & complete");
            Q("");
            add(c.stages[0]);
          }}
        />
      </Page>
      <div className="filters">
        <Select
          label="Workflow"
          options={boards.map((b) => ({ label: b.config.name, value: b.id }))}
          value={board.id}
          onChange={(id) => go("Workflows", { id })}
        />
        <div className="filter">
          <Search size={17} />
          <input
            placeholder="Find record or owner"
            value={q}
            onChange={(e) => Q(e.target.value)}
          />
        </div>
        <Select
          label="Show"
          value={filter}
          options={["Open & complete", "Follow-up due", "Archived"]}
          onChange={F}
        />
        {user.admin && (
          <button className="link" onClick={studio}>
            <SlidersHorizontal />
            CRM Studio
          </button>
        )}
      </div>
      <div className="board st-board">
        {c.stages.map((s) => {
          const list = visible
            .filter((r) => r.stage === s)
            .sort((a, b) => (a.due || Infinity) - (b.due || Infinity));
          return (
            <section className="lane" key={s}>
              <div className="between">
                <b>{s}</b>
                <span className="tag">{list.length}</span>
                {filter === "Open & complete" && (
                  <button
                    className="icon"
                    aria-label={"Add in " + s}
                    onClick={() => add(s)}
                  >
                    <Plus />
                  </button>
                )}
              </div>
              {list.map((r) => (
                <div key={r.id} className="deal panel stack">
                  <button className="st-open" onClick={() => I(r)}>
                    <b>{r.title}</b>
                    {r.contact && <small>{r.contact}</small>}
                    {c.trackValue && <strong>{money(r.amount)}</strong>}
                    <small>{owners[r.owner] || "Unassigned"}</small>
                    {r.due && s !== c.stages.at(-1) && (
                      <small style={{ color: due(r) ? "#b63b25" : undefined }}>
                        <Clock3 size={13} /> {date(r.due)} · {time(r.due)}
                      </small>
                    )}
                  </button>
                  <Select
                    label={"Move " + r.title}
                    disabled={busy || r.archived}
                    value={r.stage}
                    onChange={(stage) => write({ ...r, stage })}
                    options={c.stages}
                  />
                </div>
              ))}
              {!list.length && <small className="st-empty">No records</small>}
            </section>
          );
        })}
      </div>
      {item && (
        <ItemEditor
          board={board}
          initial={item}
          close={() => {
            I(null);
            setError("");
          }}
        />
      )}
    </div>
  );
}
