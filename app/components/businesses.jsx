// Super Admin: all businesses, their admins and their figures side by side.
import { useMemo, useState } from "react";
import { Building2, Copy, Plus } from "lucide-react";
import { ENQUIRY_SOURCES } from "../lead-lifecycle.mjs";
import { Modal, Page, useCRM } from "./ui";
import { auth } from "../auth";
import { uid } from "../crm-utils.mjs";
import { Area, Loaded, Pick, Pill, Save, Table, Text, Tick, Voice, money, plural, submit, useDo, useLoad } from "./aivoice/kit";

const lines = (s) => [...new Set(s.split(/[\n,]/).map((v) => v.trim()).filter(Boolean))];
export const rate = (v) => (v === null || v === undefined ? "—" : v + "%");

export default function Businesses() {
  const { api } = useCRM();
  const value = useMemo(() => ({ act: (action, x = {}) => api(action === "report" ? { op: "leads", action, ...x } : { op: "businesses", action, ...x }) }), [api]);
  return <Voice.Provider value={value}><List /></Voice.Provider>;
}
function List() {
  const from = useLoad("list"), run = useDo(), { switchBusiness, business, refreshUser } = useCRM(), [edit, setEdit] = useState(null), [stop, setStop] = useState(null), [person, setPerson] = useState(null), [days, setDays] = useState("30");
  const done = () => { setEdit(null); setStop(null); from.reload(); refreshUser(); };
  const status = (b, to) => run("update", { id: b.id, rev: b.rev, data: { status: to } }, { say: to === "active" ? b.name + " is active" : b.name + " is deactivated", then: done });
  return (
    <>
      <Page title="Businesses" hint="Each business has its own team, leads, agents, documents, channels and reports.">
        <button className="primary" onClick={() => setEdit({ name: "", services: "", aivoice: true, copy: true })}><Plus size={16} />New business</button>
      </Page>
      <Loaded from={from}>{(d) => (
        <div className="aivoice stack">
          <div className="cards">
            {d.businesses.map((b) => (
              <section key={b.id} className="panel pad vcard" aria-label={b.name}>
                <div className="between"><b><Building2 size={16} /> {b.name}</b><Pill tone={b.status === "active" ? "good" : "bad"}>{b.status === "active" ? "Active" : "Deactivated"}</Pill></div>
                <small>{plural(b.leads, "lead")} · {plural(b.people, "person", "people")} with access · {plural(b.agents, "AI agent")}</small>
                {b.admins.map((a) => <div key={a.id} className="between"><span><b>{a.name}</b><br /><small>Business Admin · {a.email}</small></span><button className="btn" onClick={() => setPerson({ business: b, id: a.id, name: a.name, email: a.email })}>Sign-in code</button></div>)}
                {!b.admins.length && <small>No Business Admin yet. You manage it yourself.</small>}
                {b.waiting > 0 && <Pill tone="warm">{plural(b.waiting, "qualified customer")} waiting for a person</Pill>}
                <div className="buttons">
                  <button className="btn" disabled={b.id === business} onClick={() => switchBusiness(b.id)}>{b.id === business ? "Open now" : "Open"}</button>
                  <button className="btn" onClick={() => setEdit({ id: b.id, rev: b.rev, name: b.name })}>Rename</button>
                  {b.status === "active" && <button className="btn" onClick={() => setPerson({ business: b, name: "", email: "" })}>Appoint admin</button>}
                  {b.id !== "main" && (b.status === "active" ? <button className="btn" onClick={() => setStop(b)}>Deactivate</button> : <button className="btn" onClick={() => status(b, "active")}>Activate</button>)}
                </div>
              </section>
            ))}
          </div>
          <div className="between"><h2>All businesses together</h2><Pick name="Period" value={days} set={setDays} options={[["7", "7 days"], ["30", "30 days"], ["90", "90 days"], ["365", "One year"]]} /></div>
          <Compare days={Number(days)} />
        </div>
      )}</Loaded>
      {person && <Admin person={person} close={() => { setPerson(null); from.reload(); }} />}
      {stop && <Modal title={"Deactivate " + stop.name + "?"} close={() => setStop(null)}><p>Its people can no longer open it, and waiting AI calls stop. Nothing is deleted. You can activate it again at any time.</p><div className="footer"><button className="btn" onClick={() => setStop(null)}>Cancel</button><button className="btn danger" onClick={() => status(stop, "suspended")}>Deactivate</button></div></Modal>}
      {edit && (
        <Modal title={edit.id ? "Rename business" : "New business"} close={() => setEdit(null)}>
          <form className="formgrid" onSubmit={submit(() => edit.id
            ? run("update", { id: edit.id, rev: edit.rev, data: { name: edit.name } }, { say: "Business saved", then: done })
            : run("create", { data: { name: edit.name, services: lines(edit.services), aivoice: edit.aivoice, ...(edit.copy ? { copyFrom: "main" } : {}) } }, { say: edit.name + " is ready", then: (r) => { done(); setPerson({ business: { id: r.id, name: edit.name }, name: "", email: "" }); } }))}>
            <Text name="Business name" full value={edit.name} set={(name) => setEdit({ ...edit, name })} required minLength={2} maxLength={80} />
            {!edit.id && <>
              <Area name="Products or services" value={edit.services} set={(services) => setEdit({ ...edit, services })} hint="One per line." />
              <Tick checked={edit.copy} set={(copy) => setEdit({ ...edit, copy })}>Start with the pipeline, fields and roles of the first business</Tick>
              <Tick checked={edit.aivoice} set={(aivoice) => setEdit({ ...edit, aivoice })}>Switch on AI Voice (simulation only until real calls are approved)</Tick>
              <small className="span muted">Leads, people, documents, prices, rules and passwords are never copied.</small>
            </>}
            <Save label={edit.id ? "Save" : "Create business"} close={() => setEdit(null)} disabled={!edit.id && !lines(edit.services).length} />
          </form>
        </Modal>
      )}
    </>
  );
}
/** Makes somebody the admin of a business, or gives an admin a new code. The code sets the password, so only its owner should see it. */
function Admin({ person, close }) {
  const { api, run, busy, notify } = useCRM(), [f, set] = useState(person), [id] = useState(person.id || uid()), [code, setCode] = useState("");
  const go = () => run(async () => {
    if (!f.id) {
      await api({ op: "save", business: person.business.id, data: { id, kind: "member", name: f.name.trim(), email: f.email.trim(), role: "Business Admin", enabled: true } });
      set({ ...f, id });
    }
    setCode((await auth("issue", { id })).code);
  });
  return (
    <Modal title={(f.id ? f.name : "Appoint Business Admin") + " · " + person.business.name} close={close}>
      {code ? (
        <div className="stack">
          <p>Give this code to <b>{f.name}</b> privately. On the web or in the phone app they choose “invitation or recovery code” and set their own password.</p>
          <input readOnly aria-label="One-time code" value={code} onFocus={(e) => e.target.select()} />
          <small className="muted">It works once and for 30 minutes. Earlier sign-ins of this person end when it is used.</small>
          <div className="footer"><button className="btn" onClick={() => navigator.clipboard.writeText(code).then(() => notify("Code copied"), () => notify("Select the code and copy it"))}><Copy size={16} />Copy code</button><button className="primary" onClick={close}>Done</button></div>
        </div>
      ) : f.id ? (
        <div className="stack"><p>A new code lets {f.name} set a new password. Their earlier sign-ins end when they use it.</p><div className="footer"><button className="btn" onClick={close}>Cancel</button><button className="primary" disabled={busy} onClick={go}>Create sign-in code</button></div></div>
      ) : (
        <form className="formgrid" onSubmit={submit(go)}>
          <Text name="Name" value={f.name} set={(name) => set({ ...f, name })} required maxLength={100} />
          <Text name="Email" type="email" value={f.email} set={(email) => set({ ...f, email })} required maxLength={120} />
          <small className="span muted">They manage only {person.business.name}: its employees, what each of them may use, its customers and settings. They cannot see other businesses or appoint admins.</small>
          <Save label="Appoint and create code" close={close} />
        </form>
      )}
    </Modal>
  );
}
function Compare({ days }) {
  // The start of the period only moves when another period is chosen.
  const start = useMemo(() => Date.now() - days * 86400000, [days]), from = useLoad("report", { all: true, from: start });
  return (
    <Loaded from={from}>{({ businesses, total }) => (
      <>
        <Table head={["Business", "New leads", "Real AI calls", "Qualified", "Handed over", "Waiting", "Follow-ups done", "Won", "Simulated"]}>
          {businesses.map((b) => <tr key={b.id}><td><b>{b.name}</b><small>{b.sources.slice(0, 2).map((s) => (ENQUIRY_SOURCES[s.source] || s.source) + " " + s.enquiries).join(", ")}</small></td><td>{b.leads}</td><td>{b.ai.calls}</td><td>{b.ai.qualified}<small>{rate(b.ai.qualificationRate)}</small></td><td>{b.handovers.all}</td><td>{b.handovers.unassigned}</td><td>{b.tasks.done} of {b.tasks.all}</td><td>{b.converted}<small>{rate(b.conversionRate)}</small></td><td>{b.simulation.calls}</td></tr>)}
          <tr><td><b>Together</b></td><td>{total.leads}</td><td>{total.aiCalls}</td><td>{total.qualified}<small>{rate(total.qualificationRate)}</small></td><td>{total.handovers}</td><td>{total.unassigned}</td><td>{total.tasksDone} of {total.tasks}</td><td>{total.converted}<small>{rate(total.conversionRate)}</small></td><td>{total.simulated}</td></tr>
        </Table>
        <small className="muted">Counted from saved records. Simulated calls stand apart and are in no rate. Measured AI cost: {money(total.costMinor)}.</small>
      </>
    )}</Loaded>
  );
}
