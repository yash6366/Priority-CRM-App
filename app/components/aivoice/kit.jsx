import { Component, createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { useCRM, Field, Empty } from "../ui";
import { CALL_STATUS, OUTCOMES } from "../../voice-config.mjs";

/** A fault in AI Voice must not take the rest of the CRM off the screen. */
export class Guard extends Component {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? <div role="alert" className="warning">This part of AI Voice stopped working. The rest of the CRM is not affected.<button className="btn" onClick={() => this.setState({ failed: false })}>Try again</button></div> : this.props.children;
  }
}
export const Voice = createContext(null);
export const useVoice = () => useContext(Voice);

export const money = (minor) => new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: minor % 100 ? 2 : 0 }).format((minor || 0) / 100);
export const when = (t) => (t ? new Date(t).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" }) : "—");
export const date = (t) => (t ? new Date(t).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" }) : "—");
export const length = (s) => (s ? Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0") : "—");
export const plural = (n, one, many = one + "s") => n + " " + (n === 1 ? one : many);
/** datetime-local values are read and shown in India time. */
export const toLocal = (t) => (t ? new Date(t + 19800000).toISOString().slice(0, 16) : "");
export const fromLocal = (s) => (s ? Date.parse(s + ":00+05:30") : null);

const tones = { qualified: "good", appointment: "good", completed: "good", published: "good", running: "good", paid: "good", ok: "good", confirmed: "good", active: "good", opted_out: "bad", failed: "bad", failing: "bad", suspended: "bad", check: "bad", unknown: "bad", cancelled: "off", archived: "off", void: "off", declined: "off", callback: "warm", handoff: "warm", requested: "warm", paused: "warm", untested: "warm", draft: "warm", issued: "warm" };
export const Pill = ({ value, children, tone }) => (value || children ? <span className={"vpill " + (tone || tones[value] || "")}>{children || OUTCOMES[value] || CALL_STATUS[value] || value[0].toUpperCase() + value.slice(1).replaceAll("_", " ")}</span> : null);
export const Mode = ({ mode }) => <span className={"vpill " + (mode === "live" ? "live" : "sim")}>{mode === "live" ? "Real" : "Simulation"}</span>;

/** Loads one action and keeps the last answer on screen while it refreshes. */
export function useLoad(action, x = {}, { every = 0, skip = false } = {}) {
  const { act } = useVoice(), [state, set] = useState({ data: null, error: "" }), key = JSON.stringify([action, x, skip]), latest = useRef(0);
  const reload = useCallback(async () => {
    if (skip) return;
    const n = ++latest.current;
    try {
      const data = await act(action, x);
      if (n === latest.current) set({ data, error: "" });
    } catch (e) {
      if (n === latest.current) set((s) => ({ ...s, error: e.message }));
    }
  }, [key, act]);
  useEffect(() => {
    reload();
    if (!every) return;
    const t = setInterval(() => document.visibilityState === "visible" && reload(), every);
    return () => clearInterval(t);
  }, [reload, every]);
  return { ...state, reload };
}
export function Loaded({ from, empty, children }) {
  if (from.error && !from.data) return <div role="alert" className="warning">{from.error}<button className="btn" onClick={from.reload}>Try again</button></div>;
  if (!from.data) return <div className="panel pad muted" role="status">Loading…</div>;
  if (empty && !(typeof empty.when === "function" ? !empty.when(from.data) : true)) return <div className="panel"><Empty title={empty.title} sub={empty.sub} action={empty.action} Icon={empty.Icon} /></div>;
  return children(from.data);
}
/** Runs an action with the shared progress, error and success messages. */
export function useDo() {
  const ctx = useCRM(), { act } = useVoice();
  return (action, x, { say, then, sync } = {}) =>
    ctx.run(async () => {
      const r = await act(action, x);
      if (sync) await ctx.load();
      if (say) ctx.notify(typeof say === "function" ? say(r) : say);
      await then?.(r);
    });
}
export const Text = ({ name, value, set, full, hint, ...rest }) => (
  <Field name={name} full={full}>
    <input value={value ?? ""} onChange={(e) => set(e.target.value)} {...rest} />
    {hint && <small>{hint}</small>}
  </Field>
);
export const Area = ({ name, value, set, hint, rows = 3, max = 3000 }) => (
  <Field name={name} full>
    <textarea rows={rows} maxLength={max} value={value ?? ""} onChange={(e) => set(e.target.value)} />
    {hint && <small>{hint}</small>}
  </Field>
);
export const Num = ({ name, value, set, min = 0, max, hint, step }) => (
  <Field name={name}>
    <input type="number" required min={min} max={max} step={step} value={value ?? ""} onChange={(e) => set(e.target.value === "" ? "" : Number(e.target.value))} />
    {hint && <small>{hint}</small>}
  </Field>
);
/** Rupees on screen, paise in the data. */
export const Rupees = ({ name, value, set, hint }) => <Num name={name + " (₹)"} value={value === "" ? "" : value / 100} set={(v) => set(v === "" ? "" : Math.round(v * 100))} step="0.01" hint={hint} />;
export const Pick = ({ name, value, set, options, full, hint, ...rest }) => (
  <Field name={name} full={full}>
    <select value={value ?? ""} onChange={(e) => set(e.target.value)} {...rest}>
      {options.map((o) => {
        const [v, l] = Array.isArray(o) ? o : [o, o];
        return <option key={v} value={v}>{l}</option>;
      })}
    </select>
    {hint && <small>{hint}</small>}
  </Field>
);
export const Tick = ({ checked, set, children, full = true, disabled }) => (
  <label className={"checkbox " + (full ? "span" : "")}>
    <input type="checkbox" checked={!!checked} disabled={disabled} onChange={(e) => set(e.target.checked)} />
    <span>{children}</span>
  </label>
);
export const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
export function Hours({ value, set, days = true }) {
  return (
    <div className="span vhours">
      <Text name="From" type="time" value={value.from} set={(from) => set({ ...value, from })} required />
      <Text name="To" type="time" value={value.to} set={(to) => set({ ...value, to })} required />
      {days && <div className="vdays" role="group" aria-label="Calling days">{DAYS.map((d, i) => <button type="button" key={d} aria-pressed={(value.days || []).includes(i)} onClick={() => set({ ...value, days: (value.days || []).includes(i) ? value.days.filter((x) => x !== i) : [...(value.days || []), i].sort() })}>{d}</button>)}</div>}
    </div>
  );
}
export const Save = ({ label = "Save", close, disabled }) => {
  const { busy } = useCRM();
  return (
    <div className="footer span">
      {close && <button type="button" className="btn" onClick={close} disabled={busy}>Cancel</button>}
      <button className="primary" disabled={busy || disabled}>{label}</button>
    </div>
  );
};
export const submit = (fn) => (e) => {
  e.preventDefault();
  fn();
};
export function Turns({ turns, note }) {
  const end = useRef(null);
  useEffect(() => { end.current?.scrollIntoView?.({ block: "nearest" }); }, [turns.length]); // Chrome returns a promise here
  return (
    <div className="vturns" aria-live="polite">
      {turns.map((t, i) => (
        <div key={i} className={"vturn " + (t.who === "agent" ? "agent" : t.who === "customer" ? "customer" : "")}>
          <small>{t.who === "agent" ? "AI agent" : t.who === "customer" ? "Customer" : "Recording"}</small>
          <p>{t.text || "(silence)"}</p>
          {t.likely?.map((l) => <small key={l.name} className="muted">Heard “{l.heard}”. It may have been “{l.name}”.</small>)}
          {t.source && <small className="vsource">Source: {t.source}</small>}
        </div>
      ))}
      {note && <p className="muted">{note}</p>}
      <span ref={end} />
    </div>
  );
}
export function saveCsv(name, rows) {
  // A leading apostrophe stops spreadsheets running a customer-supplied value as a formula.
  const cell = (v) => { const s = String(v ?? ""); return '"' + (/^[=+\-@\t\r]/.test(s) ? "'" + s : s).replaceAll('"', '""') + '"'; };
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob(["\ufeff" + rows.map((r) => r.map(cell).join(",")).join("\r\n")], { type: "text/csv;charset=utf-8" }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
export const Table = ({ head, children }) => (
  <div className="panel scroll vtable"><table><thead><tr>{head.map((h, i) => <th key={i}>{h}</th>)}</tr></thead><tbody>{children}</tbody></table></div>
);

export const DETAILS = { service: "Service", city: "City or area", company: "Business name", email: "Email", budget: "Budget", timeline: "Start", notes: "Notes", name: "Name", phone: "Phone number" };
const STATUS = { confirmed: ["good", "Customer said"], approximate: ["warm", "Approximate"], inferred: ["off", "AI suggestion, not saved"], verified: ["good", "Checked"] };
/** What the AI recorded, each with the customer's own words behind it. Suggestions without proof are kept apart. */
export function Facts({ facts = [], reload, readOnly }) {
  const run = useDo();
  if (!facts?.length) return null;
  const review = (id, right) => run("fact_review", { id, right }, { say: (r) => (right ? (r.filled ? "Confirmed and added to the lead" : "Confirmed") : "Marked as wrong"), then: reload });
  const list = (items) => items.map((f) => {
    const [tone, label] = f.rejected ? ["bad", "Wrong"] : f.agreed && f.status !== "verified" ? ["good", "Customer confirmed"] : STATUS[f.status];
    return (
      <div key={f.id} className="vfact">
        <div className="between"><span><small className="muted">{DETAILS[f.field]}</small><b>{f.value}</b></span><Pill tone={tone}>{label}</Pill></div>
        {f.excerpt ? <blockquote>“{f.excerpt}”<small>Line {f.turn} of the conversation, {f.source}</small></blockquote> : <small className="muted">{f.reason}</small>}
        {f.excerpt && f.reason && <small className="muted">{f.reason}</small>}
        {f.agreed > 0 && <small className="muted">The agent read it back and the customer said yes, line {f.agreed}.</small>}
        {f.previous?.length > 0 && <small className="muted">Said earlier: {f.previous.map((p) => p.value).join(", ")}</small>}
        {f.reviewedAt ? <small className="muted">{f.reviewedBy}, {when(f.reviewedAt)}</small> : !readOnly && <div className="buttons"><button className="btn" aria-label={DETAILS[f.field] + " is right"} onClick={() => review(f.id, true)}>Right</button><button className="btn" aria-label={DETAILS[f.field] + " is wrong"} onClick={() => review(f.id, false)}>Wrong</button></div>}
      </div>
    );
  });
  const said = facts.filter((f) => !f.suggested), guesses = facts.filter((f) => f.suggested);
  return (
    <section className="vbox"><h4>What the customer told us</h4>
      {said.length ? list(said) : <p className="muted">Nothing could be confirmed from this conversation.</p>}
      {guesses.length > 0 && <details><summary>{plural(guesses.length, "AI suggestion")} without proof, not saved</summary>{list(guesses)}</details>}
    </section>
  );
}
