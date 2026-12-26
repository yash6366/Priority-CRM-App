import { useEffect, useRef, useState } from "react";
import { Mic, Square, Trash2 } from "lucide-react";
import { useCRM } from "../ui";
import { AI_KINDS, SESSION_STATES } from "../../voice-config.mjs";
import { converse, microphonePermission, openMicrophone } from "../../microphone.mjs";
import { TestReport } from "./people";
import { Area, Facts, Loaded, Pick, Pill, Tick, Turns, length, money, plural, useDo, useLoad, useVoice, when } from "./kit";

const TONES = { listening: "good", speaking: "good", processing: "warm", connecting: "warm", interrupted: "warm", reconnecting: "warm", failed: "bad", ended: "off", off: "off" };
const MIC = { granted: ["good", "Microphone allowed"], denied: ["bad", "Microphone blocked in this browser"], prompt: ["warm", "The browser will ask for the microphone"], unsupported: ["bad", "No microphone access here"] };
const seconds = (ms) => (ms / 1000).toFixed(1) + " s";
export const ACTIONS = { get_lead_details: "Read the lead", get_customer_history: "Read earlier calls", save_customer_requirements: "Save what the customer needs", qualify_lead: "Mark as qualified", update_lead_status: "Update the status", create_followup_task: "Create a follow-up task", request_appointment: "Request an appointment", request_human_transfer: "Ask for a person", register_opt_out: "Register an opt-out", search_business_knowledge: "Search the knowledge base", end_conversation: "End the conversation" };
const action = (n) => ACTIONS[n] || n.replaceAll("_", " ");

export function Playground() {
  const from = useLoad("playground");
  return <Loaded from={from}>{(d) => <Studio d={d} reload={from.reload} />}</Loaded>;
}
function Studio({ d, reload }) {
  const { act, options, go, allowed, focus } = useVoice(), { run, busy } = useCRM(), talk = useRef(null);
  const [f, set] = useState(() => { const a = d.agents.find((v) => v.id === focus?.agent) || d.agents[0]; return { agent: a?.id || "", version: "", language: a?.defaultLanguage || "", stt: "", llm: "", tts: "", lead: "" }; });
  const [mic, setMic] = useState("prompt"), [agreed, setAgreed] = useState(false), [live, setLive] = useState(null), [level, setLevel] = useState(0), [review, setReview] = useState(null);
  useEffect(() => { microphonePermission().then(setMic); return () => talk.current?.stop() || talk.current?.close(); }, []);
  const agent = d.agents.find((a) => a.id === f.agent), running = !!live && !["failed", "ended"].includes(live.state);
  // What will be used: the choice here, else the agent's own connection or the workspace default.
  const using = Object.fromEntries(["stt", "llm", "tts"].map((k) => [k, d.connections.find((c) => c.id === (f[k] || agent?.providers[k]))]));
  const problems = [
    !d.streaming && "This address cannot hold a live conversation. Use the dedicated CRM server.",
    d.engine.state !== "ready" && d.engine.message,
    !d.on && "The playground is switched off for this workspace.",
    ...["stt", "llm", "tts"].map((k) => (!using[k] ? AI_KINDS[k] + ": no connection chosen." : using[k].why ? using[k].name + ": " + using[k].why : "")),
  ].filter(Boolean);
  const outside = Object.values(using).filter((c) => c?.paid);

  const start = () => run(async () => {
    setReview(null);
    const stream = await openMicrophone();
    setMic("granted");
    let session;
    try {
      session = await act("session_start", { data: { agent: f.agent, language: f.language, stt: f.stt, llm: f.llm, tts: f.tts, lead: f.lead, ...(f.version ? { version: +f.version } : {}) } });
    } catch (e) {
      stream.getTracks().forEach((t) => t.stop());
      throw e;
    }
    setLive({ id: session.id, state: "connecting", message: "", turns: [], partial: "", latency: [], notes: [], providers: session.providers, version: session.version });
    const update = (fn) => setLive((v) => (v?.id === session.id ? fn(v) : v));
    talk.current = await converse(session, stream, (m) => {
      if (m.type === "level") return setLevel(m.level);
      if (m.type === "state") update((v) => ({ ...v, state: m.state, message: m.message || "" }));
      if (m.type === "ended") update((v) => ({ ...v, state: "ended", message: "" }));
      if (m.type === "transcript") update((v) => {
        if (!m.final) return { ...v, partial: m.text };
        const last = v.turns.at(-1), joined = m.who === "agent" && last?.who === "agent";
        return { ...v, partial: m.who === "customer" ? "" : v.partial, turns: joined ? [...v.turns.slice(0, -1), { ...last, text: last.text + " " + m.text }] : [...v.turns, { who: m.who, text: m.text }] };
      });
      if (m.type === "latency" && m.from !== "client_connected") update((v) => ({ ...v, latency: [...v.latency, m] }));
      if (m.type === "tool" && m.status !== "running") update((v) => ({ ...v, notes: [...v.notes, { text: action(m.name) + (m.status === "done" ? "" : ": not done"), detail: m.message, tone: m.status === "done" ? "good" : "warm" }] }));
      if (m.type === "guard") update((v) => ({ ...v, notes: [...v.notes, { text: "A sentence without a source was held back", detail: m.text, tone: "warm" }] }));
      if (m.type === "provider") update((v) => ({ ...v, notes: [...v.notes, { text: m.message || m.status, tone: m.status === "error" ? "bad" : "off" }] }));
      if (m.type === "ended" || (m.type === "state" && m.state === "failed")) { setLevel(0); reload(); setReview(session.id); }
    }).catch((e) => { stream.getTracks().forEach((t) => t.stop()); update((v) => ({ ...v, state: "failed", message: e.message })); throw e; });
  });
  if (!d.agents.length) return <div className="panel pad"><p>Create an agent first. The Kavya template is ready for lead qualification.</p>{allowed("agentsEdit") && <button className="primary" onClick={() => go("Agent Builder")}>Open Agent Builder</button>}</div>;
  const state = live?.state || (problems.length ? "off" : null), last = live?.latency.at(-1), put = (k) => (v) => set({ ...f, [k]: v });
  const choices = (k) => [["", "Agent’s own: " + (d.connections.find((c) => c.id === agent.providers[k])?.name || "none")], ...d.connections.filter((c) => c.kind === k).map((c) => [c.id, c.name + (c.why ? " (not available)" : c.paid ? " (outside service)" : "")])];
  return (
    <div className="stack">
      <section className="panel pad">
        <div className="between vwrap"><h2>Talk to an agent</h2><div className="inline"><Pill tone={MIC[mic][0]}>{MIC[mic][1]}</Pill><Pill tone={d.engine.state === "ready" ? "good" : "bad"}>{d.engine.state === "ready" ? "Voice engine ready" : "Voice engine not available"}</Pill></div></div>
        <div className="formgrid">
          <Pick name="Agent" value={f.agent} disabled={running} set={(v) => { const a = d.agents.find((x) => x.id === v); set({ ...f, agent: v, version: "", language: a.defaultLanguage }); }} options={d.agents.map((a) => [a.id, a.name])} />
          <Pick name="Version" value={f.version} disabled={running} set={put("version")} options={[["", "Latest (" + agent.latest + (agent.latest === agent.published ? ", live)" : ", draft)")], ...Array.from({ length: agent.latest - 1 }, (_, i) => agent.latest - 1 - i).map((v) => [String(v), "Version " + v + (v === agent.published ? " (live)" : "")])]} />
          <Pick name="Language" value={f.language} disabled={running} set={put("language")} options={agent.languages} />
          <Pick name="Customer" value={f.lead} disabled={running} set={put("lead")} options={[["", "Nobody in particular"], ...d.leads.map((l) => [l.id, l.name + " (fictional)"])]} hint={d.leads.length ? "Only fictional leads can be used here." : "Add fictional leads through a simulated campaign to test CRM updates."} />
          {["stt", "llm", "tts"].map((k) => <Pick key={k} name={AI_KINDS[k]} value={f[k]} disabled={running} set={put(k)} options={choices(k)} />)}
        </div>
        {problems.length > 0 && !running && <div className="notice"><div><b>Not ready for a live conversation</b><ul className="vchecks">{problems.map((p) => <li key={p}>{p}</li>)}</ul>{allowed("settings") && <button className="btn" onClick={() => go("Provider Management")}>Open Provider Management</button>}</div></div>}
        {!running && !problems.length && <Tick checked={agreed} set={setAgreed}>{outside.length ? "Send my voice and this conversation to " + outside.map((c) => c.name).join(" and ") + ". The service may charge the account and keep the data under its own terms." : "Send my voice to this company’s own voice engine. It is turned into text there. The sound is not saved."}</Tick>}
        <div className="buttons vtalk">
          {running ? <button className="btn danger" onClick={() => talk.current?.stop()}><Square size={15} />Stop</button> : <button className="primary" disabled={busy || !agreed || problems.length > 0} onClick={start}><Mic size={16} />Start talking</button>}
          {state && <span role="status"><Pill tone={TONES[state]}>{SESSION_STATES[state]}</Pill></span>}
          {running && <meter min="0" max="1" value={level} aria-label="Microphone level" />}
          {last && <small className="muted">Last reply after {seconds(last.totalMs)}</small>}
        </div>
        {live?.message && <div role="alert" className="warning">{live.message}</div>}
      </section>
      {live && <div className="vtwo">
        <section className="panel pad"><h2>Conversation</h2>{live.turns.length || live.partial ? <Turns turns={live.partial ? [...live.turns, { who: "customer", text: live.partial + " …" }] : live.turns} /> : <p className="muted">The transcript appears here. Speak normally; you can interrupt the agent.</p>}</section>
        <section className="panel pad"><h2>What happened</h2>
          <dl className="vfacts">{Object.entries(live.providers).map(([k, p]) => <div key={k}><dt>{AI_KINDS[k]}</dt><dd>{p.name}{p.fallback ? " (fallback)" : ""}</dd></div>)}</dl>
          {live.notes.length > 0 && <div className="vlist">{live.notes.map((n, i) => <div key={i} className="vrow"><span className="grow">{n.text}{n.detail && <small>{n.detail}</small>}</span><Pill tone={n.tone}>{{ good: "Done", warm: "Held", bad: "Problem", off: "Info" }[n.tone]}</Pill></div>)}</div>}
          {live.latency.length > 0 && <Delay parts={last.parts} total={last.totalMs} />}
        </section>
      </div>}
      {review && <Review id={review} close={() => setReview(null)} reload={reload} />}
      <section className="panel pad"><h2>Earlier tests</h2>{d.recent.length ? <div className="vlist">{d.recent.map((r) => <button key={r.id} className="vrow" onClick={() => setReview(r.id)}><span className="grow"><b>{r.agentName} (version {r.version})</b><small>{when(r.at)} · {r.language} · {length(r.seconds)}{r.saved ? "" : " · deleted after a day unless saved"}</small></span>{r.saved && <Pill tone="good">Saved</Pill>}<Pill value={r.status === "failed" ? "failed" : r.outcome}>{r.status === "failed" ? "Failed" : ""}</Pill></button>)}</div> : <p className="muted">No conversations yet.</p>}</section>
      {options.superAdmin && d.engine.state === "ready" && <small className="muted">Voice engine {d.engine.version}: {d.engine.active} of {d.engine.limit} conversations in use.</small>}
    </div>
  );
}
const PARTS = { endpointing_wait: "Waiting for a pause", turn_detection: "Deciding you had finished", transcription: "Speech recognition", llm_inference: "Language model", sentence_aggregation: "First full sentence", speech_synthesis: "Speech output", tool_call: "CRM action", pipeline: "Checks and hand-over" };
const Delay = ({ parts, total }) => <div><h3>Last reply: {seconds(total)}</h3><dl className="vfacts">{(parts || []).filter((p) => p.ms > 5).map((p) => <div key={p.key}><dt>{PARTS[p.key] || p.key.replaceAll("_", " ")}</dt><dd>{seconds(p.ms)}</dd></div>)}</dl></div>;

function Review({ id, close, reload }) {
  const from = useLoad("session_get", { id }), run = useDo(), { allowed } = useVoice(), [note, setNote] = useState(null), [report, setReport] = useState(false);
  return (
    <section className="panel pad"><div className="between"><h2>Review</h2><button className="btn" onClick={close}>Close</button></div>
      <Loaded from={from}>{(d) => {
        const v = d.session, s = v.summary || {}, m = v.metrics || {};
        return <div className="stack">
          <div className="inline"><Pill value={v.status === "failed" ? "failed" : v.outcome} /><Pill tone="sim">Test conversation</Pill><span className="muted">{length(v.seconds)}{v.reason ? " · " + v.reason : ""}</span></div>
          <div className="vbox"><div className="between"><h4>Summary</h4><Pill tone="warm">AI-generated</Pill></div><p>{s.requirement || "No requirement was stated."}</p>{s.answers?.length > 0 && <dl className="vfacts">{s.answers.map((a) => <div key={a.question}><dt>{a.question}</dt><dd>{a.answer}</dd></div>)}</dl>}{s.review?.map((r) => <p key={r} className="warning">{r}</p>)}{s.unanswered?.length > 0 && <p><b>Questions to answer:</b> {s.unanswered.join("; ")}</p>}</div>
          {m.turns > 0 && <p className="muted">Median reply {seconds(m.medianReplyMs)}, slowest {seconds(m.slowestReplyMs)}, {plural(m.interruptions, "interruption")}.</p>}
          <Facts facts={d.facts} reload={from.reload} />
          {d.actions.length > 0 && <div className="vbox"><h4>CRM actions</h4>{d.actions.map((a, i) => <div key={i} className="between"><span>{action(a.name)}</span><Pill tone={a.ok ? "good" : "warm"}>{a.ok ? "Done" : "Refused"}</Pill></div>)}</div>}
          {allowed("billing") && d.usage.length > 0 && <div className="vbox"><h4>Usage</h4>{d.usage.map((u) => <div key={u.kind} className="between"><span>{u.name}</span><span>{u.kind === "stt" ? u.seconds + " s heard" : u.kind === "tts" ? u.characters + " characters" : u.tokensIn + " + " + u.tokensOut + " tokens"}{u.source === "estimate" ? " · about " + money(u.costMinor) : " · no provider charge"}</span></div>)}</div>}
          {v.turns?.length > 0 && <Turns turns={v.turns} />}
          {report ? <TestReport session={v} facts={d.facts} close={() => { setReport(false); from.reload(); reload(); }} /> : ["ended", "failed"].includes(v.status) && v.turns?.length > 0 && <div className="notice"><div><b>Did you speak in this conversation?</b><p>Report what you really said and how it sounded. It takes about three minutes.</p><button className="primary" onClick={() => setReport(true)}>Report on this conversation</button></div></div>}
          <Area name="Notes on this test" value={note ?? v.note ?? ""} set={setNote} max={1000} hint="What was misheard, what sounded unnatural, whether it cut you off." />
          <div className="buttons"><button className="primary" onClick={() => run("session_save", { id, note: note ?? v.note ?? "" }, { say: "Test saved", then: () => { from.reload(); reload(); } })}>{v.saved ? "Update notes" : "Save test"}</button><button className="btn" onClick={() => run("session_delete", { id }, { say: "Test deleted", then: () => { close(); reload(); } })}><Trash2 size={15} />Delete</button></div>
        </div>;
      }}</Loaded>
    </section>
  );
}
