import { useEffect, useState } from "react";
import { AlertTriangle, CalendarCheck2, Download, FileAudio, FileText, History, PhoneCall, PhoneOff, Radio, Trash2, UserRoundCheck, UsersRound } from "lucide-react";
import { useCRM, Empty, Modal, Select } from "../ui";
import { OUTCOMES } from "../../voice-config.mjs";
import { ACTIONS } from "./playground";
import { Area, Facts, Loaded, Mode, Pick, Pill, Save, Table, Text, Tick, Turns, date, fromLocal, length, money, plural, saveCsv, submit, toLocal, useDo, useLoad, useVoice, when } from "./kit";

const AI_KIND = { telephony: "Calling", stt: "Speech recognition", llm: "Language model", tts: "Speech output", embedding: "Knowledge search" };
/** One operational switch. Switching off asks first when it ends something. */
function Switch({ name, note, on, off, turn, disabled, warn }) {
  const [ask, setAsk] = useState(false);
  return <div className="vswitch"><span className="grow"><b>{name}</b><small>{on ? note : off || note}</small></span><Pill tone={on ? "good" : "off"}>{on ? "On" : "Off"}</Pill><button className="btn" disabled={disabled} aria-label={(on ? "Switch off " : "Switch on ") + name} onClick={() => (on && warn ? setAsk(true) : turn(!on))}>{on ? "Switch off" : "Switch on"}</button>{ask && <Modal title={"Switch off " + name + "?"} close={() => setAsk(false)}><p>{warn}</p><div className="footer"><button className="btn" onClick={() => setAsk(false)}>Cancel</button><button className="btn danger" onClick={() => { setAsk(false); turn(false); }}>Switch off</button></div></Modal>}</div>;
}
function Controls({ v, agents, reload }) {
  const { allowed, options, go, refresh } = useVoice(), run = useDo(), [stopping, setStopping] = useState(false), done = () => { reload(); refresh(); };
  const flip = (what, name) => (on) => run("ai_switch", { data: { what, on } }, { say: (r) => name + (on ? " is on" : " is off") + (r.ended ? ". " + plural(r.ended, "conversation") + " ended" : ""), then: done });
  const exotel = v.providers.find((p) => p.type === "exotel");
  if (!allowed("settings") && !allowed("campaigns") && !allowed("agentsPublish")) return null;
  return <section className="panel pad"><h2>Controls</h2>
    {allowed("settings") && <>
      <Switch name="AI Voice" on={v.enabled} note="Conversations and simulations can run." off="Nothing starts in this workspace." warn="Every conversation in progress ends now and nothing new starts. Records stay." turn={flip("all", "AI Voice")} />
      <Switch name="Automatic calling" on={v.automatic} note="Events you chose put calls in the queue." off="No event starts a call." warn="Waiting automatic calls go on hold. Calls in progress continue." turn={(on) => (on ? go("Automatic Calling") : flip("auto", "Automatic calling")(false))} />
      <Switch name="Outside AI services" on={v.outsideAi} disabled={!options.external} note="Approved speech and language services may be used." off={options.external ? "Only your own servers are used." : "Switched off for this installation by its administrator."} warn="Conversations that use an outside service end now. Your own voice engine keeps working." turn={flip("external", "Outside AI")} />
      <Switch name="Playground" on={v.playground} note="Permitted staff can talk to agents by microphone." warn="Test conversations in progress end now." turn={flip("playground", "Playground")} />
      <Switch name="Real calls" on={v.realCalls} note="Approved. Limits and consent still apply." off="Off. Approval is under Settings." warn="No new real call is placed. Automatic calling goes off too. Waiting calls go on hold and calls in progress end now." turn={(on) => (on ? go("Settings") : run("live_stop", { endActive: true }, { say: "Real calls are off", then: done }))} />
      <Switch name="Exotel" on={!!exotel?.enabled} note="This calling connection may be used." off={exotel ? "The connection is off. Its settings are kept." : "Not set up. Optional."} warn="New calls through Exotel stop now. Other providers are not affected." turn={(on) => (exotel ? run(on ? "provider_enable" : "provider_disable", { id: exotel.id }, { say: "Exotel is " + (on ? "on" : "off"), then: done }) : go("Provider Management"))} />
    </>}
    {allowed("agentsPublish") && agents.filter((a) => a.status === "published").map((a) => <Switch key={a.id} name={a.name} on={a.active} note={plural(a.calls, "call") + " in 30 days"} off="This agent does not start or answer calls." turn={(active) => run("agent_active", { id: a.id, active, rev: a.rev }, { say: a.name + " is " + (active ? "on" : "off"), then: done })} />)}
    {allowed("campaigns") && <div className="buttons"><button className="btn danger" onClick={() => setStopping(true)}>Stop all campaigns</button></div>}
    {stopping && <Modal title="Stop all campaigns?" close={() => setStopping(false)}><p>Every running campaign is paused now. Calls already connected continue. Each campaign has to be resumed by a person.</p><div className="footer"><button className="btn" onClick={() => setStopping(false)}>Cancel</button><button className="btn danger" onClick={() => { setStopping(false); run("campaigns_stop", {}, { say: (r) => (r.stopped ? plural(r.stopped, "campaign") + " paused" : "No campaign was running"), then: done }); }}>Stop all</button></div></Modal>}
  </section>;
}
const Figures = ({ title, mode, data }) => (
  <section className="panel pad">
    <div className="between"><h2>{title}</h2><Mode mode={mode} /></div>
    <dl className="vfigures">
      {[["Calls", data.month.calls], ["Answered", data.month.connected], ["Qualified", data.month.qualified], ["Appointments", data.month.appointments], ["Failed", data.month.failed]].map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}
    </dl>
    <small className="muted">Last 30 days. Today: {plural(data.today.calls, "call")}, {data.today.completed} completed.</small>
  </section>
);
export function Overview() {
  const { go, allowed, options } = useVoice(), from = useLoad("overview", {}, { every: 30000 });
  return (
    <Loaded from={from}>
      {(d) => {
        const todo = [[d.attention.check, "call needs checking with the provider", "calls need checking with the provider", "Live Calls"], [d.attention.handoffs, "customer is waiting for a person", "customers are waiting for a person", "Live Calls"], [d.attention.appointments, "appointment to confirm", "appointments to confirm", "Appointments"], [d.attention.suspended, "call is on hold", "calls are on hold", "Live Calls"]].filter(([n]) => n > 0);
        return (
          <div className="stack">
            {todo.length > 0 && <section className="panel pad"><h2>Needs attention</h2><div className="vlist">{todo.map(([n, one, many, to]) => <button key={one} className="vrow" onClick={() => go(to)}><AlertTriangle size={17} /><span className="grow">{n} {n === 1 ? one : many}</span><span className="link">Open</span></button>)}</div></section>}
            <dl className="vfigures panel pad">{[["Conversations now", d.voice.talking + d.voice.activeCalls], ["Real calls now", d.voice.activeCalls], ["Open follow-ups", d.followUps], ["Median reply, 7 days", d.voice.medianReplyMs ? (d.voice.medianReplyMs / 1000).toFixed(1) + " s" : "Not measured"], ...(d.spent ? [["AI services this month", money(d.spent.ai.month) + (d.spent.limits.monthly ? " of " + money(d.spent.limits.monthly) : "")], ["Calling this month", money(d.spent.calls.month) + (d.spent.limits.calls ? " of " + money(d.spent.limits.calls) : "")]] : [])].map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
            <div className="vtwo">
              <Controls v={d.voice} agents={d.agents} reload={from.reload} />
              <section className="panel pad"><h2>Service health</h2><div className="vlist"><div className="vrow"><span className="grow">Voice engine{d.voice.engine.message && <small>{d.voice.engine.message}</small>}</span><Pill tone={{ ready: "good", off: "off" }[d.voice.engine.state] || "bad"}>{{ ready: "Ready", off: "Not set up" }[d.voice.engine.state] || "Not answering"}</Pill></div>{d.voice.providers.map((p) => <div key={p.id} className="vrow"><span className="grow">{p.name}<small>{AI_KIND[p.kind]}</small></span><Pill value={p.enabled ? p.health : "off"}>{!p.enabled ? "Off" : { ok: "Test passed", failing: "Not working", untested: "Not tested" }[p.health]}</Pill></div>)}</div>{!d.voice.providers.length && <p className="muted">No connections yet. Simulation works without any.</p>}</section>
            </div>
            <div className="vtwo"><Figures title="Simulated calls" mode="simulation" data={d.simulation} /><Figures title="Real calls" mode="live" data={d.live} /></div>
            <div className="vtwo">
              <section className="panel pad">
                <div className="between"><h2>Recent calls</h2><button className="link" onClick={() => go("Call History")}>All calls</button></div>
                {d.recent.length ? <div className="vlist">{d.recent.map((c) => <button key={c.id} className="vrow" onClick={() => go("Call History", { id: c.id })}><span className="grow"><b>{c.leadName}</b><small>{c.agentName} · {when(c.startedAt)}</small></span><Mode mode={c.mode} /><Pill value={c.outcome || c.status} /></button>)}</div> : <Empty Icon={PhoneCall} title="No calls yet" sub={options.agents.length ? !allowed("campaigns") ? "Calls to your customers appear here." : "Try a simulated campaign with fictional leads." : "Create an agent, then try a simulated campaign."} action={options.agents.length ? allowed("campaigns") && <button className="primary" onClick={() => go("Campaigns")}>Open campaigns</button> : allowed("agentsEdit") && <button className="primary" onClick={() => go("Agent Builder")}>Create an agent</button>} />}
              </section>
              <section className="panel pad">
                <h2>{d.blocks.length && !d.campaigns.length ? "Before real calls" : "Active campaigns"}</h2>
                {d.campaigns.map((c) => <button key={c.id} className="vrow" onClick={() => go("Campaigns", { id: c.id })}><span className="grow"><b>{c.name}</b><small>{c.finished} of {c.leads} leads finished</small></span><Mode mode={c.mode} /><Pill value={c.status} /></button>)}
                {d.blocks.length > 0 ? <><p className="muted">Real calling is off until these are done:</p><ul className="vchecks">{d.blocks.map((b) => <li key={b}>{b}</li>)}</ul><button className="btn" onClick={() => go("Settings")}>Open settings</button></> : !d.campaigns.length && <p className="muted">No campaign is running.</p>}
              </section>
            </div>
          </div>
        );
      }}
    </Loaded>
  );
}

export function LiveCalls() {
  const { allowed, go } = useVoice(), run = useDo(), from = useLoad("live", {}, { every: 5000 }), [resolve, setResolve] = useState(null), { can } = useCRM();
  const done = { then: from.reload };
  return (
    <Loaded from={from}>
      {(d) => (
        <div className="stack">
          <section className="panel pad">
            <h2>In progress</h2>
            {d.calls.length ? <div className="vlist">{d.calls.map((c) => <div key={c.id} className="vrow"><span className="grow"><b>{c.leadName}</b><small>{c.agentName} · {c.provider} · started {when(c.startedAt)}</small></span><Mode mode={c.mode} /><Pill value={c.status} />{allowed("callsPlace") && c.mode === "live" && c.status !== "unknown" && <button className="btn danger" onClick={() => run("call_hangup", { id: c.id }, { say: "Ending the call", ...done })}><PhoneOff size={15} />End call</button>}</div>)}</div> : <Empty Icon={Radio} title="No active calls" sub="Real calls appear here while they are in progress. Simulations finish immediately." />}
          </section>
          <section className="panel pad">
            <h2>Customers asking for a person</h2>
            {d.handoffs.length ? <div className="vlist">{d.handoffs.map((c) => <div key={c.id} className="vrow"><button className="grow vplain" onClick={() => go("Call History", { id: c.id })}><b>{c.leadName}</b><small>{when(c.startedAt)} · {c.agentName}</small></button><Mode mode={c.mode} />{can("leads", "edit") && (c.handoff === "requested" ? <button className="btn" onClick={() => run("handoff", { id: c.id, status: "accepted" }, { say: "Assigned to you", ...done })}><UserRoundCheck size={15} />Take over</button> : <button className="btn" onClick={() => run("handoff", { id: c.id, status: "closed" }, { say: "Closed", ...done })}>Mark done</button>)}</div>)}</div> : <p className="muted">Nobody is waiting.</p>}
          </section>
          <section className="panel pad">
            <div className="between"><h2>Queue</h2>{allowed("campaigns") && d.queue.some((q) => q.state === "suspended") && <button className="btn" onClick={() => run("queue_resume", {}, { say: (r) => plural(r.resumed, "call") + " put back in the queue", ...done })}>Resume calls on hold</button>}</div>
            {d.queue.length ? <div className="vlist">{d.queue.map((q) => <div key={q.id} className="vrow"><span className="grow"><b>{q.leadName}</b><small>{q.campaignName}{q.reason ? " · " + q.reason : " · due " + when(q.runAt)}</small></span><Mode mode={q.mode} /><Pill value={q.state}>{{ queued: "Waiting", leased: "Starting", suspended: "On hold", check: "Check" }[q.state]}</Pill>{q.state === "check" ? allowed("campaigns") && <button className="btn" onClick={() => setResolve(q)}>Resolve</button> : allowed("callsPlace") && <button className="btn" onClick={() => run("queue_cancel", { id: q.id }, { say: "Call cancelled", ...done })}>Cancel</button>}</div>)}</div> : <p className="muted">No calls are waiting.</p>}
          </section>
          {resolve && <Modal title={"What happened to this call?"} close={() => setResolve(null)}><p>The provider did not confirm the call to {resolve.leadName}. Look it up in the provider’s call log, then choose the result. The CRM will not call again by itself.</p><div className="stack"><Text name="If it was answered: length in minutes" type="number" min="0.1" max="120" step="0.1" value={resolve.minutes || ""} set={(minutes) => setResolve({ ...resolve, minutes })} />{[["not_placed", "It was never placed"], ["no_answer", "It rang, no answer"], ["completed", "It was answered"]].map(([k, l]) => <button key={k} className="btn" disabled={k === "completed" && !(+resolve.minutes >= 0.1)} onClick={() => run("queue_resolve", { id: resolve.id, result: k, ...(k === "completed" ? { minutes: +resolve.minutes } : {}) }, { say: "Result saved", then: () => { setResolve(null); from.reload(); } })}>{l}</button>)}</div></Modal>}
        </div>
      )}
    </Loaded>
  );
}

export function CallHistory() {
  const { options, focus, allowed } = useVoice(), [filter, setFilter] = useState({ mode: "", outcome: "", agent: "", direction: "", ...(focus?.lead ? { lead: focus.lead } : {}) }), [open, setOpen] = useState(focus?.id || null), [more, setMore] = useState([]), [placing, setPlacing] = useState(!!focus?.place), { act } = useVoice(), { run, byId } = useCRM();
  const from = useLoad("calls", { filter });
  useEffect(() => setMore([]), [from.data]);
  const last = more.at(-1) || from.data;
  const set = (k) => (v) => setFilter({ ...filter, [k]: v });
  return (
    <div className="stack">
      <div className="filters">
        <Select label="Call type" value={filter.mode} onChange={set("mode")} options={[{ value: "", label: "Real and simulated" }, { value: "live", label: "Real calls" }, { value: "simulation", label: "Simulations" }]} />
        <Select label="Direction" value={filter.direction} onChange={set("direction")} options={[{ value: "", label: "Any direction" }, { value: "outbound", label: "Outgoing" }, { value: "inbound", label: "Incoming" }]} />
        <Select label="Outcome" value={filter.outcome} onChange={set("outcome")} options={[{ value: "", label: "Any outcome" }, ...Object.entries(OUTCOMES).filter(([k]) => k !== "skipped").map(([value, label]) => ({ value, label }))]} />
        <Select label="Agent" value={filter.agent} onChange={set("agent")} options={[{ value: "", label: "Any agent" }, ...options.agents.map((a) => ({ value: a.id, label: a.name }))]} />
        {allowed("callsPlace") && <button className="primary" onClick={() => setPlacing(true)}><PhoneCall size={16} />New call</button>}
        {filter.lead && <button className="btn" onClick={() => setFilter({ ...filter, lead: "" })}>Only {byId[filter.lead]?.name || "this customer"} · show everyone</button>}
      </div>
      <Loaded from={from} empty={{ when: (d) => !d.calls.length, title: "No calls here", sub: "Change the filters, or start a simulated call.", Icon: History }}>
        {(d) => <><Table head={["Customer", "Agent", "When", "Type", "Outcome", "Length", ...(allowed("billing") ? ["Cost"] : [])]}>{[...d.calls, ...more.flatMap((m) => m.calls)].map((c) => <tr key={c.id} className="click" onClick={() => setOpen(c.id)}><td><button className="vplain"><b>{c.leadName}</b><small>{c.phone}</small></button></td><td>{c.agentName}{c.campaignName && <small>{c.campaignName}</small>}</td><td>{when(c.startedAt)}</td><td><Mode mode={c.mode} /></td><td><Pill value={c.outcome || c.status} /></td><td>{length(c.seconds)}</td>{allowed("billing") && <td>{c.mode === "live" ? money(c.costMinor) : "—"}</td>}</tr>)}</Table>
          {last?.next && <button className="btn" onClick={() => run(async () => setMore([...more, await act("calls", { filter: { ...filter, before: last.next } })]))}>Show older calls</button>}</>}
      </Loaded>
      {open && <CallDetail id={open} close={() => { setOpen(null); from.reload(); }} />}
      {placing && <PlaceCall lead={filter.lead} close={() => setPlacing(false)} done={(id) => { setPlacing(false); from.reload(); if (id) setOpen(id); }} />}
    </div>
  );
}
export function PlaceCall({ close, done, lead }) {
  const { leads } = useCRM(), { options, allowed } = useVoice(), run = useDo(), agents = options.agents.filter((a) => a.status === "published");
  const [f, set] = useState({ lead: lead || "", agent: agents[0]?.id || "", mode: "simulation" }), [sure, setSure] = useState(false), [nonce] = useState(() => crypto.randomUUID()), [consenting, setConsenting] = useState(false);
  const info = useLoad("consents", { lead: f.lead }, { skip: !f.lead || !allowed("consent") });
  const chosen = leads.find((l) => l.id === f.lead);
  if (!agents.length) return <Modal title="New call" close={close}><p>Publish an agent first.</p></Modal>;
  return (
    <Modal title="New call" close={close}>
      <form className="formgrid" onSubmit={submit(() => run("call_place", { data: { ...f, nonce, ...(f.mode === "live" ? { confirm: "PLACE REAL CALL" } : {}) } }, { sync: true, say: f.mode === "live" ? "Call queued" : "Simulation finished", then: (r) => done(r.call) }))}>
        <Pick name="Customer" full value={f.lead} set={(v) => set({ ...f, lead: v })} required options={[["", "Choose a customer"], ...leads.filter((l) => l.permission !== "Opted out").map((l) => [l.id, l.name + (l.phone ? " · " + l.phone : "")])]} />
        <Pick name="Agent" value={f.agent} set={(v) => set({ ...f, agent: v })} options={agents.map((a) => [a.id, a.name])} />
        <Pick name="Call type" value={f.mode} set={(v) => set({ ...f, mode: v })} options={[["simulation", "Simulation, nothing is dialled"], ...(options.live ? [["live", "Real call"]] : [])]} />
        {info.data && chosen && !info.data.call && <div className="notice span"><span>{info.data.suppressed ? "This number is on the do-not-call list." : "There is no recorded consent to call this customer."}</span>{!info.data.suppressed && <button type="button" className="btn" onClick={() => setConsenting(true)}>Record consent</button>}</div>}
        {f.mode === "simulation" ? <small className="span muted">A fictional conversation is generated. {chosen?.demo ? "This is a fictional customer, so the record is updated as after a real call." : "The customer’s record is not changed; you will see what the agent would have done."}</small> : <Tick checked={sure} set={setSure}>I understand this calls {chosen?.name || "the customer"} on their real phone and may cost money.</Tick>}
        <Save label={f.mode === "live" ? "Place real call" : "Run simulation"} close={close} disabled={!f.lead || (f.mode === "live" && !sure) || (info.data && !info.data.call)} />
      </form>
      {consenting && <ConsentForm lead={chosen} close={() => { setConsenting(false); info.reload(); }} />}
    </Modal>
  );
}
export function ConsentForm({ lead, close }) {
  const run = useDo(), [f, set] = useState({ source: "Website form", evidence: "", until: "", call: true, recording: false });
  return (
    <Modal title={"Record consent: " + lead.name} close={close}>
      <form className="formgrid" onSubmit={submit(() => run("consent_grant", { lead: lead.id, data: { kinds: ["call", "recording"].filter((k) => f[k]), source: f.source, evidence: f.evidence, expiresAt: f.until ? fromLocal(f.until + "T23:59") : null } }, { say: "Consent recorded", then: close }))}>
        <Tick checked={f.call} set={(v) => set({ ...f, call: v })}>Agreed to receive AI calls</Tick>
        <Tick checked={f.recording} set={(v) => set({ ...f, recording: v })}>Agreed to calls being recorded</Tick>
        <Pick name="Where they agreed" full value={f.source} set={(v) => set({ ...f, source: v })} options={["Website form", "WhatsApp message", "Signed form", "Phone conversation", "In person", "Other"]} />
        <Area name="Evidence" value={f.evidence} set={(v) => set({ ...f, evidence: v })} max={500} hint="What they agreed to, when, and where the proof is kept. Permission to send messages is not permission to call." />
        <Text name="Valid until (optional)" full type="date" value={f.until} set={(v) => set({ ...f, until: v })} hint="After an enquiry without wider consent, contact may be allowed for only a few days. Check the current rule." />
        <Save label="Record consent" close={close} disabled={(!f.call && !f.recording) || f.evidence.trim().length < 5} />
      </form>
    </Modal>
  );
}
const FIELDS = { stage: "Stage", owner: "Assigned to", permission: "Contact permission", service: "Service", company: "Company", city: "City", email: "Email" };
function CallDetail({ id, close }) {
  const { allowed, options } = useVoice(), { byId, owners, open: openForm } = useCRM(), run = useDo(), from = useLoad("call_get", { id }), [edit, setEdit] = useState(null), [upload, setUpload] = useState(false);
  return (
    <Modal title="Call details" wide close={close}>
      <Loaded from={from}>
        {(d) => {
          const c = d.call, s = d.summary;
          return (
            <div className="stack">
              <div className="between vwrap"><div><h3>{c.leadName}</h3><small className="muted">{c.direction === "inbound" ? "Incoming" : "Outgoing"} · {c.agentName} (version {c.version}) · {c.language} · {when(c.startedAt)} · {length(c.seconds)}</small></div><div className="inline"><Mode mode={c.mode} /><Pill value={c.outcome || c.status} /></div></div>
              {c.mode === "simulation" && <div className="notice">Simulated conversation with a fictional customer voice{c.simulatedAt ? ". In a real campaign this call would have been due " + when(c.simulatedAt) : ""}.</div>}
              {c.error && <div className="warning">{c.error}</div>}
              {s ? <section className="vbox"><div className="between"><h4>Summary</h4>{s.reviewedAt ? <Pill tone="good">Reviewed by {s.reviewedBy}</Pill> : <Pill tone="warm">AI-generated, not reviewed</Pill>}</div>
                {edit === null ? <p>{s.requirement || "No requirement was stated."}</p> : <Area name="Requirement" value={edit} set={setEdit} max={500} />}
                {d.nextStep && <p><b>Suggested next step:</b> {d.nextStep}</p>}
                {s.answers?.length > 0 && <dl className="vfacts">{s.answers.map((a) => <div key={a.question}><dt>{a.question}</dt><dd>{a.answer}</dd></div>)}</dl>}
                {s.review?.map((r) => <p key={r} className="warning">{r}</p>)}
                {s.objections?.length > 0 && <p><b>Objections:</b> {s.objections.join("; ")}</p>}
                {s.unanswered?.length > 0 && <p><b>Questions to answer:</b> {s.unanswered.join("; ")}</p>}
                {allowed("transcripts") && <div className="buttons">{edit === null ? <><button className="btn" onClick={() => setEdit(s.requirement || "")}>Correct</button>{!s.reviewedAt && <button className="btn" onClick={() => run("summary_review", { id }, { say: "Marked as reviewed", then: from.reload })}>Mark as reviewed</button>}</> : <><button className="btn" onClick={() => setEdit(null)}>Cancel</button><button className="primary" onClick={() => run("summary_review", { id, requirement: edit }, { say: "Summary corrected", then: () => { setEdit(null); from.reload(); } })}>Save correction</button></>}</div>}
              </section> : !d.transcriptAllowed && <p className="muted">Your role does not include transcripts and summaries.</p>}
              <Facts facts={d.facts} reload={from.reload} />
              {d.proposed && (Object.keys(d.proposed.changes || {}).length > 0 || d.proposed.followUp) && <section className="vbox"><h4>{d.proposed.applied ? "Updated in the CRM" : "Suggested changes, not applied"}</h4><dl className="vfacts">{Object.entries(d.proposed.changes || {}).map(([k, v]) => <div key={k}><dt>{FIELDS[k] || k}</dt><dd>{k === "owner" ? owners[v] || v : String(v)}</dd></div>)}{d.proposed.followUp && <div><dt>Follow-up</dt><dd>{d.proposed.followUp.title}, {when(d.proposed.followUp.due)}</dd></div>}</dl></section>}
              {c.recorded && allowed("recordings") && <Player id={id} reload={from.reload} transcript={d.transcript} />}
              {d.transcript ? <section className="vbox"><h4>Transcript</h4><small className="muted">{d.transcript.source === "simulation" ? "Generated by the simulation." : "Produced by " + d.transcript.source + ". It can contain mistakes."}</small><Turns turns={d.transcript.turns} /><Translation id={id} d={d} reload={from.reload} /></section> : d.transcriptAllowed && <p className="muted">No transcript for this call.</p>}
              {d.actions?.length > 0 && <section className="vbox"><h4>CRM actions during the call</h4>{d.actions.map((a, i) => <div key={i} className="between"><span>{ACTIONS[a.name] || a.name}</span><Pill tone={a.ok ? "good" : "warm"}>{a.ok ? "Done" : "Refused"}</Pill></div>)}</section>}
              {d.usage?.length > 0 && <section className="vbox"><h4>AI usage</h4>{d.usage.map((u) => <div key={u.kind + u.name} className="between"><span>{u.name}</span><span>{u.source === "estimate" ? "about " + money(u.costMinor) : "no provider charge"}</span></div>)}</section>}
              <section className="vbox"><h4>Consent used</h4>{d.consent ? <p>{d.consent.source}: {d.consent.evidence}<br /><small className="muted">Recorded {when(d.consent.at)} by {d.consent.by}</small></p> : <p className="muted">{c.direction === "inbound" ? "The customer called in." : "None on file."}</p>}</section>
              {d.metrics?.turns > 0 && <small className="muted">Median reply time {(d.metrics.medianReplyMs / 1000).toFixed(1)} s, slowest {(d.metrics.slowestReplyMs / 1000).toFixed(1)} s, {plural(d.metrics.interruptions, "interruption")}.</small>}
              <div className="buttons">
                {d.lead && byId[d.lead.id] && <button className="btn" onClick={() => { close(); openForm("detail", byId[d.lead.id]); }}><UsersRound size={15} />Open lead</button>}
                {allowed("recordingsManage") && !c.recorded && c.status !== "in_progress" && <button className="btn" onClick={() => setUpload(true)}><FileAudio size={15} />Add recording</button>}
              </div>
              {upload && <UploadRecording id={id} close={() => { setUpload(false); from.reload(); }} />}
            </div>
          );
        }}
      </Loaded>
    </Modal>
  );
}
function Translation({ id, d, reload }) {
  const run = useDo(), t = d.translation, send = (to) => run("transcript_translate", { id, to }, { say: "Translation added", then: reload });
  return <>{t && <details><summary>{t.language} translation, AI-generated</summary><small className="muted">By {t.by}, {when(t.at)}. The original above is unchanged.</small><Turns turns={d.transcript.turns.map((v, i) => ({ ...v, text: t.lines[i], source: "" }))} /></details>}<div className="buttons">{["English", "Kannada"].filter((l) => l !== t?.language).map((l) => <button key={l} className="btn" onClick={() => send(l)}>Translate to {l}</button>)}</div></>;
}
export function Transcripts() {
  const { options } = useVoice(), [filter, setFilter] = useState({ mode: "", agent: "", q: "" }), [typed, setTyped] = useState(""), [open, setOpen] = useState(null), from = useLoad("transcripts", { filter });
  return <div className="stack">
    <div className="filters"><Select label="Call type" value={filter.mode} onChange={(mode) => setFilter({ ...filter, mode })} options={[{ value: "", label: "Real and simulated" }, { value: "live", label: "Real calls" }, { value: "simulation", label: "Simulations" }]} /><Select label="Agent" value={filter.agent} onChange={(agent) => setFilter({ ...filter, agent })} options={[{ value: "", label: "Any agent" }, ...options.agents.map((a) => ({ value: a.id, label: a.name }))]} />
      <form className="vsay" onSubmit={submit(() => setFilter({ ...filter, q: typed.trim() }))}><input type="search" aria-label="Search the words spoken" value={typed} maxLength={100} onChange={(e) => setTyped(e.target.value)} placeholder="Words spoken or customer name" /><button className="btn">Search</button></form></div>
    <Loaded from={from} empty={{ when: (d) => !d.transcripts.length, title: "No transcripts", sub: filter.q || filter.mode || filter.agent ? "Nothing matches these filters." : "Conversations with their text appear here.", Icon: FileText }}>{(d) => <Table head={["Customer", "What was said", "Agent", "When", "Type", ""]}>{d.transcripts.map((t) => <tr key={t.call} className="click" onClick={() => setOpen(t.call)}><td><button className="vplain"><b>{t.leadName}</b><small>{t.language}</small></button></td><td className="vnote">{t.extract || "The customer did not speak."}</td><td>{t.agentName}</td><td>{when(t.at)}</td><td><Mode mode={t.mode} /></td><td>{t.translated && <Pill>Translated</Pill>}</td></tr>)}</Table>}</Loaded>
    {open && <CallDetail id={open} close={() => { setOpen(null); from.reload(); }} />}
  </div>;
}
export function Intelligence() {
  const { options } = useVoice(), [filter, setFilter] = useState({ mode: "simulation", days: 30, agent: "" }), [open, setOpen] = useState(null), from = useLoad("intelligence", { filter });
  const Said = ({ title, rows, none }) => <section className="panel pad"><h2>{title}</h2>{rows.length ? <div className="vlist vtall">{rows.map((r, i) => <button key={i} className="vrow" onClick={() => setOpen(r.call)}><span className="grow">{r.text}<small>{r.leadName} · {when(r.at)}</small></span></button>)}</div> : <p className="muted">{none}</p>}</section>;
  return <div className="stack">
    <div className="filters"><Select label="Call type" value={filter.mode} onChange={(mode) => setFilter({ ...filter, mode })} options={[{ value: "simulation", label: "Simulations" }, { value: "live", label: "Real calls" }]} /><Select label="Period" value={filter.days} onChange={(v) => setFilter({ ...filter, days: +v })} options={[7, 30, 90, 365].map((v) => ({ value: v, label: "Last " + v + " days" }))} /><Select label="Agent" value={filter.agent} onChange={(agent) => setFilter({ ...filter, agent })} options={[{ value: "", label: "Any agent" }, ...options.agents.map((a) => ({ value: a.id, label: a.name }))]} /></div>
    <Loaded from={from}>{(d) => <><div className="notice"><span>These points were picked out by software from {plural(d.total, "conversation")}. {plural(d.unreviewed, "summary has", "summaries have")} not been reviewed by a person. Check the transcript before acting on them.</span></div>
      <div className="vtwo"><Said title="Questions the agent could not answer" rows={d.questions} none="None in this period." /><Said title="Objections" rows={d.objections} none="None matched the objections listed for the agents." /></div>
      <section><h2>Customers and next steps</h2>{d.calls.length ? <Table head={["Customer", "What they need", "Outcome", "Suggested next step", "Review"]}>{d.calls.map((r) => <tr key={r.call} className="click" onClick={() => setOpen(r.call)}><td><button className="vplain"><b>{r.leadName}</b><small>{r.agentName} · {when(r.at)}</small></button></td><td className="vnote">{r.requirement || "Not stated"}</td><td><Pill value={r.outcome} /></td><td className="vnote">{r.nextStep || "None"}</td><td><Pill tone={r.reviewed ? "good" : "warm"}>{r.reviewed ? "Reviewed" : "Not reviewed"}</Pill></td></tr>)}</Table> : <p className="muted">No conversations in this period.</p>}</section></>}</Loaded>
    {open && <CallDetail id={open} close={() => { setOpen(null); from.reload(); }} />}
  </div>;
}
async function audio(action, id, workspace) {
  const r = await fetch("/api/crm", { method: "POST", headers: { "Content-Type": "application/json", "X-Priority": "1" }, body: JSON.stringify({ op: "aivoice", action, id, workspace, business: workspace }) });
  if (!r.ok) throw Error((await r.json()).error);
  return r.blob();
}
function Player({ id, reload, transcript }) {
  const { workspace, allowed } = useVoice(), { run: guard, notify } = useCRM(), run = useDo(), [src, setSrc] = useState(""), [sure, setSure] = useState(false);
  useEffect(() => () => src && URL.revokeObjectURL(src), [src]);
  return (
    <section className="vbox">
      <h4>Recording</h4>
      {src ? <audio controls autoPlay src={src} /> : <button className="btn" onClick={() => guard(async () => setSrc(URL.createObjectURL(await audio("recording_audio", id, workspace))))}>Play recording</button>}
      {allowed("recordingsManage") && <div className="buttons">
        <button className="btn" onClick={() => guard(async () => { const b = await audio("recording_download", id, workspace), a = document.createElement("a"); a.href = URL.createObjectURL(b); a.download = "ai-call-" + id.slice(-8) + "." + (b.type.includes("wav") ? "wav" : b.type.includes("mpeg") ? "mp3" : "audio"); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000); notify("Recording downloaded"); })}><Download size={15} />Download</button>
        {!transcript && <button className="btn" onClick={() => run("recording_transcribe", { id }, { say: "Transcript ready", then: reload })}>Transcribe</button>}
        {sure ? <button className="btn danger" onClick={() => run("recording_delete", { id }, { say: "Recording deleted", then: reload })}>Delete permanently</button> : <button className="btn" onClick={() => setSure(true)}><Trash2 size={15} />Delete</button>}
      </div>}
    </section>
  );
}
function UploadRecording({ id, close }) {
  const { workspace } = useVoice(), { run, notify, user } = useCRM(), [file, setFile] = useState(null), [sure, setSure] = useState(false);
  const send = () => run(async () => {
    const q = new URLSearchParams({ action: "recording_upload", id, name: file.name.slice(-80), workspace, business: workspace });
    const r = await fetch("/api/aivoice?" + q, { method: "POST", headers: { "Content-Type": "application/octet-stream", "X-Priority": "1", "X-Confirmed": "yes" }, body: file });
    if (!r.ok) throw Error((await r.json()).error);
    notify("Recording added");
    close();
  });
  return <Modal title="Add recording" close={close}><form className="formgrid" onSubmit={submit(send)}><label className="field span">Audio file, up to 4 MB<input type="file" accept="audio/*,.mp3,.wav,.m4a,.ogg,.webm" required onChange={(e) => setFile(e.target.files[0])} /></label><Tick checked={sure} set={setSure}>The customer agreed to this recording, and their consent is recorded in the CRM.</Tick><Save label="Add recording" close={close} disabled={!file || !sure} /></form></Modal>;
}

export function Recordings() {
  const from = useLoad("recordings"), [open, setOpen] = useState(null);
  return <><Loaded from={from} empty={{ when: (d) => !d.recordings.length, title: "No recordings", sub: "Recordings appear here only for customers who agreed to be recorded.", Icon: FileAudio }}>{(d) => <Table head={["Customer", "Agent", "Call", "Size", "Source", "Kept until"]}>{d.recordings.map((r) => <tr key={r.id} className="click" onClick={() => setOpen(r.call)}><td><button className="vplain"><b>{r.leadName}</b></button></td><td>{r.agentName}</td><td>{when(r.callAt)}</td><td>{(r.bytes / 1e6).toFixed(1)} MB</td><td>{r.source === "upload" ? "Added by hand" : "Provider"}</td><td>{date(r.expiresAt)}</td></tr>)}</Table>}</Loaded>{open && <CallDetail id={open} close={() => { setOpen(null); from.reload(); }} />}</>;
}
const REMINDER = { coming: "Said they are coming", change: "Wants a change", unclear: "Answer unclear", no_answer: "Not reached" };
export function Appointments() {
  const from = useLoad("appointments"), run = useDo(), { can } = useCRM(), [at, setAt] = useState({});
  const decide = (a, status) => run("appointment_decide", { id: a.id, status, ...(status === "confirmed" && at[a.id] ? { startsAt: fromLocal(at[a.id]) } : {}) }, { sync: true, say: { confirmed: "Appointment confirmed", declined: "Appointment declined", cancelled: "Appointment cancelled" }[status], then: from.reload });
  return (
    <Loaded from={from} empty={{ when: (d) => !d.appointments.length, title: "No appointments", sub: "Requests made during AI calls wait here for your confirmation.", Icon: CalendarCheck2 }}>
      {(d) => <div className="panel pad"><p className="muted">An agent can only request a time. The booking stands once a person confirms it.</p><div className="vlist">{d.appointments.map((a) => <div key={a.id} className="vrow vwrap"><span className="grow"><b>{a.leadName}</b><small>{when(a.startsAt)} · {a.minutes} minutes{a.by ? " · " + a.by : ""}{a.remindedAt ? " · reminded " + when(a.remindedAt) : ""}</small></span><Mode mode={a.mode} />{a.reminder && <Pill tone={a.reminder === "coming" ? "good" : "warm"}>{REMINDER[a.reminder]}</Pill>}<Pill value={a.status} />{can("tasks", "edit") && ["requested", "declined"].includes(a.status) && <><input type="datetime-local" aria-label={"Time for " + a.leadName} value={at[a.id] ?? toLocal(a.startsAt)} onChange={(e) => setAt({ ...at, [a.id]: e.target.value })} /><button className="primary" onClick={() => decide(a, "confirmed")}>Confirm</button>{a.status === "requested" && <button className="btn" onClick={() => decide(a, "declined")}>Decline</button>}</>}{can("tasks", "edit") && a.status === "confirmed" && <button className="btn" onClick={() => decide(a, "cancelled")}>Cancel booking</button>}</div>)}</div></div>}
    </Loaded>
  );
}
export function Analytics() {
  const [mode, setMode] = useState("simulation"), [days, setDays] = useState(30), [end] = useState(() => Date.now() + 60000), { options } = useVoice();
  const from = useLoad("analytics", { filter: { mode, from: end - days * 86400000, to: end } });
  const Group = ({ title, rows, label = (n) => n }) => <section className="panel pad"><h2>{title}</h2>{rows.length ? <div className="vbars">{rows.map((r) => <div key={r.name}><span>{label(r.name)}</span><i><b style={{ width: Math.max(2, (r.calls / rows[0].calls) * 100) + "%" }} /></i><span>{r.calls}</span></div>)}</div> : <p className="muted">No calls in this period.</p>}</section>;
  return (
    <div className="stack">
      <div className="filters">
        <Select label="Call type" value={mode} onChange={setMode} options={[{ value: "simulation", label: "Simulations" }, { value: "live", label: "Real calls" }]} />
        <Select label="Period" value={days} onChange={(v) => setDays(+v)} options={[7, 30, 90, 365].map((v) => ({ value: v, label: "Last " + v + " days" }))} />
        <button className="btn" disabled={!from.data} onClick={() => saveCsv("ai-voice-" + mode + ".csv", [["Workspace", options.workspace.name], ["Call type", mode], [], ["Group", "Name", "Calls", "Answered", "Qualified", "Minutes"], ...["outcomes", "agents", "languages"].flatMap((g) => from.data[g].map((r) => [g, g === "outcomes" ? OUTCOMES[r.name] || r.name : r.name, r.calls, r.connected, r.qualified, Math.ceil(r.seconds / 60)])), [], ["Day", "Calls"], ...Object.entries(from.data.days)])}><Download size={15} />Export CSV</button>
      </div>
      <Loaded from={from}>
        {({ total, outcomes, agents, languages, days: byDay }) => { const peak = Math.max(1, ...Object.values(byDay)); return <>
          <dl className="vfigures panel pad">{[["Calls", total.calls], ["People", total.people], ["Answered", total.calls ? Math.round((total.connected / total.calls) * 100) + "%" : "—"], ["Qualified, of answered", total.connected ? Math.round((total.qualified / total.connected) * 100) + "%" : "—"], ["Minutes", Math.ceil(total.seconds / 60)], ...(total.costMinor !== undefined && mode === "live" ? [["Provider cost", money(total.costMinor)]] : [])].map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
          {Object.keys(byDay).length > 0 && <section className="panel pad"><h2>Calls per day</h2><div className="vdaysbars" role="img" aria-label={Object.entries(byDay).map(([d, n]) => d + ": " + n).join(", ")}>{Object.entries(byDay).map(([d, n]) => <span key={d} title={d + ": " + plural(n, "call")}><b style={{ height: (n / peak) * 100 + "%" }} /><small>{Number(d.slice(8))}</small></span>)}</div></section>}
          <div className="vtwo"><Group title="Outcomes" rows={outcomes} label={(n) => OUTCOMES[n] || n} /><Group title="Agents" rows={agents} /></div>
          <Group title="Languages" rows={languages} />
        </>; }}
      </Loaded>
    </div>
  );
}
