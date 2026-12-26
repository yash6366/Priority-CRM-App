import { useEffect, useState } from "react";
import { AlertTriangle, PhoneForwarded } from "lucide-react";
import { Empty, Modal } from "../ui";
import { AUTO_TRIGGERS } from "../../voice-config.mjs";
import { Loaded, Mode, Num, Pick, Pill, Rupees, Save, Table, Text, Tick, money, plural, submit, useDo, useLoad, useVoice, when } from "./kit";

const STATES = { queued: "Waiting", leased: "Starting", dialing: "In progress", suspended: "On hold", done: "Finished", cancelled: "Not called", failed: "Failed", check: "Check with provider" };
const TONES = { queued: "sim", leased: "sim", dialing: "sim", done: "good", suspended: "warm", cancelled: "off", failed: "bad", check: "bad" };
const real = (a) => (a.enabled ? Object.keys(a.triggers).filter((k) => a.triggers[k].enabled && (k === "campaign" || a.triggers[k].mode === "live")) : []);
const minutes = (n) => (n === 0 ? "at once" : n % 1440 === 0 ? "after " + plural(n / 1440, "day") : n % 60 === 0 ? "after " + plural(n / 60, "hour") : "after " + plural(n, "minute"));

export function AutomaticCalling() {
  const from = useLoad("auto_get", {}, { every: 10000 }), run = useDo(), { go, refresh, options } = useVoice(), [edit, setEdit] = useState(null), [ask, setAsk] = useState(null), [stop, setStop] = useState(false), [again, setAgain] = useState(null);
  const done = () => { from.reload(); refresh(); };
  return (
    <Loaded from={from}>
      {(d) => {
        /** Sends the whole rule set. New real calls are confirmed first. */
        const save = (auto, say) => {
          const added = real(auto).filter((k) => !real(d.auto).includes(k) || (k !== "campaign" && d.auto.triggers[k].agent !== auto.triggers[k].agent));
          if (added.length) return setAsk({ auto, say, added });
          return run("auto_save", { rev: d.rev, data: auto }, { say, then: () => { setEdit(null); done(); } });
        };
        const rule = (key, change) => ({ ...d.auto, triggers: { ...d.auto.triggers, [key]: { ...d.auto.triggers[key], ...change } } });
        const agent = (id) => d.agents.find((a) => a.id === id), rules = Object.keys(AUTO_TRIGGERS), ready = rules.filter((k) => d.auto.triggers[k].enabled).length;
        return (
          <div className="stack">
            <section className="panel pad">
              <div className="between"><h2>Automatic calling</h2><Pill tone={!d.on ? "off" : d.paused ? "warm" : "good"}>{!d.on ? "Off" : d.paused ? "Paused" : "On"}</Pill></div>
              <p className="muted">{!d.voiceOn ? "AI Voice is switched off for this workspace, so nothing runs." : d.paused && d.on ? "Paused. Events still join the queue, and nothing is called until you press Continue. Calls in progress finish." : d.auto.enabled ? ready ? "The events switched on below put calls in the queue without anyone pressing a button." : "No event is switched on yet, so nothing calls." : "No event starts a call. People can still place single calls and run simulations."}</p>
              <div className="buttons">
                <button className={d.auto.enabled ? "btn" : "primary"} onClick={() => save({ ...d.auto, enabled: !d.auto.enabled }, "Automatic calling is " + (d.auto.enabled ? "off" : "on"))}>{d.auto.enabled ? "Switch off" : "Switch on"}</button>
                {d.on && <button className="btn" onClick={() => run("auto_pause", { on: !d.paused }, { say: d.paused ? "Automatic calling continues" : "Automatic calling is paused", then: done })}>{d.paused ? "Continue" : "Pause"}</button>}
                {(d.live || d.on) && <button className="btn danger" onClick={() => setStop(true)}>Emergency stop</button>}
              </div>
              <dl className="vfigures">{[["Waiting", d.waiting.queued], ["On hold", d.waiting.held], ["Calls today", rules.reduce((n, k) => n + (d.today[k]?.calls || 0), 0)]].map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
              {d.waiting.queued + d.waiting.held > 0 && <div className="buttons">{d.waiting.held > 0 && <button className="btn" onClick={() => go("Live Calls")}>Review calls on hold</button>}<button className="btn" onClick={() => run("auto_cancel", {}, { say: (r) => plural(r.cancelled, "call") + " cancelled", then: done })}>Cancel all waiting</button></div>}
              {!d.live && <p className="notice">Only simulation is possible now. Real calls first need: {d.blocks[0]} <button className="link" onClick={() => go("Overview")}>See the full list</button></p>}
            </section>

            <Now d={d} go={go} />
            {d.status.attention.length > 0 && <section><h2>Calls that need a look</h2>
              <Table head={["Customer", "Started by", "What happened", "When", ""]}>{d.status.attention.map((q) => <tr key={q.id}><td>{q.call ? <button className="vplain" onClick={() => go("Call History", { id: q.call })}><b>{q.leadName}</b></button> : <b>{q.leadName}</b>}<small>{q.agentName}</small></td><td>{AUTO_TRIGGERS[q.trigger]?.label || "A person"}<small><Mode mode={q.mode} /></small></td><td className="vnote"><Pill tone={q.state === "done" ? "warm" : TONES[q.state]}>{q.state === "done" ? "Not reached" : STATES[q.state]}</Pill>{q.reason && <small>{q.reason}</small>}</td><td>{when(q.at)}{q.attempts > 0 && <small>{plural(q.attempts, "try", "tries")}</small>}</td><td>{q.state === "check" ? <button className="btn" onClick={() => go("Live Calls")}>Check</button> : q.retry && <button className="btn" aria-label={"Try " + q.leadName + " again"} onClick={() => (q.mode === "live" ? setAgain(q) : run("queue_retry", { id: q.id }, { say: "Back in the queue", then: done }))}>Try again</button>}</td></tr>)}</Table>
            </section>}

            <section className="panel pad"><h2>What starts a call</h2>
              <div className="vlist">{rules.map((key) => { const r = d.auto.triggers[key], t = AUTO_TRIGGERS[key], a = agent(r.agent);
                return <div key={key} className="vrow vrule"><span className="grow"><b>{t.label}</b><small>{key === "campaign" ? t.note : r.enabled ? (a?.name || "Agent no longer published") + (a && !a.active ? " (switched off)" : "") + ", " + (key === "appointment_reminder" ? minutes(r.leadMinutes).replace("after ", "") + " before" : minutes(r.delayMinutes)) + ", " + (r.retries ? plural(r.retries, "retry", "retries") : "no retry") + ", up to " + r.dailyLimit + " a day" : t.note}</small></span>
                  {r.enabled && <Mode mode={key === "campaign" ? "live" : r.mode} />}<Pill tone={r.enabled ? "good" : "off"}>{r.enabled ? "On" : "Off"}</Pill>
                  {key !== "campaign" && <button className="btn" aria-label={"Set up " + t.label} onClick={() => setEdit(key)}>Set up</button>}
                  <button className="btn" aria-label={(r.enabled ? "Switch off " : "Switch on ") + t.label} onClick={() => (!r.enabled && key !== "campaign" && !a ? setEdit(key) : save(rule(key, { enabled: !r.enabled }), t.label + ": " + (r.enabled ? "off" : "on")))}>{r.enabled ? "Switch off" : "Switch on"}</button>
                </div>; })}</div>
            </section>

            <div className="vtwo">
              <Rest d={d} save={save} />
              {d.superAdmin ? <Limits d={d} then={done} /> : <section className="panel pad"><h2>Limits for every call</h2><dl className="vfigures">{[["Calling hours", d.hours.from + " to " + d.hours.to], ["Calls a day", d.limits.dailyCalls], ["At the same time", d.limits.concurrentCalls], ["Spending a month", d.limits.monthlySpendMinor ? money(d.limits.monthlySpendMinor) : "₹0, no paid calls"]].map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl><p className="muted">Consent, the do-not-call list, the agent, the provider, hours and spending are checked again right before each try.</p><div className="buttons"><button className="btn" onClick={() => go("Settings")}>Change hours</button></div></section>}
            </div>

            <section><h2>Latest events</h2>
              {d.recent.length ? <Table head={["Customer", "Event", "Agent", "Result", "When"]}>{d.recent.map((q) => <tr key={q.id}><td>{q.call ? <button className="vplain" onClick={() => go("Call History", { id: q.call })}><b>{q.leadName}</b></button> : <b>{q.leadName}</b>}</td><td>{AUTO_TRIGGERS[q.trigger].label}<small><Mode mode={q.mode} /></small></td><td>{q.agentName}</td><td className="vnote"><Pill tone={TONES[q.state]}>{STATES[q.state]}</Pill>{q.reason && <small>{q.reason}</small>}</td><td>{q.state === "queued" ? "From " + when(q.runAt) : when(q.at)}{q.attempts > 0 && <small>Try {q.attempts} of {q.maxAttempts}</small>}</td></tr>)}</Table> : <div className="panel pad"><Empty Icon={PhoneForwarded} title="Nothing yet" sub="Each event appears here with the call it started, or the reason there was none." /></div>}
            </section>

            {edit && <Rule key={edit} name={edit} rule={d.auto.triggers[edit]} agents={d.agents} live={d.live && d.approver} close={() => setEdit(null)} save={(r) => save(rule(edit, r), "Saved")} />}
            {ask && <Confirm {...ask} rev={d.rev} close={() => setAsk(null)} then={() => { setAsk(null); setEdit(null); done(); }} />}
            {again && <Modal title={"Call " + again.leadName + " again?"} close={() => setAgain(null)}><p>This places a real call and may cost money. Consent, hours and limits are checked again first.</p><div className="footer"><button className="btn" onClick={() => setAgain(null)}>Cancel</button><button className="primary" onClick={() => { const { id } = again; setAgain(null); run("queue_retry", { id, confirm: "PLACE REAL CALL" }, { say: "Back in the queue", then: done }); }}>Place real call</button></div></Modal>}
            {stop && <Modal title="Emergency stop" close={() => setStop(false)}><p><AlertTriangle size={16} /> Automatic calling and all real calls go off now. Calls in progress end, running real campaigns pause and waiting calls go on hold. {options.approver ? "You must approve real calls again before the next one." : "The owner must approve real calls again before the next one."}</p><div className="footer"><button className="btn" onClick={() => setStop(false)}>Cancel</button><button className="btn danger" onClick={() => { setStop(false); run("live_stop", { endActive: true }, { say: (r) => "Everything is stopped" + (r.ended ? ". " + plural(r.ended, "call") + " ended" : ""), then: done }); }}>Stop everything</button></div></Modal>}
          </div>
        );
      }}
    </Loaded>
  );
}
const LIGHT = { ready: ["good", "Working"], failing: ["bad", "Has errors"], away: ["bad", "Not running"], failed: ["bad", "Not working"], off: ["off", "Not set up"] };
/** The state of everything that has to work, and today's figures. Simulations and real calls are never added together. */
function Now({ d, go }) {
  const s = d.status, row = (name, text, tone, label, extra) => <div key={name} className="vrow"><span className="grow"><b>{name}</b>{text && <small>{text}</small>}</span><Pill tone={tone}>{label}</Pill>{extra}</div>;
  const real = s.today.live, sim = s.today.simulation, spent = s.spent && (s.spent.limit ? money(s.spent.month) + " of " + money(s.spent.limit) : money(s.spent.month) + ", no paid calls allowed");
  return <section className="panel pad"><h2>Now</h2>
    <div className="vlist">
      {row("AI engine", s.engine.message || (s.engine.active ? plural(s.engine.active, "conversation") + " of " + s.engine.limit + " possible" : "Ready to talk"), ...LIGHT[s.engine.state] || LIGHT.failed, d.superAdmin && s.engine.state !== "off" && <button className="btn" onClick={() => go("Settings")}>Manage</button>)}
      {row("Background worker", s.worker.message || "Looks for due calls every few seconds. Last seen " + when(s.worker.seenAt), ...LIGHT[s.worker.state])}
      {s.providers.length ? s.providers.map((p) => row(p.name, p.ready ? (p.chosen ? "Used for calls" : "Ready, not chosen") : p.reason, p.ready ? "good" : p.busy ? "warm" : "off", p.ready ? "Available" : p.busy ? "Busy" : "Not available")) : row("Phone provider", "None is connected, so no real call is possible.", "off", "Not set up")}
    </div>
    <dl className="vfigures">{[["Calls in progress", s.activeCalls], ["Test talks", s.talking], ["Due now", s.waiting.due], ["Scheduled", s.waiting.later], ["On hold", s.waiting.held], ["To check", s.waiting.check], ...(spent ? [["Spent this month", spent]] : [])].map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
    {s.waiting.nextAt && <p className="muted">Next scheduled call: {when(s.waiting.nextAt)}</p>}
    <Table head={["Today", "Calls", "Completed", "Not answered", "Failed", "Qualified leads"]}>{[["Real calls", real], ["Simulations", sim]].map(([k, v]) => <tr key={k}><td><b>{k}</b></td><td>{v.calls}</td><td>{v.completed}</td><td>{v.missed}</td><td>{v.failed}</td><td>{v.qualified}</td></tr>)}</Table>
  </section>;
}
function Limits({ d, then }) {
  const pick = (l) => ({ dailyCalls: l.dailyCalls, concurrentCalls: l.concurrentCalls, monthlySpendMinor: l.monthlySpendMinor }), key = JSON.stringify(pick(d.limits)), [f, set] = useState(pick(d.limits)), run = useDo(), { go } = useVoice();
  useEffect(() => set(JSON.parse(key)), [key]);
  return <section className="panel pad"><h2>Limits for every call</h2><form className="formgrid" onSubmit={submit(() => run("auto_limits", { rev: d.rev, data: f }, { say: "Limits saved", then }))}>
    <Num name="Calls a day" min={1} max={20000} value={f.dailyCalls} set={(dailyCalls) => set({ ...f, dailyCalls })} /><Num name="At the same time" min={1} max={100} value={f.concurrentCalls} set={(concurrentCalls) => set({ ...f, concurrentCalls })} />
    <Rupees name="Spending a month" value={f.monthlySpendMinor} set={(monthlySpendMinor) => set({ ...f, monthlySpendMinor })} hint="0 allows no paid calls." />
    <p className="span muted">Calling hours: {d.hours.from} to {d.hours.to}. <button type="button" className="link" onClick={() => go("Settings")}>Change hours</button></p>
    <Save label="Save limits" disabled={JSON.stringify(f) === key || Object.values(f).includes("")} />
  </form><p className="muted">Consent, the do-not-call list, the agent, the provider, hours and spending are checked again right before each try.</p></section>;
}
function Rest({ d, save }) {
  const [hours, setHours] = useState(d.auto.restHours);
  useEffect(() => setHours(d.auto.restHours), [d.auto.restHours]);
  return <section className="panel pad"><h2>Rest between calls</h2><form className="formgrid" onSubmit={submit(() => save({ ...d.auto, restHours: hours }, "Saved"))}><Num name="Hours before the AI calls the same customer again" min={0} max={720} value={hours} set={setHours} hint="Retries and callbacks the customer asked for are not affected." /><Save disabled={hours === "" || hours === d.auto.restHours} /></form></section>;
}
function Rule({ name, rule, agents, live, close, save }) {
  const [f, set] = useState(rule), t = AUTO_TRIGGERS[name], num = (k) => (v) => set({ ...f, [k]: v });
  return <Modal title={t.label} close={close}><form className="formgrid" onSubmit={submit(() => save(f))}>
    <p className="span muted">{t.note}</p>
    {!agents.length && <div className="notice span">Publish an agent first.</div>}
    <Pick name="Agent" value={f.agent} set={(agent) => set({ ...f, agent })} required options={[["", "Choose"], ...agents.map((a) => [a.id, a.name])]} />
    <Pick name="Kind of call" value={f.mode} set={(mode) => set({ ...f, mode })} options={[["simulation", "Simulation"], ...(live || f.mode === "live" ? [["live", "Real call"]] : [])]} hint={live || f.mode === "live" ? "Real calls need recorded consent." : "Real calls appear here after the owner approves them."} />
    {name === "appointment_reminder" ? <Num name="Hours before the appointment" min={1} max={168} value={f.leadMinutes === "" ? "" : f.leadMinutes / 60} set={(v) => set({ ...f, leadMinutes: v === "" ? "" : v * 60 })} hint="An appointment made later than this gets no reminder." /> : <Num name="Minutes to wait first" min={0} max={1440} value={f.delayMinutes} set={num("delayMinutes")} />}
    <Num name="Retries when nobody answers" min={0} max={5} value={f.retries} set={num("retries")} />
    <Num name="Minutes between tries" min={5} max={10080} value={f.gapMinutes} set={num("gapMinutes")} />
    <Num name="Most calls a day" min={1} max={5000} value={f.dailyLimit} set={num("dailyLimit")} />
    {name === "follow_up" && <Tick checked={!!f.everyTask} set={(everyTask) => set({ ...f, everyTask })}>Call for every due follow-up with a customer, not only those marked “Let the AI call”</Tick>}
    <Tick checked={f.enabled} set={(enabled) => set({ ...f, enabled })}>Switch this on</Tick>
    <Save close={close} disabled={(f.enabled && !f.agent) || ["delayMinutes", "leadMinutes", "retries", "gapMinutes", "dailyLimit"].some((k) => f[k] === "")} />
  </form></Modal>;
}
function Confirm({ auto, say, added, rev, close, then }) {
  const [word, setWord] = useState(""), run = useDo();
  return <Modal title="Start real automatic calls?" close={close}><form className="formgrid" onSubmit={submit(() => run("auto_save", { rev, data: auto, confirm: word }, { say, then }))}>
    <div className="span"><p>From now on these events call customers for real, and may cost money, without asking you each time:</p><ul>{added.map((k) => <li key={k}>{AUTO_TRIGGERS[k].label}</li>)}</ul></div>
    <Text name="Type CALL AUTOMATICALLY" full value={word} set={setWord} required /><Save label="Start" close={close} disabled={word !== "CALL AUTOMATICALLY"} />
  </form></Modal>;
}
