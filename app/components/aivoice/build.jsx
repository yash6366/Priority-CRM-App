import { useState } from "react";
import { BookOpen, Bot, FileUp, Layers, Globe2, Megaphone, Pause, Play, Plus, Trash2, X } from "lucide-react";
import { useCRM, Modal } from "../ui";
import { AGENT_FIELDS, AGENT_TOOLS, LANGUAGES, OUTCOMES, PERSONAS } from "../../voice-config.mjs";
import { Area, Hours, Loaded, Mode, Num, Pick, Pill, Rupees, Save, Table, Text, Tick, Turns, date, fromLocal, money, plural, submit, toLocal, useDo, useLoad, useVoice, when } from "./kit";

/* ----------------------------------------------------------------- Agents */
export function Agents() {
  const { allowed, focus } = useVoice(), from = useLoad("agents"), run = useDo(), [open, setOpen] = useState(focus?.id || null), [naming, setNaming] = useState(null), [template, setTemplate] = useState("");
  if (open) return <Agent id={open} back={() => { setOpen(null); from.reload(); }} lines={from.data?.lines} />;
  const add = allowed("agentsEdit") && <button className="primary" onClick={() => setNaming("")}><Plus size={17} />New agent</button>;
  return (
    <>
      <Loaded from={from} empty={{ when: (d) => !d.agents.length, title: "No agents yet", sub: "An agent has a script, a knowledge base and rules for when to involve your team.", Icon: Bot, action: add }}>
        {(d) => <div className="stack"><div className="between"><span className="muted">{d.agents.filter((a) => a.status !== "archived").length} of {plural(d.limit, "agent")} used</span>{add}</div><div className="cards">{d.agents.map((a) => <button key={a.id} className="panel pad vcard" onClick={() => setOpen(a.id)}><div className="between"><b>{a.name}</b><Pill value={a.status} />{!a.active && <Pill tone="off">Switched off</Pill>}</div><p>{a.purpose || "No purpose added"}</p><small>{a.languages.join(", ")}</small><small>{plural(a.calls, "call")}{a.latest !== a.published && a.published ? " · unpublished changes" : ""}</small></button>)}</div></div>}
      </Loaded>
      {naming !== null && <Modal title="New agent" close={() => setNaming(null)}><form className="formgrid" onSubmit={submit(() => run(template ? "agent_template" : "agent_save", template ? { template } : { data: { name: naming, config: from.data.template } }, { say: "Draft created", then: (r) => setOpen(r.id) }))}><Pick name="Start from" full value={template} set={setTemplate} options={from.data.templates} />{!template && <Text name="Agent name" full value={naming} set={setNaming} required maxLength={60} placeholder="Asha" />}<Save label="Create draft" close={() => setNaming(null)} /></form></Modal>}
    </>
  );
}
const TABS = ["Profile", "Script", "Languages & voice", "Knowledge", "Actions & limits", "Providers", "Text test", "Versions"];
function Agent({ id, back, lines }) {
  const { allowed, refresh } = useVoice(), from = useLoad("agent_get", { id }), [tab, setTab] = useState("Profile"), [draft, setDraft] = useState(null), run = useDo(), [archiving, setArchiving] = useState(false), edit = allowed("agentsEdit");
  const tabs = TABS.filter((t) => ({ Providers: allowed("settings"), "Text test": allowed("agentsTest"), Script: edit, "Languages & voice": edit, Knowledge: edit, "Actions & limits": edit }[t] ?? true));
  return (
    <Loaded from={from}>
      {(d) => {
        const a = draft || { name: d.agent.name, purpose: d.agent.purpose, config: d.agent.config, knowledge: d.knowledge }, c = a.config, change = (x) => setDraft({ ...a, ...x }), conf = (x) => change({ config: { ...c, ...x } });
        const reload = async () => { setDraft(null); await from.reload(); refresh(); };
        const locked = !edit || d.agent.status === "archived";
        const save = (then) => run("agent_save", { data: { id, rev: d.agent.rev, name: a.name, purpose: a.purpose, config: c, knowledge: a.knowledge } }, { say: "Draft saved", then: then || reload });
        return (
          <div className="stack">
            <div className="between vwrap"><div className="inline"><button className="btn" onClick={() => (draft && !confirm("Leave without saving your changes?") ? null : back())}>All agents</button><b>{d.agent.name}</b><Pill value={d.agent.status} />{d.agent.published && <small className="muted">Version {d.agent.published} is live{d.agent.latest !== d.agent.published ? ", version " + d.agent.latest + " is a draft" : ""}</small>}</div>
              <div className="buttons">{edit && draft && <><button className="btn" onClick={() => setDraft(null)}>Discard</button><button className="primary" onClick={() => save()}>Save draft</button></>}{!draft && allowed("agentsPublish") && d.agent.status === "published" && <button className="btn" onClick={() => run("agent_active", { id, active: !d.agent.active, rev: d.agent.rev }, { say: d.agent.active ? "Agent switched off" : "Agent switched on", then: reload })}>{d.agent.active ? "Switch off" : "Switch on"}</button>}{!draft && allowed("agentsPublish") && d.agent.latest !== d.agent.published && d.agent.status !== "archived" && <button className="primary" onClick={() => run("agent_publish", { id, rev: d.agent.rev }, { say: (r) => "Version " + r.version + " published", then: reload })}>Publish version {d.agent.latest}</button>}</div></div>
            <div className="tabs" role="group" aria-label="Agent sections">{tabs.map((t) => <button key={t} className={t === tab ? "active" : ""} aria-pressed={t === tab} onClick={() => setTab(t)}>{t}</button>)}</div>
            <div className="panel pad">
              {tab === "Profile" && <div className="formgrid">
                <Text name="Agent name" value={a.name} set={(name) => change({ name })} disabled={locked} maxLength={60} />
                <Text name="Purpose" value={a.purpose} set={(purpose) => change({ purpose })} disabled={locked} maxLength={300} placeholder="Qualify website enquiries" />
                {c && edit && <><Text name="Business name" value={c.business.name} set={(name) => conf({ business: { ...c.business, name } })} maxLength={100} /><Text name="How it introduces its role" value={c.role} set={(role) => conf({ role })} maxLength={80} />
                  <Area name="About the business" value={c.business.about} set={(about) => conf({ business: { ...c.business, about } })} /><Area name="Products and services" value={c.business.services} set={(services) => conf({ business: { ...c.business, services } })} /><Area name="Prices" value={c.business.pricing} set={(pricing) => conf({ business: { ...c.business, pricing } })} hint="The agent quotes prices only from here or the knowledge base. Anything else goes to your team." /></>}
                {allowed("agentsEdit") && <div className="buttons span">{!locked && <button className="btn" onClick={() => run("agent_duplicate", { id }, { say: "Copy created", then: back })}>Make a copy</button>}{allowed("agentsPublish") && !locked && (archiving ? <button className="btn danger" onClick={() => run("agent_archive", { id, rev: d.agent.rev }, { say: "Agent archived", then: back })}>Archive and cancel its waiting calls</button> : <button className="btn" onClick={() => setArchiving(true)}>Archive</button>)}</div>}
              </div>}
              {tab === "Script" && c && <Script c={c} conf={conf} />}
              {tab === "Languages & voice" && c && <Languages c={c} conf={conf} lines={lines} />}
              {tab === "Knowledge" && <div className="stack"><p className="muted">Choose what this agent may quote. Documents are information only: they cannot change its rules or give it access.</p>{d.documents.length ? d.documents.map((k) => <Tick key={k.id} checked={a.knowledge.includes(k.id)} disabled={locked} set={(on) => change({ knowledge: on ? [...a.knowledge, k.id] : a.knowledge.filter((x) => x !== k.id) })}>{k.title}</Tick>) : <p>No documents yet. Add them under Knowledge Base.</p>}</div>}
              {tab === "Actions & limits" && c && <Limits c={c} conf={conf} />}
              {tab === "Providers" && <Routing id={id} current={d.routing} reload={from.reload} />}
              {tab === "Text test" && (draft ? <p>Save the draft to test your changes. <button className="btn" onClick={() => save()}>Save draft</button></p> : <TextTest id={id} c={c} />)}
              {tab === "Versions" && <div className="vlist">{d.versions.map((v) => <div key={v.version} className="vrow"><span className="grow"><b>Version {v.version}</b><small>{v.by} · {when(v.at)}{v.publishedAt ? " · published " + when(v.publishedAt) : ""}</small></span><Pill value={v.state} />{allowed("agentsPublish") && v.version !== d.agent.latest && !locked && <button className="btn" onClick={() => run("agent_restore", { id, version: v.version, rev: d.agent.rev }, { say: "Restored as a new draft", then: reload })}>Restore as draft</button>}</div>)}</div>}
            </div>
          </div>
        );
      }}
    </Loaded>
  );
}
const Remove = ({ click, label }) => <button type="button" className="icon" aria-label={label} onClick={click}><X size={17} /></button>;
function Script({ c, conf }) {
  const put = (k, i, x) => conf({ [k]: c[k].map((v, j) => (j === i ? { ...v, ...x } : v)) }), cut = (k, i) => conf({ [k]: c[k].filter((_, j) => j !== i) });
  return (
    <div className="stack">
      <Area name="Instructions" value={c.instructions} set={(instructions) => conf({ instructions })} hint="Used when a language model is connected. The rules below always apply." />
      <h3>Qualification questions</h3>
      {c.questions.map((q, i) => <div key={q.key} className="vitem"><Text name={"Question " + (i + 1)} value={q.text} set={(text) => put("questions", i, { text })} maxLength={300} placeholder="Leave empty to ask what they need, in their language" /><Pick name="Save the answer to" value={q.field} set={(field) => put("questions", i, { field })} options={[["", "Call summary only"], ...AGENT_FIELDS]} /><Tick full={false} checked={q.required} set={(required) => put("questions", i, { required })}>Required</Tick><Remove label={"Remove question " + (i + 1)} click={() => cut("questions", i)} /></div>)}
      <button type="button" className="btn" disabled={c.questions.length >= 12} onClick={() => conf({ questions: [...c.questions, { key: "q" + Date.now(), text: "", field: "", required: false }] })}><Plus size={15} />Add question</button>
      <h3>Objections</h3>
      {c.objections.map((o, i) => <div key={i} className="vitem"><Text name="When they say" value={o.when} set={(v) => put("objections", i, { when: v })} maxLength={120} /><Text name="Reply" value={o.reply} set={(reply) => put("objections", i, { reply })} maxLength={500} /><Remove label={"Remove objection " + (i + 1)} click={() => cut("objections", i)} /></div>)}
      <button type="button" className="btn" disabled={c.objections.length >= 20} onClick={() => conf({ objections: [...c.objections, { when: "", reply: "" }] })}><Plus size={15} />Add objection</button>
      <Area name="Conversation rules, one per line" rows={4} value={c.rules.join("\n")} set={(v) => conf({ rules: v.split("\n").slice(0, 20) })} />
    </div>
  );
}
function Languages({ c, conf, lines }) {
  const { options } = useVoice(), list = c.languages, [shown, setShown] = useState(c.defaultLanguage);
  return (
    <div className="stack">
      <div className="vticks">{LANGUAGES.map((l) => <Tick key={l} full={false} checked={list.includes(l)} set={(on) => { const languages = on ? [...list, l] : list.filter((x) => x !== l); if (languages.length) conf({ languages, defaultLanguage: languages.includes(c.defaultLanguage) ? c.defaultLanguage : languages[0] }); }}>{l}{!options.languages.find((x) => x.name === l)?.tested && <small className="muted"> simulation only</small>}</Tick>)}</div>
      <div className="formgrid"><Pick name="Default language" value={c.defaultLanguage} set={(defaultLanguage) => conf({ defaultLanguage })} options={list} /><Pick name="Edit messages in" value={list.includes(shown) ? shown : list[0]} set={setShown} options={list} />
        {["opening", "closing"].map((k) => <Area key={k} name={k === "opening" ? "Opening message" : "Closing message"} rows={2} max={500} value={c[k][list.includes(shown) ? shown : list[0]] || ""} set={(v) => conf({ [k]: { ...c[k], [list.includes(shown) ? shown : list[0]]: v } })} hint={"Default: " + ((lines?.[list.includes(shown) ? shown : list[0]] || {})[k === "opening" ? "greeting" : "closing"] || "")} />)}
        <Text name="Voice name" value={c.voice.name} set={(name) => conf({ voice: { ...c.voice, name } })} maxLength={80} hint="As named by your speech provider. Empty uses its default." /><Num name="Speaking speed" min={0.5} max={1.5} step="0.05" value={c.voice.speed} set={(speed) => conf({ voice: { ...c.voice, speed } })} /><Text name="Tone" value={c.voice.tone} set={(tone) => conf({ voice: { ...c.voice, tone } })} maxLength={60} />
        <Area name="Business words and place names" rows={2} max={1000} value={c.speech?.terms} set={(terms) => conf({ speech: { expressions: "", ...c.speech, terms } })} hint="Separated by commas. For a name the agent mishears, add how it sounds in Kannada: Gowri Silks = ಗೌರಿ ಸಿಲ್ಕ್ಸ್. The customer’s words are never replaced; the agent asks when it is unsure." /><Area name="Natural expressions" rows={2} max={500} value={c.speech?.expressions} set={(expressions) => conf({ speech: { terms: "", ...c.speech, expressions } })} hint="Short words the agent may use, such as ಸರಿ or ಖಂಡಿತ." /></div>
      <p className="muted">Wording outside English was written for simulation and needs a native speaker’s review before real calls.</p>
    </div>
  );
}
function Limits({ c, conf }) {
  const { options } = useVoice(), flip = (k, v, on) => conf({ [k]: on ? [...c[k], v] : c[k].filter((x) => x !== v) });
  return (
    <div className="stack">
      <h3>What the agent may do</h3><div className="vticks">{AGENT_TOOLS.map(([k, l]) => <Tick key={k} full={false} checked={c.tools.includes(k)} set={(on) => flip("tools", k, on)}>{l}</Tick>)}</div>
      {c.tools.includes("update_lead") && <><h3>Lead fields it may fill in</h3><p className="muted">Only when the field is empty. It never overwrites what your team entered.</p><div className="vticks">{AGENT_FIELDS.map(([k, l]) => <Tick key={k} full={false} checked={c.fields.includes(k)} set={(on) => flip("fields", k, on)}>{l}</Tick>)}</div></>}
      <div className="formgrid">
        <Pick name="Hand over to" value={c.transfer.to} set={(to) => conf({ transfer: { ...c.transfer, to } })} options={[["", "The lead’s owner"], ["me", "Business owner"], ...options.members.map((m) => [m.id, m.name])]} /><Text name="Transfer phone number" value={c.transfer.phone} set={(phone) => conf({ transfer: { ...c.transfer, phone } })} maxLength={20} placeholder="+91…" hint="For providers that support live transfer. Others alert your team." />
        <Num name="Longest call (minutes)" min={1} max={30} value={c.limits.minutes} set={(minutes) => conf({ limits: { ...c.limits, minutes } })} /><Num name="Longest silence (seconds)" min={5} max={60} value={c.limits.silenceSeconds} set={(silenceSeconds) => conf({ limits: { ...c.limits, silenceSeconds } })} /><Num name="Most turns" min={4} max={60} value={c.limits.turns} set={(turns) => conf({ limits: { ...c.limits, turns } })} /><Num name="Appointment length (minutes)" min={10} max={240} value={c.appointment.minutes} set={(minutes) => conf({ appointment: { minutes } })} /><Num name="Retries if unanswered" max={5} value={c.retry.max} set={(max) => conf({ retry: { ...c.retry, max } })} hint="Filled in for new campaigns with this agent." /><Num name="Minutes between tries" min={5} max={1440} value={c.retry.gapMinutes} set={(gapMinutes) => conf({ retry: { ...c.retry, gapMinutes } })} /><Num name="Score that counts as qualified" min={0} max={100} value={c.qualifyScore} set={(qualifyScore) => conf({ qualifyScore })} />
        <Tick checked={c.memory.enabled} set={(enabled) => conf({ memory: { ...c.memory, enabled } })}>Remember answers from earlier real calls with the same customer</Tick>
        <h3 className="span">Working hours</h3><Hours value={c.hours} set={(hours) => conf({ hours })} />
      </div>
    </div>
  );
}
function Routing({ id, current, reload }) {
  const [f, set] = useState({ telephony: current.telephony || "", number: current.number || "", stt: current.stt || "", llm: current.llm || "", tts: current.tts || "", dailySpendMinor: current.dailySpendMinor || 0 }), from = useLoad("workspace_get"), numbers = useLoad("numbers"), run = useDo();
  return <Loaded from={from}>{(d) => <form className="formgrid" onSubmit={submit(() => run("agent_routing", { id, data: f }, { say: "Providers saved", then: reload }))}>{[["telephony", "Calling provider"], ["stt", "Speech recognition"], ["llm", "Language model"], ["tts", "Speech output"]].map(([k, l]) => <Pick key={k} name={l} value={f[k]} set={(v) => set({ ...f, [k]: v, ...(k === "telephony" ? { number: "" } : {}) })} options={[["", "Workspace default"], ...d.providers.filter((p) => p.kind === k).map((p) => [p.id, p.name])]} />)}<Pick name="Caller number" value={f.number} set={(number) => set({ ...f, number })} options={[["", "First authorised number"], ...(numbers.data?.numbers || []).filter((n) => n.provider === f.telephony).map((n) => [n.id, n.number])]} /><Rupees name="AI services, daily limit for this agent" value={f.dailySpendMinor} set={(dailySpendMinor) => set({ ...f, dailySpendMinor })} hint="0 means only the workspace limits apply." /><Save label="Save providers" /></form>}</Loaded>;
}
function TextTest({ id, c }) {
  const { act, go } = useVoice(), { run, busy } = useCRM(), [said, setSaid] = useState([]), [text, setText] = useState(""), [lang, setLang] = useState(c.defaultLanguage), [r, setR] = useState(null), [persona, setPersona] = useState("interested"), [model, setModel] = useState(false);
  const talk = (next) => run(async () => { setR(await act("agent_test", { id, language: lang, said: next, useModel: model })); setSaid(next); setText(""); });
  return (
    <div className="stack">
      <p className="muted">Type what a customer might say, or let a fictional customer talk. Nothing is saved and nothing is dialled. To talk by microphone, use the <button className="link" onClick={() => go("Playground", { agent: id })}>Playground</button>.</p>
      <div className="filters"><Pick name="Language" value={lang} set={(v) => { setLang(v); setR(null); setSaid([]); }} options={c.languages} /><Pick name="Fictional customer" value={persona} set={setPersona} options={PERSONAS.filter(([k]) => k !== "no_answer")} /><button className="btn" disabled={busy} onClick={() => run(async () => { setR(await act("agent_simulate", { id, persona, language: lang })); setSaid([]); })}>Simulate a call</button><Tick full={false} checked={model} set={setModel}>Use the connected language model</Tick></div>
      {r ? <><Turns turns={r.turns} />{r.ended ? <div className="vbox"><div className="between"><h4>Result</h4><Pill value={r.outcome} /></div><p>{r.summary.requirement || "No requirement was stated."}</p><small className="muted">Score {r.score} of 100</small><button className="btn" onClick={() => { setR(null); setSaid([]); }}>Start again</button></div> : <form className="vsay" onSubmit={submit(() => text.trim() && talk([...said, text.trim()]))}><input aria-label="Customer says" value={text} maxLength={1000} onChange={(e) => setText(e.target.value)} placeholder="Customer says…" /><button className="primary" disabled={busy || !text.trim()}>Send</button></form>}</> : <button className="primary" disabled={busy} onClick={() => talk([])}>Start a conversation</button>}
    </div>
  );
}

export function AgentVersions() {
  const { options, allowed, go } = useVoice(), [agent, setAgent] = useState(""), from = useLoad("agent_versions", { filter: { agent } }), run = useDo();
  return <div className="stack"><div className="filters"><Pick name="Agent" value={agent} set={setAgent} options={[["", "All agents"], ...options.agents.map((a) => [a.id, a.name])]} /></div><Loaded from={from} empty={{ when: (d) => !d.versions.length, title: "No versions yet", sub: "Every published change to an agent is kept here.", Icon: Layers }}>{(d) => <Table head={["Agent", "Version", "State", "Changed", "Published", "Calls", ""]}>{d.versions.map((v) => <tr key={v.agent + v.version}><td><button className="vplain" onClick={() => go("Agent Builder", { id: v.agent })}><b>{v.agentName}</b></button></td><td>{v.version}</td><td><Pill value={v.state} /></td><td>{when(v.at)}<small>{v.by}</small></td><td>{v.publishedAt ? when(v.publishedAt) : "Never"}</td><td>{v.calls}</td><td>{allowed("agentsPublish") && !v.latest && !v.archived && <button className="btn" onClick={() => run("agent_restore", { id: v.agent, version: v.version, rev: v.rev }, { say: "Restored as a new draft", then: from.reload })}>Restore as draft</button>}</td></tr>)}</Table>}</Loaded></div>;
}

/* -------------------------------------------------------------- Knowledge */
const KINDS = { text: "Text", faq: "Questions and answers", pdf: "PDF", docx: "Word", website: "Website", catalogue: "Product catalogue", service: "Service description", policy: "Policy", script: "Sales script", pricing: "Prices" };
export function Knowledge() {
  const from = useLoad("knowledge"), [open, setOpen] = useState(null), { options, act } = useVoice(), run = useDo(), [q, setQ] = useState({ agent: options.agents[0]?.id || "", text: "" }), [found, setFound] = useState(null), ctx = useCRM();
  return (
    <div className="stack">
      <div className="buttons"><button className="primary" onClick={() => setOpen({ type: "text" })}><Plus size={16} />Add text</button><button className="btn" onClick={() => setOpen({ type: "file" })}><FileUp size={16} />Upload file</button><button className="btn" onClick={() => setOpen({ type: "web" })} disabled={!options.external} title={options.external ? "" : "External services are switched off for this installation"}><Globe2 size={16} />Import web page</button>{from.data?.embedding && <button className="btn" onClick={() => run("knowledge_reindex", {}, { say: (r) => (r.indexed ? plural(r.indexed, "passage") + " prepared" : "Everything is up to date"), then: from.reload })}>Prepare search by meaning</button>}</div>
      <p className="muted">{from.data?.embedding ? "Search uses meaning, through " + from.data.embedding + ", and falls back to matching words." : "Search matches words, including common English words written in Kannada. A knowledge search connection adds search by meaning."}</p>
      <Loaded from={from} empty={{ when: (d) => !d.documents.length, title: "No documents", sub: "Add price lists, FAQs, policies and scripts. Agents quote them and name the source.", Icon: BookOpen }}>
        {(d) => <Table head={["Document", "Type", "Used by", "Passages", "Updated", ""]}>{d.documents.map((k) => <tr key={k.id}><td><button className="vplain" onClick={() => setOpen({ type: "text", id: k.id })}><b>{k.title}</b>{k.source && <small>{k.source}</small>}</button></td><td>{KINDS[k.kind]}</td><td>{plural(k.agents, "agent")}</td><td>{k.passages}{d.embedding && <small>{k.indexed} prepared</small>}</td><td>{date(k.updatedAt)}{k.due && <Pill tone="warm">Review due</Pill>}</td><td><button className="icon" aria-label={"Delete " + k.title} onClick={() => setOpen({ type: "delete", ...k })}><Trash2 size={16} /></button></td></tr>)}</Table>}
      </Loaded>
      {options.agents.length > 0 && <section className="panel pad"><h2>Check an answer</h2><form className="vsay" onSubmit={submit(() => ctx.run(async () => setFound(await act("knowledge_search", { id: q.agent, query: q.text }))))}><select aria-label="Agent" value={q.agent} onChange={(e) => setQ({ ...q, agent: e.target.value })}>{options.agents.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select><input aria-label="Question" value={q.text} onChange={(e) => setQ({ ...q, text: e.target.value })} placeholder="What would a customer ask?" /><button className="btn" disabled={!q.text.trim()}>Search</button></form>{found && (found.results.length ? <div className="vlist"><small className="muted">Found by {{ meaning: "meaning", model: "your own language model" }[found.method] || "matching words"}.</small>{found.results.map((f, i) => <div key={i} className="vbox"><b>{f.title}</b><p>{f.body}</p></div>)}</div> : <p className="muted">Nothing matches. The agent would pass this question to your team.</p>)}</section>}
      {open?.type === "text" && <Doc id={open.id} close={() => { setOpen(null); from.reload(); }} />}
      {open?.type === "file" && <FileDoc close={() => { setOpen(null); from.reload(); }} />}
      {open?.type === "web" && <WebDoc close={() => { setOpen(null); from.reload(); }} />}
      {open?.type === "delete" && <Modal title="Delete document" close={() => setOpen(null)}><p>Delete “{open.title}”? {open.agents ? plural(open.agents, "agent") + " will stop using it immediately. " : ""}This cannot be undone.</p><div className="footer"><button className="btn" onClick={() => setOpen(null)}>Keep it</button><button className="btn danger" onClick={() => run("knowledge_delete", { id: open.id, rev: open.rev }, { say: "Document deleted", then: () => { setOpen(null); from.reload(); } })}>Delete</button></div></Modal>}
    </div>
  );
}
function Doc({ id, close }) {
  const from = useLoad("knowledge_get", { id }, { skip: !id }), run = useDo();
  return <Modal title={id ? "Edit document" : "Add text"} wide close={close}>{id ? <Loaded from={from}>{(d) => <><DocForm first={d.document} close={close} />{d.versions.length > 0 && <details><summary>Earlier versions</summary><div className="vlist">{d.versions.map((v) => <div key={v.rev} className="vrow"><span className="grow">{v.title}<small>Replaced {when(v.at)} by {v.by} · {v.size} characters</small></span><button className="btn" onClick={() => run("knowledge_restore", { id, version: v.rev, rev: d.document.rev }, { say: "Earlier version restored", then: close })}>Restore</button></div>)}</div></details>}</>}</Loaded> : <DocForm first={{ title: "", kind: "text", content: "" }} close={close} />}</Modal>;
}
function DocForm({ first, close }) {
  const [f, set] = useState(first), run = useDo(), { options } = useVoice(), [agents, setAgents] = useState([]);
  return <form className="formgrid" onSubmit={submit(() => run("knowledge_save", { data: { id: f.id, rev: f.rev, title: f.title, kind: f.kind, source: f.source || "", content: f.content, reviewAt: f.reviewAt || null, ...(f.id ? {} : { agents }) } }, { say: "Document saved", then: close }))}><Text name="Title" value={f.title} set={(title) => set({ ...f, title })} required maxLength={150} /><Pick name="Type" value={f.kind} set={(kind) => set({ ...f, kind })} options={Object.entries(KINDS)} /><Area name="Content" rows={12} max={200000} value={f.content} set={(content) => set({ ...f, content })} hint="Separate topics with an empty line. The agent quotes one paragraph at a time." /><Text name="Check again on (optional)" type="date" value={f.reviewAt ? toLocal(f.reviewAt).slice(0, 10) : ""} set={(v) => set({ ...f, reviewAt: v ? fromLocal(v + "T00:00") : null })} hint="Useful for prices and offers that go out of date." />{!f.id && options.agents.map((a) => <Tick key={a.id} checked={agents.includes(a.id)} set={(on) => setAgents(on ? [...agents, a.id] : agents.filter((x) => x !== a.id))}>Use with {a.name}</Tick>)}<Save close={close} disabled={f.content.trim().length < 10} /></form>;
}
function FileDoc({ close }) {
  const [file, setFile] = useState(null), { workspace } = useVoice(), { run, notify, user } = useCRM();
  return <Modal title="Upload file" close={close}><form className="formgrid" onSubmit={submit(() => run(async () => { const r = await fetch("/api/aivoice?" + new URLSearchParams({ action: "knowledge_file", name: file.name.slice(-150), ...(user.owner ? { workspace } : {}) }), { method: "POST", headers: { "Content-Type": "application/octet-stream", "X-Priority": "1" }, body: file }); if (!r.ok) throw Error((await r.json()).error); notify("Document added. Choose which agents use it."); close(); }))}><label className="field span">PDF, Word (.docx), TXT, MD or CSV, up to 4 MB<input type="file" accept=".pdf,.docx,.txt,.md,.csv" required onChange={(e) => setFile(e.target.files[0])} /></label><small className="span muted">Scanned pages have no text to read. Check the imported text before an agent uses it.</small><Save label="Upload" close={close} disabled={!file} /></form></Modal>;
}
function WebDoc({ close }) {
  const [url, setUrl] = useState(""), run = useDo();
  return <Modal title="Import web page" close={close}><form className="formgrid" onSubmit={submit(() => run("knowledge_website", { url }, { say: "Page imported", then: close }))}><Text name="Page address" full type="url" value={url} set={setUrl} required placeholder="https://" /><small className="span muted">Imports the text of this one page. It does not update by itself.</small><Save label="Import" close={close} /></form></Modal>;
}

/* -------------------------------------------------------------- Campaigns */
export function Campaigns() {
  const { allowed, focus, options } = useVoice(), from = useLoad("campaigns", {}, { every: 15000 }), [open, setOpen] = useState(focus?.id || null), [form, setForm] = useState(null);
  if (open) return <Campaign id={open} back={() => { setOpen(null); from.reload(); }} />;
  const add = allowed("campaigns") && <button className="primary" onClick={() => setForm({})} disabled={!options.agents.length}><Plus size={17} />New campaign</button>;
  return <><Loaded from={from} empty={{ when: (d) => !d.campaigns.length, title: "No campaigns", sub: options.agents.length ? "Start with a simulation using fictional leads." : "Create an agent first.", Icon: Megaphone, action: add }}>{(d) => <div className="stack"><div className="buttons">{add}</div><Table head={["Campaign", "Agent", "Type", "Status", "Progress", "Spent"]}>{d.campaigns.map((c) => <tr key={c.id} className="click" onClick={() => setOpen(c.id)}><td><button className="vplain"><b>{c.name}</b>{c.stopReason && <small>{c.stopReason}</small>}</button></td><td>{c.agentName}</td><td><Mode mode={c.mode} /></td><td><Pill value={c.status} /></td><td>{c.finished} of {c.leads}</td><td>{c.mode === "live" ? money(c.spentMinor) : "—"}</td></tr>)}</Table></div>}</Loaded>{form && <CampaignForm close={(id) => { setForm(null); if (id) setOpen(id); }} />}</>;
}
function CampaignForm({ row, close }) {
  const { options, allowed } = useVoice(), run = useDo(), { studioConfig, company } = useCRM(), numbers = useLoad("numbers", {}, { skip: !allowed("settings") });
  const [f, set] = useState(row ? { name: row.name, agent: row.agent, mode: row.mode, provider: row.provider || "", number: row.number || "", spendLimitMinor: row.spendLimitMinor, config: row.config } : { name: "", agent: options.agents[0].id, mode: "simulation", provider: "", number: "", spendLimitMinor: 0, config: { source: "", startAt: null, endAt: null, timezone: "Asia/Kolkata", hours: { days: [1, 2, 3, 4, 5, 6], from: "10:00", to: "18:00" }, retries: options.agents[0].retry.max, gapMinutes: options.agents[0].retry.gapMinutes, dailyLimit: 100, concurrent: 1, maxMinutes: 5, autoEnrol: false, filter: { channel: "", service: "", stage: "" } } });
  const c = f.config, conf = (x) => set({ ...f, config: { ...c, ...x } });
  return (
    <Modal title={row ? "Edit campaign" : "New campaign"} wide close={() => close()}>
      <form className="formgrid" onSubmit={submit(() => run("campaign_save", { data: { ...f, id: row?.id, rev: row?.rev } }, { say: "Campaign saved", then: (r) => close(r.id) }))}>
        <Text name="Name" value={f.name} set={(name) => set({ ...f, name })} required maxLength={100} /><Pick name="Agent" value={f.agent} set={(agent) => { const r = options.agents.find((a) => a.id === agent).retry; set({ ...f, agent, config: { ...c, retries: r.max, gapMinutes: r.gapMinutes } }); }} options={options.agents.map((a) => [a.id, a.name + (a.status === "published" ? "" : " (not published)")])} />
        <Pick name="Type" value={f.mode} set={(mode) => set({ ...f, mode })} disabled={!!row} options={[["simulation", "Simulation, nothing is dialled"], ["live", "Real calls"]]} hint={f.mode === "live" && !options.live ? "You can plan it now. It cannot start until real calls are approved." : ""} />
        {f.mode === "live" && <><Rupees name="Spending limit" value={f.spendLimitMinor} set={(spendLimitMinor) => set({ ...f, spendLimitMinor })} hint="The campaign pauses before a call that could pass this." />{allowed("settings") && <><Pick name="Calling provider" value={f.provider} set={(provider) => set({ ...f, provider, number: "" })} options={[["", "Agent or workspace default"], ...(numbers.data?.providers || []).map((p) => [p.id, p.name])]} /><Pick name="Caller number" value={f.number} set={(number) => set({ ...f, number })} options={[["", "First authorised number"], ...(numbers.data?.numbers || []).filter((n) => n.provider === f.provider).map((n) => [n.id, n.number])]} /></>}</>}
        <Text name="Start (optional)" type="datetime-local" value={toLocal(c.startAt)} set={(v) => conf({ startAt: fromLocal(v) })} /><Text name="End (optional)" type="datetime-local" value={toLocal(c.endAt)} set={(v) => conf({ endAt: fromLocal(v) })} />
        <h3 className="span">Calling hours</h3><Hours value={c.hours} set={(h) => conf({ hours: h })} /><Pick name="Time zone" value={c.timezone} set={(timezone) => conf({ timezone })} options={["Asia/Kolkata", "Asia/Dubai", "Asia/Singapore", "Europe/London", "America/New_York"]} /><small className="span muted">Real calls also stay within 10:00 to 21:00 and the agent’s own hours.</small>
        <Num name="Retries if unanswered" max={5} value={c.retries} set={(retries) => conf({ retries })} /><Num name="Minutes between tries" min={5} max={1440} value={c.gapMinutes} set={(gapMinutes) => conf({ gapMinutes })} /><Num name="Calls per day" min={1} max={5000} value={c.dailyLimit} set={(dailyLimit) => conf({ dailyLimit })} /><Num name="Calls at once" min={1} max={50} value={c.concurrent} set={(concurrent) => conf({ concurrent })} /><Num name="Longest call (minutes)" min={1} max={30} value={c.maxMinutes} set={(maxMinutes) => conf({ maxMinutes })} />
        <Tick checked={c.autoEnrol} set={(autoEnrol) => conf({ autoEnrol })}>Add matching new leads automatically while it runs</Tick>
        {c.autoEnrol && <><Pick name="Channel" value={c.filter.channel} set={(channel) => conf({ filter: { ...c.filter, channel } })} options={[["", "Any channel"], "WhatsApp", "Instagram", "Facebook", "Other"]} /><Pick name="Service" value={c.filter.service} set={(service) => conf({ filter: { ...c.filter, service } })} options={[["", "Any service"], ...(company.services || [])]} /><Pick name="Stage" value={c.filter.stage} set={(stage) => conf({ filter: { ...c.filter, stage } })} options={[["", "Any stage"], ...studioConfig.pipelines[0].stages.map((s) => s.name)]} /></>}
        <Save close={() => close()} />
      </form>
    </Modal>
  );
}
const QUEUE = { queued: "Waiting", leased: "Starting", dialing: "Calling", suspended: "On hold", check: "Check", done: "Finished", cancelled: "Cancelled", failed: "Failed" };
function Campaign({ id, back }) {
  const { allowed, go } = useVoice(), from = useLoad("campaign_get", { id }, { every: 10000 }), run = useDo(), [dialog, setDialog] = useState(""), manage = allowed("campaigns");
  const act = (c, what, say) => run("campaign_action", { id, do: what, rev: c.rev }, { sync: c.mode === "simulation", say, then: from.reload });
  return (
    <Loaded from={from}>
      {({ campaign: c, leads, outcomes }) => (
        <div className="stack">
          <div className="between vwrap"><div className="inline"><button className="btn" onClick={back}>All campaigns</button><b>{c.name}</b><Mode mode={c.mode} /><Pill value={c.status} /></div>
            {manage && <div className="buttons">
              {["draft", "paused"].includes(c.status) && <button className="btn" onClick={() => setDialog("edit")}>Edit</button>}
              {c.status === "draft" && <button className="primary" onClick={() => (c.mode === "live" ? setDialog("start") : act(c, "start", "Simulation started"))}><Play size={15} />Start</button>}
              {c.status === "paused" && <button className="primary" onClick={() => (c.mode === "live" ? setDialog("start") : act(c, "resume", "Resumed"))}><Play size={15} />Resume</button>}
              {c.status === "running" && c.mode === "simulation" && c.finished < c.leads && <button className="primary" onClick={() => run("campaign_run", { id }, { sync: true, say: (r) => plural(r.processed, "simulated call") + " finished", then: from.reload })}>Run waiting calls</button>}
              {c.status === "running" && <button className="btn" onClick={() => act(c, "pause", "Paused. Calls in progress finish normally.")}><Pause size={15} />Pause</button>}
              {["draft", "running", "paused"].includes(c.status) && <button className="btn danger" onClick={() => setDialog("cancel")}>Cancel campaign</button>}
            </div>}</div>
          {c.stopReason && <div className="warning">{c.stopReason}</div>}
          {c.needsCheck > 0 && <div className="warning">{plural(c.needsCheck, "call")} must be checked with the provider.<button className="btn" onClick={() => go("Live Calls")}>Open</button></div>}
          <dl className="vfigures panel pad">{[["Leads", c.leads], ["Finished", c.finished], ["Calls", c.calls], ["Agent", c.agentName], ...(c.mode === "live" ? [["Spent", money(c.spentMinor) + " of " + money(c.spendLimitMinor)]] : c.simulatedClock ? [["Simulated time", when(c.simulatedClock)]] : [])].map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
          {Object.keys(outcomes).length > 0 && <div className="vticks">{Object.entries(outcomes).sort((a, b) => b[1] - a[1]).map(([k, n]) => <span key={k} className="inline"><Pill value={k}>{(OUTCOMES[k] || (k === "duplicate" ? "Already queued" : k)) + ": " + n}</Pill></span>)}</div>}
          {manage && !["cancelled", "completed"].includes(c.status) && <div className="buttons"><button className="btn" onClick={() => setDialog("leads")}><Plus size={15} />Add leads</button>{c.mode === "simulation" && <button className="btn" onClick={() => run("campaign_demo", { id }, { sync: true, say: (r) => plural(r.added, "fictional lead") + " added", then: from.reload })}>Add six fictional leads</button>}</div>}
          {leads.length > 0 && <Table head={["Lead", "Status", "Outcome", "Tries", "Note"]}>{leads.map((l) => <tr key={l.lead}><td><b>{l.name}</b></td><td>{QUEUE[l.queueState] || "Skipped"}</td><td><Pill value={l.outcome}>{l.outcome === "duplicate" ? "Already queued" : undefined}</Pill></td><td>{l.attempts}</td><td className="vnote">{l.queueState === "queued" && !l.reason ? "Due " + when(l.runAt) : l.reason}</td></tr>)}</Table>}
          {dialog === "edit" && <CampaignForm row={c} close={() => { setDialog(""); from.reload(); }} />}
          {dialog === "leads" && <PickLeads id={id} filter={c.config.filter} close={() => { setDialog(""); from.reload(); }} />}
          {dialog === "start" && <StartLive c={c} close={() => { setDialog(""); from.reload(); }} />}
          {dialog === "cancel" && <Modal title="Cancel campaign" close={() => setDialog("")}><p>Waiting calls are cancelled and the campaign cannot be restarted. Finished calls stay in the history.</p><div className="footer"><button className="btn" onClick={() => setDialog("")}>Keep it</button><button className="btn danger" onClick={() => run("campaign_action", { id, do: "cancel", rev: c.rev }, { say: "Campaign cancelled", then: () => { setDialog(""); from.reload(); } })}>Cancel campaign</button></div></Modal>}
        </div>
      )}
    </Loaded>
  );
}
function StartLive({ c, close }) {
  const from = useLoad("campaign_check", { id: c.id }), run = useDo(), [typed, setTyped] = useState("");
  return <Modal title="Start real calls" close={close}><Loaded from={from}>{(d) => d.blocks.length ? <><p>This campaign cannot start yet:</p><ul className="vchecks">{d.blocks.map((b) => <li key={b}>{b}</li>)}</ul></> : <form className="formgrid" onSubmit={submit(() => run("campaign_action", { id: c.id, do: c.status === "paused" ? "resume" : "start", rev: c.rev, confirm: typed }, { say: "Campaign started", then: close }))}><p className="span">{plural(d.leads, "person", "people")} will be called on their real phones. At most {money(d.estimateMinor)} for one try each, up to {money(d.perCallMinor)} a call. The limit for this campaign is {money(d.spendLimitMinor)}.</p><Text name="Type START REAL CALLS to confirm" full value={typed} set={setTyped} autoComplete="off" /><Save label="Start calling" close={close} disabled={typed !== "START REAL CALLS"} /></form>}</Loaded></Modal>;
}
function PickLeads({ id, filter, close }) {
  const { company, studioConfig } = useCRM(), [f, set] = useState({ channel: "", service: "", stage: "", search: "", ...filter }), from = useLoad("campaign_leads", { id, filter: f }), [chosen, setChosen] = useState([]), run = useDo();
  return (
    <Modal title="Add leads" wide close={close}>
      <div className="stack">
        <div className="formgrid"><Text name="Search" value={f.search} set={(search) => set({ ...f, search })} /><Pick name="Service" value={f.service} set={(service) => set({ ...f, service })} options={[["", "Any service"], ...(company.services || [])]} /><Pick name="Stage" value={f.stage} set={(stage) => set({ ...f, stage })} options={[["", "Any stage"], ...studioConfig.pipelines[0].stages.map((s) => s.name)]} /><Pick name="Channel" value={f.channel} set={(channel) => set({ ...f, channel })} options={[["", "Any channel"], "WhatsApp", "Instagram", "Facebook", "Other"]} /></div>
        <Loaded from={from}>{(d) => { const ok = d.leads.filter((l) => l.eligible); return <><div className="between"><span className="muted">{ok.length} of {d.leads.length} can be called{d.total > d.leads.length ? " (first 200 shown)" : ""}</span><button className="btn" disabled={!ok.length} onClick={() => setChosen(chosen.length === ok.length ? [] : ok.map((l) => l.id))}>{chosen.length === ok.length && ok.length ? "Clear" : "Select all eligible"}</button></div><div className="vlist vtall">{d.leads.map((l) => <label key={l.id} className="vrow"><input type="checkbox" disabled={!l.eligible} checked={chosen.includes(l.id)} onChange={(e) => setChosen(e.target.checked ? [...chosen, l.id] : chosen.filter((x) => x !== l.id))} /><span className="grow"><b>{l.name}</b><small>{l.eligible ? l.service + " · " + l.stage : l.reason}</small></span></label>)}</div></>; }}</Loaded>
        <div className="footer"><button className="btn" onClick={close}>Cancel</button><button className="primary" disabled={!chosen.length} onClick={() => run("campaign_add", { id, leads: chosen }, { say: (r) => plural(r.added, "lead") + " added", then: close })}>Add {plural(chosen.length, "lead")}</button></div>
      </div>
    </Modal>
  );
}
