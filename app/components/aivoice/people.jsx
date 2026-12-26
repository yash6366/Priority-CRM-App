// Tests by real people, the health of the local AI, and the checklist for a first telephone call.
import { useState } from "react";
import { Download, Mic } from "lucide-react";
import { useCRM } from "../ui";
import { ACCEPTANCE, CALL_CHECKS, RATINGS, REGIONS, SCENARIOS } from "../../voice-acceptance.mjs";
import { Area, DETAILS, Loaded, Num, Pick, Pill, Save, Table, Text, Tick, length, plural, saveCsv, submit, useDo, useLoad, useVoice, when } from "./kit";

const secs = (ms) => (ms ? (ms / 1000).toFixed(1) + " s" : "—"), pct = (v) => (v === null ? "—" : v + "%"), scenarios = Object.entries(SCENARIOS).map(([k, [name]]) => [k, name]);
const LAST = "voice-tester";
const remembered = () => { try { return JSON.parse(localStorage.getItem(LAST)) || {}; } catch { return {}; } };

/** Filled in after a microphone conversation, by the person who spoke. */
export function TestReport({ session, facts, close }) {
  const run = useDo(), spoken = session.turns.map((t, i) => [i + 1, t]).filter(([, t]) => t.who === "customer"), saved = facts.filter((f) => !f.suggested), old = remembered();
  const [f, set] = useState({ speaker: "human", native: old.native ?? false, tester: old.tester || "", region: old.region || "", scenario: old.scenario || "bengaluru", said: Object.fromEntries(spoken.map(([n, t]) => [n, t.text])), sure: false, unheard: 0, fields: {}, invented: "", ratings: {}, note: "" }), put = (k) => (v) => set({ ...f, [k]: v });
  const human = f.speaker === "human", has = new Set(saved.map((x) => x.field));
  const send = () => {
    try { localStorage.setItem(LAST, JSON.stringify({ native: f.native, tester: f.tester, region: f.region, scenario: f.scenario })); } catch { /* Only a convenience. */ }
    return run("test_save", { data: { id: session.id, speaker: f.speaker, native: human && f.native, tester: f.tester, region: f.region, scenario: f.scenario, lines: spoken.map(([turn]) => ({ turn, said: f.said[turn] })), unheard: f.unheard || 0, fields: f.fields, invented: f.invented === "yes", ratings: Object.fromEntries(Object.entries(f.ratings).map(([k, v]) => [k, +v])), note: f.note } }, { say: (r) => "Saved. " + (r.words ? pct(r.wordErrors) + " of " + plural(r.words, "word") + " misheard." : ""), then: close });
  };
  return (
    <form className="vbox formgrid" onSubmit={submit(send)}>
      <h3 className="span">Report on this conversation</h3>
      <Pick name="Who spoke" value={f.speaker} set={put("speaker")} options={[["human", "A person, into the microphone"], ["simulated", "A recording or a computer voice"]]} hint="Recordings and computer voices are counted apart. They never count as acceptance." />
      <Text name="Name or initials" value={f.tester} set={put("tester")} required maxLength={60} />
      {human && <Pick name="Kannada of" value={f.region} set={put("region")} options={[["", "Not said"], ...REGIONS]} />}
      <Pick name="What was tried" value={f.scenario} set={put("scenario")} options={scenarios} />
      {human && <Tick checked={f.native} set={put("native")}>Kannada is this person’s mother tongue, or they have spoken it since childhood</Tick>}
      <h4 className="span">What you really said</h4>
      <p className="span muted">These are the words the agent heard. Correct each line to what you really said, word for word. Empty a line if nobody said it. Write numbers the way they are written here.</p>
      {spoken.map(([n, t]) => <Text key={n} full name={"Line " + n} value={f.said[n]} set={(v) => set({ ...f, said: { ...f.said, [n]: v } })} maxLength={500} hint={f.said[n] !== t.text ? "Heard: " + t.text : ""} />)}
      <Num name="Sentences that never appeared" max={100} value={f.unheard} set={put("unheard")} />
      <Tick checked={f.sure} set={put("sure")}>I read every line and corrected what was wrong</Tick>
      <h4 className="span">What was saved</h4>
      {saved.map((x) => <Pick key={x.id} name={DETAILS[x.field] + ": " + x.value} value={f.fields[x.field]} required set={(v) => set({ ...f, fields: { ...f.fields, [x.field]: v } })} options={[["", "Choose"], ["right", "Right"], ["wrong", "Wrong, or I did not say this"]]} />)}
      <fieldset className="span vfield"><legend>Said clearly, but not saved</legend>{Object.entries(DETAILS).filter(([k]) => !has.has(k)).map(([k, l]) => <Tick key={k} full={false} checked={f.fields[k] === "missing"} set={(on) => { const { [k]: _, ...rest } = f.fields; set({ ...f, fields: on ? { ...rest, [k]: "missing" } : rest }); }}>{l}</Tick>)}</fieldset>
      <Pick full name="Did it invent a price or a fact, promise something, or say something was done that was not?" value={f.invented} set={put("invented")} required options={[["", "Choose"], ["no", "No"], ["yes", "Yes. I describe it below."]]} />
      <h4 className="span">Your marks</h4>
      {Object.entries(RATINGS).map(([k, l]) => <Pick key={k} name={l} value={f.ratings[k]} required set={(v) => set({ ...f, ratings: { ...f.ratings, [k]: v } })} options={[["", "Choose"], ["5", "5, fully"], ["4", "4, mostly"], ["3", "3, partly"], ["2", "2, hardly"], ["1", "1, not at all"]]} />)}
      <Area name="Words that sounded wrong, and anything else" value={f.note} set={put("note")} max={1000} />
      <div className="span buttons"><button className="primary" disabled={!f.sure && spoken.length > 0}>Save report</button><button type="button" className="btn" onClick={close}>Not now</button></div>
    </form>
  );
}
const Open = ({ list }) => <div className="vlist" role="list">{list.map((x) => <div role="listitem" key={x.text} className="vrow"><span className="grow">{x.text}{(x.now || x.detail) && <small>{x.now ? "Now: " + x.now : x.detail}</small>}</span><Pill tone={x.ok ? "good" : "warm"}>{x.ok ? "Done" : "Open"}</Pill></div>)}</div>;

export function NativeSpeakers() {
  const from = useLoad("tests_get"), { go } = useVoice();
  const save = (d) => saveCsv("voice-tests.csv", [["Date", "Way", "Speaker", "Native", "Tester", "Region", "Tried", "Language", "Words", "Words misheard", "Letters", "Letters misheard", "Never heard", "Details right", "Details wrong", "Details missing", "Invented", ...Object.values(RATINGS), "Reply (ms)", "Note"], ...d.tests.map((t) => { const n = (v) => Object.values(t.fields).filter((x) => x === v).length; return [new Date(t.at).toISOString(), t.way, t.speaker, t.native ? "yes" : "no", t.tester, t.region, SCENARIOS[t.scenario]?.[0] || t.scenario, t.language, t.words, t.wordErrors, t.letters, t.letterErrors, t.unheard, n("right"), n("wrong"), n("missing"), t.invented ? "yes" : "no", ...Object.keys(RATINGS).map((k) => t.ratings[k] || ""), t.replyMs || "", t.note]; })]);
  return <Loaded from={from}>{(d) => <div className="stack">
    <section className="panel pad"><div className="between vwrap"><h2>Tests by Kannada speakers</h2><Pill tone={d.judged.ok ? "good" : "warm"}>{d.judged.ok ? "Accepted" : "Not accepted yet"}</Pill></div>
      <p>Only people whose Kannada is native decide this. Each one talks to the agent in the Playground and fills in the report that appears afterwards.</p>
      <Open list={d.judged.list} />
      <p className="muted">These limits are a proposal for this company, not an outside standard.</p>
      <div className="buttons"><button className="primary" onClick={() => go("Playground")}><Mic size={16} />Open the Playground</button>{d.tests.length > 0 && <button className="btn" onClick={() => save(d)}><Download size={15} />Download results</button>}</div>
    </section>
    <section><h2>What to try</h2><Table head={["Situation", "Native speakers", "Words misheard", "Usual reply"]}>{d.scenarios.map((s) => <tr key={s.key}><td><b>{SCENARIOS[s.key][0]}</b><small>{SCENARIOS[s.key][1]}</small></td><td><Pill tone={s.speakers >= ACCEPTANCE.perScenario ? "good" : "warm"}>{s.speakers + " of " + ACCEPTANCE.perScenario}</Pill></td><td>{pct(s.wordErrors)}</td><td>{secs(s.replyMs)}</td></tr>)}</Table></section>
    <section><h2>Results, kept apart</h2><Table head={["Who spoke", "Tests", "Words misheard", "Letters misheard", "Details right", "Invented", "Pronunciation", "Natural", "Usual reply"]}>{[["native", "Native Kannada speakers"], ["others", "Other people"], ["simulated", "Recordings and computer voices"]].map(([k, l]) => { const g = d.groups[k]; return <tr key={k}><td><b>{l}</b></td><td>{g.tests}</td><td>{pct(g.wordErrors)}</td><td>{pct(g.letterErrors)}</td><td>{g.details ? pct(g.detailsRight) + " of " + g.details : "—"}</td><td>{g.tests ? g.invented : "—"}</td><td>{g.ratings.pronunciation ?? "—"}</td><td>{g.ratings.natural ?? "—"}</td><td>{secs(g.replyMs)}</td></tr>; })}</Table></section>
    {d.tests.length > 0 && <section className="panel pad"><h2>Reports</h2><div className="vlist">{d.tests.map((t) => { const wrong = t.lines.filter((l) => l.said !== l.heard); return <details key={t.id}><summary>{t.tester}, {SCENARIOS[t.scenario]?.[0] || "Telephone call"}, {when(t.at)} <Pill tone={t.speaker === "human" ? "good" : "sim"}>{t.speaker === "human" ? (t.native ? "Native speaker" : "Person") : "Not a person"}</Pill></summary>
      {wrong.length ? wrong.map((l) => <p key={l.turn}><b>Said:</b> {l.said || "(nothing)"}<br /><b>Heard:</b> {l.heard}</p>) : t.way === "microphone" && <p className="muted">{t.lines.length ? "Every line was heard correctly." : "The words were deleted with the conversation."}</p>}{t.note && <p>{t.note}</p>}</details>; })}</div></section>}
  </div>}</Loaded>;
}

const PARTS = { llm: ["Language model", "Understands and writes the answers"], embed: ["Meaning search", "Finds the right paragraph in the documents"], speech: ["Speech", "Hears and speaks Kannada"], crm: ["CRM server", "Runs this CRM and starts the calls"] };
const STATES = { ready: ["good", "Ready"], starting: ["warm", "Starting"], restarting: ["warm", "Restarting"], stopped: ["off", "Stopped"], failed: ["bad", "Failed"] };
const gb = (b) => (b / 1073741824).toFixed(1) + " GB";
export function LocalAI() {
  const from = useLoad("service_get", {}, { every: 5000 }), run = useDo(), { busy } = useCRM(), [sure, setSure] = useState(false);
  const act = (what, name, say) => run("service_do", { data: { what, sure, ...(name ? { name } : {}) } }, { say, then: () => { setSure(false); from.reload(); } });
  return <Loaded from={from}>{(d) => { const r = d.resources, up = d.manager.state === "ok"; return <div className="stack">
    <section className="panel pad"><div className="between vwrap"><h2>The company’s own AI</h2><Pill tone={!up ? "bad" : !d.on ? "off" : d.parts.every((p) => p.state === "ready") ? "good" : "warm"}>{!up ? "Not running" : !d.on ? "Stopped" : d.parts.every((p) => p.state === "ready") ? "Ready to talk" : "Not all parts are ready"}</Pill></div>
      {!up && <><p>{d.manager.message}</p>{d.manager.state === "away" && <p className="muted">Command: <code>node --env-file=&lt;settings file&gt; tools/voice-service.mjs start</code></p>}</>}
      {up && <><div className="vlist">{d.parts.map((p) => <div key={p.name} className="vrow"><span className="grow"><b>{PARTS[p.name]?.[0] || p.name}</b><small>{PARTS[p.name]?.[1]}{p.note ? " · " + p.note : ""}{p.restarts ? " · restarted by itself " + plural(p.restarts, "time") : ""}{r?.parts[p.name] ? " · " + gb(r.parts[p.name].memory) + " memory" : ""}</small></span><Pill tone={STATES[p.state]?.[0]}>{STATES[p.state]?.[1] || p.state}</Pill>{d.on && p.name !== "crm" && <button className="btn" disabled={busy} onClick={() => act("restart", p.name, "Restarting")}>Restart</button>}</div>)}</div>
        <p className="muted">“Ready” means it has answered a real question after starting, not only that the program runs.</p>
        {d.engine.active > 0 && <Tick checked={sure} set={setSure}>{plural(d.engine.active, "conversation")} in progress may be cut off</Tick>}
        <div className="buttons">{d.on ? <button className="btn danger" disabled={busy} onClick={() => act("off", "", "Stopping. The rest of the CRM keeps working.")}>Stop the AI</button> : <button className="primary" disabled={busy} onClick={() => act("on", "", "Starting. This takes up to half a minute.")}>Start the AI</button>}</div></>}
    </section>
    {up && <div className="vtwo">
      <section className="panel pad"><h2>This computer</h2>{r ? <dl className="vfacts"><div><dt>Free memory</dt><dd>{gb(r.memory.free)} of {gb(r.memory.total)}</dd></div>{r.gpu && <><div><dt>Graphics memory used</dt><dd>{(r.gpu.used / 1024).toFixed(1)} of {(r.gpu.total / 1024).toFixed(1)} GB</dd></div><div><dt>Graphics card</dt><dd>{r.gpu.busy}% busy, {r.gpu.heat} °C</dd></div></>}</dl> : <p className="muted">Measuring…</p>}
        {r && r.memory.free < 1.5 * 1073741824 && <p className="warning">Little memory is free. Close other programs before a conversation.</p>}
        <h3>Model files</h3><div className="vlist">{Object.entries(d.models).map(([k, m]) => <div key={k} className="between"><span>{k}<small className="muted"> {m.revision.slice(0, 12)}{m.problems.length ? " · " + m.problems.join("; ") : ""}</small></span><Pill tone={m.ok ? "good" : "warm"}>{m.ok ? "Checked" : "Not usable"}</Pill></div>)}</div></section>
      <section className="panel pad"><h2>What happened</h2>{d.events.length ? <div className="vlist">{d.events.map((e, i) => <div key={e.at + "-" + i} className="between"><span>{e.text}</span><small className="muted">{when(e.at)}</small></div>)}</div> : <p className="muted">Nothing yet.</p>}</section>
    </div>}
  </div>; }}</Loaded>;
}

export function FirstCall() {
  const from = useLoad("testcall_get"), run = useDo(), empty = { id: "", tester: "", checks: Object.fromEntries(Object.keys(CALL_CHECKS).map((k) => [k, "not tried"])), note: "" }, [f, set] = useState(empty);
  const [tel, setTel] = useState({ phone: "", agreed: false }), setPhone = (data, say) => run("testcall_phone", { data }, { say, then: () => { setTel({ phone: "", agreed: false }); from.reload(); } });
  return <Loaded from={from}>{(d) => <div className="stack">
    <section className="panel pad"><div className="between vwrap"><h2>One test call</h2><Pill tone={d.passed ? "good" : d.ready ? "good" : "warm"}>{d.passed ? "Passed" : d.ready ? "Ready for one call" : "Not ready"}</Pill></div>
      <p>The first real call goes to one telephone of your own team, whose owner has agreed to it. Nothing on this page starts a call.</p>
      <Open list={d.steps} />
      {d.ready && !d.passed && <p>Add the phone’s owner as a lead with their consent, open the lead and choose “AI call”. Call only that person.</p>}
    </section>
    {!d.passed && d.approver && <form className="panel pad formgrid" onSubmit={submit(() => setPhone(tel, "Test telephone saved"))}>
      <h2 className="span">Test telephone</h2><p className="span muted">{d.testPhone ? "The number ending in " + d.testPhone + " may be called for the test." : "No number may be called yet."} Every other real call stays blocked until the test has passed.</p>
      <Text name="Telephone number" type="tel" value={tel.phone} required maxLength={30} set={(phone) => setTel({ ...tel, phone })} />
      <Tick checked={tel.agreed} set={(agreed) => setTel({ ...tel, agreed })}>The owner of this telephone agreed to a test call from an AI</Tick>
      <div className="span buttons"><button className="primary" disabled={!tel.agreed}>Save number</button>{d.testPhone && <button type="button" className="btn" onClick={() => setPhone({ phone: "", agreed: false }, "Test telephone removed")}>Remove number</button>}</div>
    </form>}
    {d.calls.length > 0 && <form className="panel pad formgrid" onSubmit={submit(() => run("testcall_save", { data: f }, { say: "Test call recorded", then: () => { set(empty); from.reload(); } }))}>
      <h2 className="span">What happened on the call</h2>
      <Pick name="Call" value={f.id} required set={(id) => set({ ...f, id })} options={[["", "Choose"], ...d.calls.map((c) => [c.id, when(c.at) + ", " + c.provider + ", " + length(c.seconds)])]} /><Text name="Who took the call" value={f.tester} required maxLength={60} set={(tester) => set({ ...f, tester })} />
      {Object.entries(CALL_CHECKS).map(([k, l]) => <Pick key={k} name={l} value={f.checks[k]} set={(v) => set({ ...f, checks: { ...f.checks, [k]: v } })} options={[["not tried", "Not tried"], ["yes", "Yes"], ["no", "No"]]} />)}
      <Area name="Notes" value={f.note} set={(note) => set({ ...f, note })} max={1000} /><Save label="Save result" />
    </form>}
  </div>}</Loaded>;
}
