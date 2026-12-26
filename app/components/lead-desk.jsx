// The working day of the sales team: customers the AI handed over, where every lead stands, arrivals and results.
import { useMemo, useState } from "react";
import { Inbox, PhoneCall } from "lucide-react";
import { AI_GROUPS, AI_STATES, ENQUIRY_SOURCES, HANDOVER_REASONS, HANDOVER_STATUS } from "../lead-lifecycle.mjs";
import { startOfDay } from "../crm-utils.mjs";
import { Empty, Modal, Page, useCRM } from "./ui";
import { rate } from "./businesses";
import { Facts, Guard, Loaded, Pick, Pill, Table, Turns, Voice, length, plural, useDo, useLoad, when } from "./aivoice/kit";

const TONE = { unassigned: "bad", assigned: "warm", accepted: "warm", contacted: "good", closed: "off" };
const STATE_TONE = { qualified: "warm", handed_over: "good", human_review: "bad", callback: "warm", opted_out: "bad", invalid_number: "bad", not_interested: "off" };
const CALLS = { none: "Not called", queued: "Call waiting", active: "On the phone", ended: "Call ended" };
const JOBS = { record_event: "Rules and messages for a saved record", lead_arrived: "Work for a new enquiry", missed_call: "Missed call", meta_lead: "Fetch a Meta lead", stage_changed: "Work after a stage change" };
const state = (k) => <Pill tone={STATE_TONE[k] || ""}>{AI_STATES[k]?.label || k}</Pill>;
const origin = (a = {}) => [a.campaign || a.campaignId, a.ad || a.adId, a.form || a.formId].filter(Boolean).join(" · ");

export default function LeadDesk() {
  const { api, user, opts, setError } = useCRM(), wide = user.owner || user.access?.scope === "all";
  const [tab, setTab] = useState(opts.tab || "Handed over"), [open, setOpen] = useState(opts.handover || null);
  // Judging a fact belongs to AI Voice; everything else here is a lead action.
  const value = useMemo(() => ({ act: (action, x = {}) => api({ op: action === "fact_review" ? "aivoice" : "leads", action, ...x }) }), [api]);
  const tabs = [["Handed over", Handovers], ["All leads", Queue], ["Callbacks today", Today], ["Arrivals", wide && Arrivals], ["Results", wide && Results], ["Background work", user.admin && Jobs]].filter(([, v]) => v), View = (tabs.find(([n]) => n === tab) || tabs[0])[1];
  return (
    <Voice.Provider value={value}>
      <Page title="Lead desk" hint="Interested customers with their conversation, and where every lead stands." />
      <div className="aivoice stack">
        <div className="tabs" role="group" aria-label="Lead desk sections">{tabs.map(([n]) => <button key={n} className={n === tab ? "active" : ""} aria-pressed={n === tab} onClick={() => { setTab(n); setError(""); }}>{n}</button>)}</div>
        <Guard key={tab}><View show={setOpen} /></Guard>
      </div>
      {open && <Handover id={open} close={() => setOpen(null)} />}
    </Voice.Provider>
  );
}

function Handovers({ show }) {
  const [closed, setClosed] = useState(false), from = useLoad("handovers", { closed }, { every: 30000 }), { owners } = useCRM(), run = useDo();
  return (
    <>
      <div className="buttons"><button className="btn" aria-pressed={closed} onClick={() => setClosed(!closed)}>{closed ? "Show open customers" : "Show finished"}</button></div>
      <Loaded from={from}>{(d) => d.handovers.length ? (
        <div className="cards">
          {d.handovers.map((h) => (
            <section key={h.id} className="panel pad vcard" aria-label={h.leadName}>
              <div className="between"><b>{h.leadName}</b><Pill tone={TONE[h.status]}>{HANDOVER_STATUS[h.status]}</Pill></div>
              <small>{HANDOVER_REASONS[h.reason]} · {h.service} · {when(h.createdAt)}</small>
              {h.simulation && <Pill value="sim" tone="sim">Simulated conversation</Pill>}
              <small>{h.person ? "With " + (owners[h.person] || "a former colleague") + (h.why ? ". " + h.why : "") : "Nobody suitable was found. " + (h.why || "")}</small>
              <div className="buttons">
                <button className="btn" onClick={() => show(h.id)}>Open conversation</button>
                {h.status === "assigned" && <button className="primary" onClick={() => run("move", { id: h.id, rev: h.rev, to: "accepted" }, { say: "Accepted", then: from.reload })}>Accept</button>}
              </div>
              {d.mayAssign && h.status !== "closed" && <Pick name={h.person ? "Give to somebody else" : "Assign to"} value={h.person || ""} set={(person) => person && person !== h.person && run("assign", { id: h.id, rev: h.rev, person }, { sync: true, say: "Assigned to " + owners[person], then: from.reload })} options={[["", "Choose a person"], ...d.people.map((p) => [p.id, p.name + (p.available ? "" : " (away)")])]} />}
            </section>
          ))}
        </div>
      ) : <div className="panel"><Empty title={closed ? "Nothing finished yet" : "No customer is waiting"} sub={closed ? "" : "When the AI finds an interested customer, that person appears here with the conversation."} Icon={Inbox} /></div>}</Loaded>
    </>
  );
}
function Handover({ id, close }) {
  const from = useLoad("handover", { id }), run = useDo(), { byId, open: openForm, user } = useCRM();
  return (
    <Modal title="Customer from the AI" wide close={close}>
      <Loaded from={from}>{({ handover: h, lead, call, facts, summary, transcript }) => {
        const move = (to, say) => run("move", { id: h.id, rev: h.rev, to }, { say, then: from.reload });
        return (
          <div className="aivoice stack">
            <div className="between"><span><b>{lead.name}</b><small>{[lead.phone, lead.service, lead.city, lead.stage].filter(Boolean).join(" · ")}</small></span><Pill tone={TONE[h.status]}>{HANDOVER_STATUS[h.status]}</Pill></div>
            {h.simulation && <div className="notice">This came from a simulation. Nobody was really called.</div>}
            <Facts facts={facts} reload={from.reload} readOnly={!user.owner && !user.access?.voice?.view} />
            {summary && <section className="vbox"><h4>AI summary</h4><p className="muted">Written by the AI. Check it against the conversation.</p>{typeof summary === "string" ? <p>{summary}</p> : <Summary s={summary} />}</section>}
            <section className="vbox"><h4>Conversation{call ? " · " + length(call.seconds) + (call.language ? " · " + call.language : "") : ""}</h4>{transcript ? <Turns turns={transcript} /> : <p className="muted">Your access does not include the conversation.</p>}</section>
            <div className="footer">
              {byId[lead.id] && <button className="btn" onClick={() => { close(); openForm("detail", byId[lead.id]); }}>Open lead</button>}
              {byId[lead.id] && ["accepted", "assigned"].includes(h.status) && <button className="btn" onClick={() => { close(); openForm("call", null, { lead: lead.id }); }}><PhoneCall size={15} />Log a call</button>}
              {h.status === "assigned" && <button className="primary" onClick={() => move("accepted", "Accepted")}>Accept</button>}
              {["assigned", "accepted"].includes(h.status) && <button className="btn" onClick={() => move("contacted", "Marked as contacted")}>I contacted this customer</button>}
              {h.status === "contacted" && <button className="primary" onClick={() => move("closed", "Finished")}>Finish</button>}
            </div>
          </div>
        );
      }}</Loaded>
    </Modal>
  );
}
/** What the AI wrote down after the call, in the order a salesperson reads it. */
function Summary({ s }) {
  const answers = (Array.isArray(s.answers) ? s.answers : []).filter((a) => a?.answer || a?.text);
  const rows = [["Wants", s.requirement], ["Time asked for, in the customer’s words", s.requested], ["Questions to answer", Array.isArray(s.unanswered) ? s.unanswered.join("; ") : ""], ["Check", Array.isArray(s.review) ? s.review.join("; ") : ""], ["Objections", Array.isArray(s.objections) ? s.objections.filter((v) => typeof v === "string").join("; ") : s.objections]].filter(([, v]) => typeof v === "string" && v);
  return <>{rows.map(([k, v]) => <p key={k}><small className="muted">{k}</small><br />{v}</p>)}{answers.map((a, i) => <p key={"a" + i}><small className="muted">{a.question || a.label || a.key || "Answer"}</small><br />{a.answer || a.text}</p>)}{!rows.length && !answers.length && <p className="muted">Nothing was noted.</p>}</>;
}

function Queue({ show }) {
  const [group, setGroup] = useState(""), [state_, setState] = useState(""), [at, setAt] = useState(0), from = useLoad("queue", { ...(group ? { group } : {}), ...(state_ ? { state: state_ } : {}), from: at }, { every: 30000 }), { owners, byId, open } = useCRM();
  const choose = (g, s) => { setGroup(g); setState(s); setAt(0); };
  return (
    <Loaded from={from}>{(d) => {
      const sum = (g) => Object.entries(AI_STATES).filter(([, v]) => v.group === g).reduce((n, [k]) => n + d.counts[k], 0), all = Object.values(d.counts).reduce((a, b) => a + b, 0);
      return (
        <>
          <div className="tabs" role="group" aria-label="Lead states"><button className={!group ? "active" : ""} aria-pressed={!group} onClick={() => choose("", "")}>All {all}</button>{AI_GROUPS.map(([k, label]) => <button key={k} className={group === k ? "active" : ""} aria-pressed={group === k} onClick={() => choose(k, "")}>{label} {sum(k)}</button>)}</div>
          {group && <div className="buttons">{Object.entries(AI_STATES).filter(([, v]) => v.group === group).map(([k, v]) => <button key={k} className="btn" aria-pressed={state_ === k} onClick={() => choose(group, state_ === k ? "" : k)}>{v.label} {d.counts[k]}</button>)}</div>}
          {d.leads.length ? <Table head={["Lead", "AI status", "Telephone", "With", "Sales stage", "Source"]}>
            {d.leads.map((l) => (
              <tr key={l.id}>
                <td><button className="link" disabled={!byId[l.id]} onClick={() => open("detail", byId[l.id])}><b>{l.name}</b></button><small>{l.service}{l.demo ? " · demo" : ""}</small></td>
                <td>{state(l.state)}<small>{l.reason}{l.nextAt ? " " + when(l.nextAt) : ""}</small></td>
                <td>{CALLS[l.call] || l.call}<small>{l.attempts ? plural(l.attempts, "attempt") : ""}</small></td>
                <td>{owners[l.owner] || "—"}<small>{["qualified", "handed_over"].includes(l.state) ? HANDOVER_STATUS[l.assignment] : ""}</small></td>
                <td>{l.stage}</td>
                <td>{ENQUIRY_SOURCES[l.source] || "—"}<small>{l.enquiries > 1 ? plural(l.enquiries, "enquiry", "enquiries") : ""}</small></td>
              </tr>
            ))}
          </Table> : <div className="panel"><Empty title="No leads here" Icon={Inbox} /></div>}
          {d.total > 100 && <div className="buttons"><button className="btn" disabled={!at} onClick={() => setAt(at - 100)}>Previous</button><span className="muted">{at + 1} to {Math.min(at + 100, d.total)} of {d.total}</span><button className="btn" disabled={at + 100 >= d.total} onClick={() => setAt(at + 100)}>Next</button></div>}
        </>
      );
    }}</Loaded>
  );
}
function Today() {
  const { tasks, owners, byId, open, save, user, now, can } = useCRM(), [mine, setMine] = useState(true), me = user.memberId || "me", end = startOfDay(now) + 86400000;
  const list = tasks.filter((t) => !t.done && t.due < end && (!mine || t.owner === me)).sort((a, b) => a.due - b.due);
  return (
    <>
      <div className="buttons"><button className="btn" aria-pressed={!mine} onClick={() => setMine(!mine)}>{mine ? "Show everybody I may see" : "Show only mine"}</button></div>
      {list.length ? <Table head={["Follow-up", "Customer", "Due", "With", ""]}>{list.map((t) => <tr key={t.id}><td><b>{t.title}</b></td><td>{byId[t.lead] ? <button className="link" onClick={() => open("detail", byId[t.lead])}>{byId[t.lead].name}</button> : "—"}</td><td>{when(t.due)}{t.due < now && <Pill tone="bad">Late</Pill>}</td><td>{owners[t.owner]}</td><td>{can("tasks", "edit") && <button className="btn" onClick={() => save({ ...t, done: true }, "Follow-up done")}>Done</button>}</td></tr>)}</Table> : <div className="panel"><Empty title="Nothing is due today" Icon={Inbox} /></div>}
    </>
  );
}
function Arrivals() {
  const from = useLoad("intake"), { byId, open } = useCRM(), STATUS = { created: ["good", "New lead"], repeat: ["warm", "Known customer"], duplicate: ["off", "Sent twice"], failed: ["bad", "Failed"] };
  return <Loaded from={from}>{(d) => d.enquiries.length ? <Table head={["Received", "Customer", "Source", "Advertising", "Result"]}>{d.enquiries.map((e) => <tr key={e.id}><td>{when(e.at)}</td><td>{byId[e.lead] ? <button className="link" onClick={() => open("detail", byId[e.lead])}>{e.leadName}</button> : e.leadName || "—"}<small>{e.service}</small></td><td>{ENQUIRY_SOURCES[e.source] || e.source}</td><td className="vnote">{origin(e.attribution) || "—"}</td><td><Pill tone={STATUS[e.status]?.[0]}>{STATUS[e.status]?.[1] || e.status}</Pill><small>{e.detail}</small></td></tr>)}</Table> : <div className="panel"><Empty title="No enquiry has arrived yet" sub="Leads from Meta, WhatsApp, your website, imports and by hand are listed here." Icon={Inbox} /></div>}</Loaded>;
}
function Results() {
  const [days, setDays] = useState("30"), start = useMemo(() => Date.now() - Number(days) * 86400000, [days]), from = useLoad("report", { from: start });
  const Tile = ({ name, value, note }) => <section className="panel pad vcard"><small>{name}</small><b className="vbig">{value}</b><small className="muted">{note}</small></section>;
  return (
    <>
      <Pick name="Period" value={days} set={setDays} options={[["7", "7 days"], ["30", "30 days"], ["90", "90 days"], ["365", "One year"]]} />
      <Loaded from={from}>{({ business: b }) => (
        <>
          <div className="cards">
            <Tile name="New leads" value={b.leads} note={b.converted + " won, " + rate(b.conversionRate)} />
            <Tile name="Real AI calls" value={b.ai.calls} note={b.ai.talked + " conversations with " + plural(b.ai.leads, "lead")} />
            <Tile name="Qualified by the AI" value={b.ai.qualified} note={rate(b.ai.qualificationRate) + " of conversations"} />
            <Tile name="Handed over" value={b.handovers.all} note={b.handovers.unassigned + " waiting, " + b.handovers.contacted + " contacted"} />
            <Tile name="Time until a person called" value={b.handovers.responseMinutes === null ? "—" : b.handovers.responseMinutes + " min"} note="Middle value after assignment" />
            <Tile name="Qualified customers won" value={b.handovers.won} note={rate(b.handovers.wonRate) + " of handed over"} />
            <Tile name="Follow-ups done" value={b.tasks.done + " of " + b.tasks.all} note={b.tasks.late + " late"} />
            <Tile name="Simulated calls" value={b.simulation.calls} note="Practice, in no other figure" />
          </div>
          <Table head={["Source", "Enquiries", "New leads", "Known customers", "Failed"]}>{b.sources.map((s) => <tr key={s.source}><td><b>{ENQUIRY_SOURCES[s.source] || s.source}</b></td><td>{s.enquiries}</td><td>{s.created}</td><td>{s.repeat}</td><td>{s.failed}</td></tr>)}</Table>
          {b.campaigns.length > 0 && <Table head={["Campaign", "Leads", "Calls", "Qualified"]}>{b.campaigns.map((c) => <tr key={c.id}><td><b>{c.name}</b><small>{c.mode === "live" ? "Real calls" : "Simulation"} · {c.status}</small></td><td>{c.leads}</td><td>{c.calls}</td><td>{c.qualified}</td></tr>)}</Table>}
          <small className="muted">Counted from saved records of this business.</small>
        </>
      )}</Loaded>
    </>
  );
}
function Jobs() {
  const from = useLoad("jobs", {}, { every: 15000 }), run = useDo();
  return <Loaded from={from}>{(d) => <><p className="muted">Work that follows a change is written down first and repeated until it succeeds. {d.counts.done || 0} finished recently.</p>{d.jobs.length ? <Table head={["Work", "State", "Attempts", "Next try", ""]}>{d.jobs.map((j) => <tr key={j.id}><td><b>{JOBS[j.kind] || j.kind}</b><small>{j.error}</small></td><td><Pill tone={j.state === "failed" ? "bad" : j.state === "cancelled" ? "off" : "warm"}>{{ queued: "Waiting", running: "Running", failed: "Failed", cancelled: "Cancelled" }[j.state]}</Pill></td><td>{j.attempts} of {j.max}</td><td>{j.state === "queued" ? when(j.runAt) : "—"}</td><td className="buttons">{j.state === "failed" && <button className="btn" onClick={() => run("job_retry", { id: j.id }, { say: (r) => (r.ok ? "Done" : "It failed again"), then: from.reload })}>Try again</button>}{["failed", "queued"].includes(j.state) && <button className="btn" onClick={() => run("job_cancel", { id: j.id }, { say: "Cancelled", then: from.reload })}>Cancel</button>}</td></tr>)}</Table> : <div className="panel"><Empty title="Nothing is waiting" Icon={Inbox} /></div>}</>}</Loaded>;
}

/** On a lead: the AI status with its history, apart from the sales stage. */
export function LeadStatus({ lead }) {
  const { api } = useCRM(), value = useMemo(() => ({ act: (action, x = {}) => api({ op: "leads", action, ...x }) }), [api]);
  return <Voice.Provider value={value}><Guard><Status id={lead.id} rev={lead.rev} /></Guard></Voice.Provider>;
}
function Status({ id, rev }) {
  const from = useLoad("lead", { id, seen: rev });
  if (!from.data) return null;
  const { status: s, history, enquiries, handovers } = from.data;
  return (
    <div className="panel pad stack aivoice">
      <div className="between"><b>AI status</b>{state(s.ai)}</div>
      {s.reason && <small>{s.reason}{s.nextAt ? " " + when(s.nextAt) : ""}</small>}
      <small className="muted">{CALLS[s.call] || s.call} · {plural(s.attempts, "AI attempt")} · {plural(enquiries.length, "enquiry", "enquiries")}{handovers.length ? " · " + HANDOVER_STATUS[handovers[0].status] : ""}</small>
      <details><summary>History</summary><div className="vlist">{[...history.map((h) => ({ at: h.at, text: AI_STATES[h.to]?.label, note: h.reason })), ...enquiries.map((e) => ({ at: e.at, text: "Enquiry: " + (ENQUIRY_SOURCES[e.source] || e.source), note: origin(e.attribution) }))].sort((a, b) => b.at - a.at).map((h, i) => <div key={i} className="vrow"><span className="grow">{h.text}<small>{h.note}</small></span><small>{when(h.at)}</small></div>)}</div></details>
    </div>
  );
}
