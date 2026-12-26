import { useState, useRef, useEffect } from "react";
import { isBusinessAdmin } from "../config-studio.mjs";
import {
  Search,
  Filter,
  Plus,
  Download,
  FileInput,
  Phone,
  PhoneCall,
  PhoneIncoming,
  PhoneOutgoing,
  CalendarDays,
  Clock3,
  RefreshCw,
  Copy,
  CheckCheck,
  MessageCircle,
  Send,
  ChevronLeft,
  MoreHorizontal,
  UserRound,
  Trash2,
  ClipboardList,
  Archive,
  Plug,
  Settings,
  BookOpen,
  Edit3,
  SendHorizontal,
  Users,
  CalendarPlus,
  Check,
  FilePenLine,
  Info,
  Activity,
} from "lucide-react";
import {
  day,
  channels,
  fmt,
  date,
  money,
  time,
  relative,
  uid,
  parseDate,
  dateTime,
  digits,
} from "../crm-utils.mjs";
import { Brand, Avatar, Add, Empty, useCRM, Select, Page, Stage } from "./ui";
import { TaskRow } from "./dashboard";
const filters = (arr, all) => [{ label: all, value: "All" }, ...arr];
export const ownerOptions = (owners) =>
  Object.entries(owners).map(([value, label]) => ({ value, label }));
const match = (l, q) =>
  [l.name, l.company, l.phone, l.service, l.tags, l.email, l.city]
    .join(" ")
    .toLowerCase()
    .includes(q.toLowerCase().trim());
export function SearchBox({ value, set, placeholder, autoFocus = false }) {
  return (
    <div className="filter">
      <Search size={17} />
      <input
        aria-label={placeholder}
        placeholder={placeholder}
        value={value}
        autoFocus={autoFocus}
        onChange={(e) => set(e.target.value)}
      />
    </div>
  );
}
export function Leads({ board }) {
  const {
    company: { services },
    leads,
    allLeads,
    owners,
    opts,
    open,
    go,
    save,
    exportLeads,
    can,
    today,
    days,
    busy,
    messages,
    calls,
    now,
    pipeline,
  } = useCRM();
  const [q, Q] = useState(""),
    [ch, C] = useState(opts.channel || "All"),
    [stage, S] = useState(opts.stage || "All"),
    [owner, O] = useState("All"),
    [arch, A] = useState(false),
    [period, P] = useState(opts.period),
    [svc, F] = useState("All"),
    [onlyOpen, B] = useState(opts.open);
  const [status, H] = useState("All");
  const called = new Map(
    calls
      .slice()
      .reverse()
      .map((c) => [c.lead, c.created]),
  );
  const applies = (l) => {
    const last = messages[l.id]?.[0];
    if (status === "All") return true;
    if (l.permission === "Opted out" || !pipeline.isOpen(l.stage))
      return false;
    if (status === "Needs reply") return last?.dir === "in";
    if (status === "Awaiting reply") return last?.dir === "out";
    if (status === "Untouched")
      return !last && !called.has(l.id) && l.stage === pipeline.first;
    const age =
      today -
      Math.floor(
        (Math.max(last?.created || 0, called.get(l.id) || 0, l.created) +
          19800000) /
          day,
      ) *
        day +
      19800000;
    return age >= 7 * day && age < 16 * day;
  };
  const list = (arch ? allLeads.filter((l) => l.archived) : leads).filter(
    (l) =>
      applies(l) &&
      match(l, q) &&
      (!period || l.created >= today - (days - 1) * day) &&
      (ch === "All" || ch === l.channel) &&
      (stage === "All" || stage === l.stage || (stage === "outcome:won" && pipeline.isWon(l.stage))) &&
      (owner === "All" || owner === l.owner) &&
      (svc === "All" || svc === l.service) &&
      (!onlyOpen || pipeline.isOpen(l.stage)),
  );
  const [limit, setLimit] = useState(40);
  const reset = () => {
    Q("");
    C("All");
    S("All");
    O("All");
    P(false);
    A(false);
    F("All");
    B(false);
    H("All");
  };
  return (
    <>
      <Page
        title={board ? "Pipeline" : arch ? "Archived leads" : "Leads"}
        hint={
          list.length +
          " leads · " +
          money(list.reduce((a, b) => a + b.value, 0)) +
          " total value"
        }
      >
        {!board && (
          <>
            {can("leads", "create") && (
              <button className="btn" onClick={() => open("import")}>
                <FileInput />
                Import
              </button>
            )}
            {can("leads", "export") && (
              <button
                className="btn"
                disabled={!list.length}
                onClick={() => exportLeads(list)}
              >
                <Download />
                Export
              </button>
            )}
          </>
        )}
        {can("leads", "create") && (
          <Add label="Add lead" click={() => open("lead")} />
        )}
      </Page>
      <div className="filters">
        <SearchBox placeholder="Search leads" value={q} set={Q} />
        <Select
          label="Follow-up status"
          value={status}
          onChange={H}
          options={filters(
            [
              "Needs reply",
              "Awaiting reply",
              "Untouched",
              "7–15 days inactive",
            ],
            "All follow-ups",
          )}
        />
        <Select
          label="Source"
          value={ch}
          onChange={C}
          options={filters(channels, "All channels")}
        />
        {!board && (
          <Select
            label="Stage"
            value={stage}
            onChange={S}
            options={filters(
              [
                ...(stage === "outcome:won" ? [{ value: "outcome:won", label: "All won leads" }] : []),
                ...pipeline.columns(leads),
              ],
              "All stages",
            )}
          />
        )}
        <Select
          label="Service"
          value={svc}
          onChange={F}
          options={filters(
            [...new Set([...services, ...leads.map((l) => l.service)])],
            "All services",
          )}
        />
        <Select
          label="Assigned to"
          value={owner}
          onChange={O}
          options={filters(ownerOptions(owners), "All owners")}
        />
        {!board && (
          <button
            className={"btn " + (arch ? "selected" : "")}
            onClick={() => A(!arch)}
          >
            <Archive />
            Archived
          </button>
        )}
        {period && (
          <button className="link" onClick={() => P(false)}>
            Last {days} days ×
          </button>
        )}
        {onlyOpen && (
          <button className="link" onClick={() => B(false)}>
            Open only ×
          </button>
        )}
        {(q ||
          status !== "All" ||
          ch !== "All" ||
          svc !== "All" ||
          arch ||
          owner !== "All" ||
          stage !== "All") && (
          <button className="link" onClick={reset}>
            Reset
          </button>
        )}
      </div>
      {board ? (
        <div className="board">
          {pipeline
            .columns(leads)
            .filter((s) => !onlyOpen || pipeline.isOpen(s))
            .map((s) => {
              const cards = list.filter((l) => l.stage === s);
              return (
                <div
                  className="lane"
                  key={s}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => {
                    e.preventDefault();
                    const l = list.find(
                      (a) => a.id === e.dataTransfer.getData("text/plain"),
                    );
                    if (l && l.stage !== s)
                      save({ ...l, stage: s }, "Moved to " + s);
                  }}
                >
                  <div className="between">
                    <Stage value={s} />
                    <span>{cards.length}</span>
                    <button
                      className="icon"
                      aria-label={"Add to " + s}
                      onClick={() => open("lead", null, { stage: s })}
                    >
                      <Plus />
                    </button>
                  </div>
                  <h4>{money(cards.reduce((sum, l) => sum + l.value, 0))}</h4>
                  {cards.map((l) => (
                    <div
                      key={l.id}
                      className="panel deal"
                      draggable
                      onDragStart={(e) =>
                        e.dataTransfer.setData("text/plain", l.id)
                      }
                    >
                      <button onClick={() => open("detail", l)}>
                        <Brand name={l.channel} />
                        <b>{l.name}</b>
                      </button>
                      <small>{l.company || l.city}</small>
                      <p>{l.service}</p>
                      <div className="between">
                        <strong>{money(l.value)}</strong>
                        <Select
                          label={"Move " + l.name}
                          value={s}
                          onChange={(v) =>
                            save({ ...l, stage: v }, "Moved to " + v)
                          }
                          options={pipeline.columns(leads)}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              );
            })}
        </div>
      ) : (
        <div className="panel scroll">
          <table>
            <thead>
              <tr>
                {[
                  "Lead",
                  "Channel",
                  "Service",
                  "Stage",
                  "Value",
                  "Owner",
                  "Added",
                  "",
                ].map((s) => (
                  <th key={s}>{s}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {list.slice(0, limit).map((l) => (
                <tr
                  key={l.id}
                  onClick={() => open("detail", l)}
                  className="click"
                >
                  <td>
                    <button className="person">
                      <Avatar name={l.name} />
                      <div>
                        <b>{l.name}</b>
                        <small>{l.company || l.phone || l.city}</small>
                      </div>
                    </button>
                  </td>
                  <td>
                    <div className="inline">
                      <Brand name={l.channel} size={17} />
                      {l.channel}
                    </div>
                  </td>
                  <td>{l.service}</td>
                  <td>
                    <Stage value={l.stage} />
                  </td>
                  <td>{money(l.value)}</td>
                  <td>{owners[l.owner]}</td>
                  <td>{date(l.created)}</td>
                  <td>
                    <button aria-label="Details" className="icon">
                      <MoreHorizontal />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {!list.length && (
            <Empty
              title="No matching leads"
              sub="Change your filters, add a lead or import a CSV."
            />
          )}
          {limit < list.length && (
            <button
              className="link padded"
              onClick={() => setLimit(limit + 40)}
            >
              Show more leads
            </button>
          )}
        </div>
      )}
    </>
  );
}
export function Tasks() {
  const { tasks, today, now, open, owners } = useCRM();
  const [tab, T] = useState("Upcoming"),
    [owner, O] = useState("All");
  const rows = tasks.filter(
    (t) =>
      (owner === "All" || t.owner === owner) &&
      (tab === "Completed"
        ? t.done
        : !t.done &&
          (tab === "Today"
            ? t.due >= now && t.due < today + day
            : tab === "Overdue"
              ? t.due < now
              : t.due >= today + day)),
  );
  return (
    <>
      <Page title="Tasks" hint="Follow-ups and reminders · India time">
        <Add label="Add task" click={() => open("task")} />
      </Page>
      <div className="filters">
        <div className="tabs">
          {["Upcoming", "Today", "Overdue", "Completed"].map((x) => (
            <button
              key={x}
              className={tab === x ? "active" : ""}
              onClick={() => T(x)}
            >
              {x}
            </button>
          ))}
        </div>
        <Select
          label="Owner"
          value={owner}
          onChange={O}
          options={filters(ownerOptions(owners), "All owners")}
        />
      </div>
      <div className="panel">
        {rows.map((item) => (
          <TaskRow key={item.id} item={item} full />
        ))}
        {!rows.length && (
          <Empty title="No tasks in this view" Icon={ClipboardList} />
        )}
      </div>
    </>
  );
}
export { default as Calls } from "./voice";
export function Templates() {
  const { snippets, open, notify } = useCRM();
  return (
    <>
      <Page
        title="Quick replies"
        hint="Personalise saved replies with {name} and {service}."
      >
        <Add label="New reply" click={() => open("snippet")} />
      </Page>
      <div className="cards">
        {snippets.map((s) => (
          <div key={s.title + s.id} className="panel pad stack">
            <h2>{s.title}</h2>
            <p className="prose">{s.body}</p>
            <div className="buttons">
              <button
                className="btn"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(s.body);
                    notify("Copied");
                  } catch {
                    open("snippet", s);
                  }
                }}
              >
                <Copy />
                Copy
              </button>
              <button className="btn" onClick={() => open("snippet", s)}>
                <Edit3 />
                {s.id ? "Edit" : "Customise"}
              </button>
            </div>
          </div>
        ))}
      </div>
    </>
  );
}
export function Planner() {
  const { posts, open, now, user } = useCRM();
  const [tab, T] = useState("All");
  const status = (p) =>
    p.published ? "Published" : p.due ? "Planned" : "Drafts";
  const rows = posts
    .filter((p) => tab === "All" || status(p) === tab)
    .sort((a, b) => (a.due || Infinity) - (b.due || Infinity));
  return (
    <>
      <Page
        title="Social planner"
        hint="Plan Facebook and Instagram posts. Publish manually when ready."
      >
        <Add label="Create post" click={() => open("post")} />
      </Page>
      <div className="filters">
        <div className="tabs">
          {["All", "Drafts", "Planned", "Published"].map((x) => (
            <button
              key={x}
              onClick={() => T(x)}
              className={tab === x ? "active" : ""}
            >
              {x}
            </button>
          ))}
        </div>
      </div>
      <div className="cards">
        {rows.map((p) => (
          <div key={p.id} className="panel pad stack">
            <div className="between">
              <b className="inline">
                <Brand name={p.channel} />
                {p.channel}
              </b>
              <span className="tag">
                {p.published
                  ? "Published"
                  : p.due
                    ? p.due <= now
                      ? "Due now"
                      : "Planned"
                    : "Draft"}
              </span>
            </div>
            <p className="prose">{p.body}</p>
            {p.image && (
              <a
                href={p.image}
                target="_blank"
                rel="noreferrer"
                className="link"
              >
                View image
              </a>
            )}
            <small>
              {p.published ? "Published " : p.due ? "Planned " : "Saved "}
              {date(p.published || p.due || p.created)} ·{" "}
              {time(p.published || p.due || p.created)} IST
            </small>
            {!p.published && (
              <div className="buttons">
                <button className="btn" onClick={() => open("post", p)}>
                  <Edit3 />
                  Edit
                </button>
                {user.canPublish && (
                  <button
                    className="primary"
                    onClick={() => open("publish", p)}
                  >
                    <Send />
                    Review & publish
                  </button>
                )}
              </div>
            )}
          </div>
        ))}
      </div>
      {!rows.length && (
        <div className="panel">
          <Empty
            Icon={CalendarDays}
            title="No posts here yet"
            sub="Create a draft or set a reminder for your next post."
          />
        </div>
      )}
    </>
  );
}
export function Team() {
  const { members, open, user, actions, company, business } = useCRM();
  return (
    <>
      <Page title="Team" hint="Manage lead owners and workspace access.">
        {user.admin && <Add label="Add member" click={() => open("member")} />}
      </Page>
      <div className="panel teammates">
        {[...(business === "main" || user.owner ? [{ id: "me", name: user.owner ? user.name : company.owner, role: "Owner" }] : []), ...members].map(
          (m) => (
            <div key={m.id} className="line">
              <div className="person grow">
                <Avatar name={m.name} />
                <div>
                  <b>{m.name}</b>
                  <small>{m.email || m.role}</small>
                </div>
              </div>
              <span className="tag">
                {m.id === "me"
                  ? "Super Admin"
                  : m.enabled
                    ? m.role
                    : "Assignment only"}
              </span>
              {user.admin && m.enabled && (user.owner || !isBusinessAdmin(m.role)) && (
                <button className="btn" onClick={() => open("invite", m)}>
                  Sign-in code
                </button>
              )}
              {user.admin && m.id !== "me" && (user.owner || !isBusinessAdmin(m.role)) && (
                <button
                  className="icon"
                  aria-label="Edit member"
                  onClick={() => open("member", m)}
                >
                  <Edit3 />
                </button>
              )}
            </div>
          ),
        )}
      </div>
      {user.admin && (
        <>
          <div className="notice">
            For staff access, enable a member with their email, then issue a
            sign-in code. Disabling their access or changing their email removes
            their login. All enabled staff can view leads and send replies.
            Managers and social staff can also publish.
          </div>
          <div className="panel">
            <div className="panelhead">
              <h2>Recent workspace activity</h2>
            </div>
            {actions.map((a, i) => (
              <div className="line" key={i}>
                <div className="grow">
                  <b>{a.what}</b>
                  <small>
                    {a.actor} · {date(a.at)} {time(a.at)}
                  </small>
                </div>
                <span className="tag">{a.state}</span>
              </div>
            ))}
            {!actions.length && (
              <Empty title="No live activity loaded" Icon={Activity} />
            )}
          </div>
        </>
      )}
    </>
  );
}
export function Connections() {
  const { connections, open, user, go, busy, external, externalEnabled } =
    useCRM();
  return (
    <>
      <Page title="Channels" hint="Connect the business accounts you manage." />
      {!externalEnabled && (
        <div className="notice">
          External APIs are disabled. This server blocks provider sign-in,
          synchronisation, messaging and publishing until your administrator
          enables them.
        </div>
      )}
      <div className="cards">
        {channels.slice(0, 3).map((ch, i) => {
          const linked = connections.find((c) => c.name === ch);
          return (
            <div className="panel pad stack" key={ch}>
              <div className="between">
                <Brand name={ch} size={36} />
                <span className={"stage " + (linked ? "s4" : "s1")}>
                  {linked ? "Connected" : "Not connected"}
                </span>
              </div>
              <h2>
                {ch}
                {i === 0 ? " Business" : i === 2 ? " Page" : ""}
              </h2>
              <p>
                {
                  [
                    "Receive new enquiries, respond in the service window and send approved text templates.",
                    "Sync DMs and comments, reply and publish a JPEG with a caption.",
                    "Sync Messenger and comments, reply and publish text or photo posts.",
                  ][i]
                }
              </p>
              {linked && <b>{linked.label}</b>}
              <div className="buttons">
                {user.admin && (
                  <button
                    className={linked ? "btn" : "primary"}
                    onClick={() => open("connect", ch)}
                  >
                    {linked ? <Settings /> : <Plug />}
                    {linked ? "Manage" : "Connect " + ch}
                  </button>
                )}
                {linked && (
                  <>
                    <button
                      className="btn"
                      disabled={busy}
                      onClick={() => external({ op: "sync", channel: ch })}
                    >
                      <RefreshCw />
                      Sync inbox
                    </button>
                    {i > 0 && (
                      <button
                        className="btn"
                        disabled={busy}
                        onClick={() =>
                          external({ op: "sync", channel: ch, comments: true })
                        }
                      >
                        Sync comments
                      </button>
                    )}
                  </>
                )}
              </div>
            </div>
          );
        })}
      </div>
      <div className="panel pad stack">
        <h2>Account setup</h2>
        <p>
          Use a Meta developer app with access to your business assets. Add each
          channel separately. Access tokens are verified on the server, then
          stored encrypted. Account verification does not guarantee publishing
          or messaging permissions.
        </p>
        <p>
          Sync pulls recent messages on demand. WhatsApp needs a separate
          webhook receiver for new messages. Facebook and Instagram use the
          linked Facebook Page. Your CRM stays private.
        </p>
        <div className="buttons">
          <a
            className="btn"
            href="https://developers.facebook.com/apps/"
            target="_blank"
            rel="noreferrer"
          >
            Open Meta for Developers
          </a>
          <button className="btn" onClick={() => open("guide")}>
            WhatsApp receiver setup
          </button>
        </div>
      </div>
    </>
  );
}
export function Inbox() {
  const {
    threads,
    opts,
    leads,
    byId,
    messages,
    go,
    open,
    save,
    external,
    connections,
    now,
    snippets,
    busy,
    notify,
  } = useCRM();
  const [ch, C] = useState(opts.channel || "All"),
    [q, Q] = useState(""),
    [unread, U] = useState(false);
  const [active, A] = useState(opts.active || ""),
    [text, T] = useState(opts.draft || ""),
    [comment, R] = useState(""),
    [nonce, N] = useState(uid);
  const bottom = useRef(null);
  const list = threads.filter(
    (t) =>
      match(t.lead, q) &&
      (!unread || t.unread) &&
      (ch === "All" || t.lead.channel === ch),
  );
  const picked = active || list[0]?.lead.id;
  const l = byId[picked],
    items = messages[picked] || [],
    linked = connections.find((c) => c.name === l?.channel);
  const wa = l?.channel === "WhatsApp",
    recent = items.some(
      (m) => m.dir === "in" && !m.comment && now - m.created < day,
    );
  const locked = l?.permission === "Opted out" || l?.archived;
  const reset = () => {
    T("");
    R("");
    N(uid());
  };
  const choose = (a) => {
    A(a);
    reset();
  };
  useEffect(() => {
    if (bottom.current) bottom.current.scrollTop = bottom.current.scrollHeight;
  }, [picked, items.length]);
  const send = async () => {
    if (!text.trim()) return;
    if (
      (await external(
        {
          op: "send",
          id: l.id,
          rev: l.rev,
          channel: l.channel,
          data: { body: text },
          comment,
          nonce,
        },
        "Reply accepted by Meta",
        reset,
      )) === false
    )
      N(uid());
  };
  return (
    <div className={"inbox panel " + (active ? "reading" : "")}>
      <div className="listcol">
        <div className="stack inboxfilter">
          <SearchBox
            value={q}
            set={(v) => {
              Q(v);
              choose("");
            }}
            placeholder="Search conversations"
          />
          <div className="between">
            <Select
              label="Channel"
              value={ch}
              options={filters(channels, "All channels")}
              onChange={(v) => {
                C(v);
                choose("");
              }}
            />
            <button
              className={"btn " + (unread ? "selected" : "")}
              onClick={() => {
                U(!unread);
                choose("");
              }}
            >
              Unread
            </button>
          </div>
        </div>
        <div className="threadlist">
          {list.map(({ lead, last, unread }) => (
            <button
              key={lead.id}
              className={"convo " + (picked === lead.id ? "picked" : "")}
              onClick={() => choose(lead.id)}
            >
              <Avatar name={lead.name} channel={lead.channel} />
              <div className="grow">
                <b className="truncate">{lead.name}</b>
                <small className="truncate">{last.body}</small>
              </div>
              <div className="stamp">
                {relative(last.created, now)}
                {unread && <i />}
              </div>
            </button>
          ))}
          {!list.length && (
            <Empty
              title="No matches"
              sub="Sync connected channels or change filters."
            />
          )}
        </div>
        <button className="syncbar" onClick={() => go("Channels")}>
          <RefreshCw />
          Manage & sync channels
        </button>
      </div>
      {!l ? (
        <Empty
          title="Your inbox is ready"
          sub="Connect WhatsApp, Instagram or Facebook to get started."
          action={
            <button className="primary" onClick={() => go("Channels")}>
              Connect channels
            </button>
          }
        />
      ) : (
        <div className="chat">
          <div className="chatbar">
            <button
              className="mobileonly icon"
              aria-label="Back to chats"
              onClick={() => choose("")}
            >
              <ChevronLeft />
            </button>
            <button className="person grow" onClick={() => open("detail", l)}>
              <Avatar name={l.name} channel={l.channel} />
              <div className="grow">
                <b className="truncate">{l.name}</b>
                <small className="truncate">
                  {l.service} · {l.stage}
                </small>
              </div>
            </button>
            {threads.find((t) => t.lead.id === picked)?.unread && (
              <button
                className="icon"
                title="Mark read"
                aria-label="Mark read"
                onClick={() =>
                  save({ ...l, readAt: Date.now() }, "Marked read")
                }
              >
                <CheckCheck />
              </button>
            )}
            <button
              className="icon"
              title="Schedule follow-up"
              aria-label="Add task"
              onClick={() => open("task", null, { lead: l.id })}
            >
              <CalendarPlus />
            </button>
            <button
              className="icon"
              title="Call"
              aria-label="Call"
              onClick={() => open("call", null, { lead: l.id })}
            >
              <Phone />
            </button>
            <button
              className="icon"
              aria-label="Lead details"
              onClick={() => open("detail", l)}
            >
              <MoreHorizontal />
            </button>
          </div>
          <div ref={bottom} className="messages">
            {!items.length && (
              <Empty
                title="No synced messages"
                sub="Start with an approved WhatsApp template for an opted-in contact, or sync an existing thread."
              />
            )}
            {items
              .slice()
              .reverse()
              .map((m) => (
                <div key={m.id} className={"bubble " + m.dir}>
                  {m.comment && (
                    <small>Public {m.dir === "in" ? "comment" : "reply"}</small>
                  )}
                  <div>{m.body}</div>
                  <small>
                    {date(m.created)} · {time(m.created)}{" "}
                    {m.comment && m.dir === "in" && (
                      <button className="link" onClick={() => R(m.id)}>
                        Reply publicly
                      </button>
                    )}
                  </small>
                </div>
              ))}
          </div>
          <div className="composer">
            {locked ? (
              <p>Contact archived or opted out. Messaging is disabled.</p>
            ) : (
              <>
                {comment ? (
                  <div className="between">
                    <b>Public reply to “{byId[comment]?.body.slice(0, 36)}”</b>
                    <button className="link" onClick={() => R("")}>
                      Cancel
                    </button>
                  </div>
                ) : (
                  <div className="buttons">
                    <Select
                      label="Quick reply"
                      value=""
                      onChange={(v) => {
                        if (v !== "")
                          T(
                            snippets[+v].body
                              .replaceAll("{name}", l.name.split(" ")[0])
                              .replaceAll("{service}", l.service),
                          );
                      }}
                      options={[
                        { value: "", label: "Quick replies" },
                        ...snippets.map((s, i) => ({
                          value: i,
                          label: s.title,
                        })),
                      ]}
                    />
                    {wa && (
                      <button
                        className="link"
                        onClick={() => open("template", l)}
                      >
                        Approved template
                      </button>
                    )}
                    {linked && (
                      <button
                        className="icon"
                        title="Sync messages"
                        aria-label="Sync messages"
                        onClick={() =>
                          external({ op: "sync", channel: l.channel })
                        }
                      >
                        <RefreshCw />
                      </button>
                    )}
                  </div>
                )}
                {!linked ? (
                  <button className="link" onClick={() => go("Channels")}>
                    Connect {l.channel} to reply
                  </button>
                ) : !comment && !recent ? (
                  <small>
                    {wa
                      ? "Outside the service window. Use an approved template."
                      : "A recent inbound DM is required."}
                  </small>
                ) : null}
                <div className="reply">
                  <textarea
                    placeholder={
                      comment ? "Write a public reply…" : "Type a reply…"
                    }
                    maxLength={2000}
                    value={text}
                    onChange={(e) => T(e.target.value)}
                  />
                  <button
                    className="primary"
                    disabled={
                      !text.trim() ||
                      busy ||
                      (!linked || (!recent && !comment))
                    }
                    onClick={send}
                  >
                    <SendHorizontal />
                    {comment ? "Post reply" : "Send"}
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
