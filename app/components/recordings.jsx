// Recordings of calls made with an employee's own phone: their state, sending and fetching them in parts, what the
// company's own AI suggested, and the history of one customer. The words are those of app/recordings.mjs.
import { useEffect, useState } from "react";
import { Check, Pencil, Sparkles, X } from "lucide-react";
import { Empty, useCRM } from "./ui";
import { date, time } from "../crm-utils.mjs";
import { inBusiness } from "../open-business.mjs";
import { ITEM_TYPES, RECORDING_STATES } from "../recordings.mjs";

export const mins = (m) => (m && m < 1 ? Math.round(m * 60) + " s" : Math.round((m || 0) * 10) / 10 + " min");
const PART = 3500000;
export const MAX_FILE = 20000000;

async function answer(r) {
  if (!r.headers.get("content-type")?.includes("application/json")) throw Error("Please sign in again.");
  const o = await r.json();
  if (!r.ok) throw Object.assign(Error(o.error || "Unable to complete the action."), { code: o.code });
  return o;
}
const post = (path, body, raw) => fetch("/api/voice" + path, { method: "POST", cache: "no-store", body, headers: { "X-Priority": "1", "Content-Type": raw ? "application/octet-stream" : "application/json", ...(raw ? { "X-Confirmed": "yes" } : {}) } });
export const voiceApi = (input) => post("", JSON.stringify(inBusiness(input))).then(answer);

/** Sends a recording the employee confirmed. A large one goes in parts, so that a break costs one part and not all. */
export async function sendRecording(call, version, file, progress = () => {}) {
  const ext = file.name.split(".").pop().toLowerCase(), about = { ...inBusiness({}), call, v: String(version), ext, source: "manual", match: "employee" };
  if (file.size <= PART) return post("?" + new URLSearchParams(about), file, true).then(answer);
  const sha = [...new Uint8Array(await crypto.subtle.digest("SHA-256", await file.arrayBuffer()))].map((b) => b.toString(16).padStart(2, "0")).join(""), parts = Math.ceil(file.size / PART);
  const about2 = { id: call, version, sha, source: "manual", consent: true };
  for (let tries = 0; ; tries++) {
    const state = await voiceApi({ ...about2, action: "parts" });
    if (state.audio) return state;
    const there = new Set(state.parts.map((p) => p.part));
    for (let n = 0; n < parts; n++) {
      progress(Math.round((n / parts) * 100));
      if (!there.has(n)) await post("?" + new URLSearchParams({ ...about, sha, part: String(n) }), file.slice(n * PART, (n + 1) * PART), true).then(answer);
    }
    try {
      return await voiceApi({ ...about2, action: "assemble", parts, name: "recording." + ext, match: "employee" });
    } catch (e) {
      if (e.code !== "parts_missing" || tries) throw e;
    }
  }
}
export async function fetchRecording(input) {
  const got = [];
  let have = 0, total = 0, type = "";
  do {
    const r = await post("", JSON.stringify(inBusiness({ ...input, from: have })));
    if (!r.ok) return answer(r);
    const b = await r.blob();
    total = Number(r.headers.get("X-Audio-Size")) || 0;
    type = b.type;
    got.push(b);
    have += b.size;
    if (!b.size) break;
  } while (have < total);
  return new Blob(got, { type });
}

export function RecordingBadge({ call }) {
  const r = call.recording, s = r?.state;
  if (!RECORDING_STATES[s]) return null;
  return <span className="tag" title={r.reason || ""} data-state={s}>{RECORDING_STATES[s]}</span>;
}
export const simOf = (call) => {
  const s = call.session?.sim;
  return s ? (s.slot ? "SIM " + s.slot : "") + (s.label ? (s.slot ? " · " : "") + s.label : "") : "";
};

const TITLES = { requirement: "Customer needs", objection: "Concerns", followup: "Next steps", quality: "Hints for this call (advice only)" };
const STATUS = { suggested: "AI suggestion", confirmed: "Confirmed", corrected: "Corrected", rejected: "Rejected" };
/** Every point stays a suggestion until a person decides. */
export function Insights({ insights, canEdit, canNote, busy, act }) {
  const [editing, setEditing] = useState(null), items = insights.items || [];
  return (
    <section className="stack" data-testid="insights">
      <div className="summarybox">
        <b className="inline"><Sparkles size={18} /> AI summary · not checked</b>
        <p>{insights.summary || "No summary: it contained something the call does not show."}</p>
      </div>
      {insights.outdated && <div className="notice">The transcript was corrected after this. Read it through again.</div>}
      {Object.keys(ITEM_TYPES).map((type) => {
        const list = items.filter((i) => i.type === type);
        return !!list.length && (
          <div key={type} className="stack">
            <h4>{TITLES[type]}</h4>
            {list.map((i) => (
              <div key={i.id} className="event">
                {editing?.id === i.id ? (
                  <div className="row gap">
                    <input aria-label="What the customer really said" value={editing.value} maxLength={300} onChange={(e) => setEditing({ ...editing, value: e.target.value })} />
                    <button className="primary" disabled={busy || !editing.value.trim()} onClick={() => (act("item", { item: i.id, decision: "correct", value: editing.value }), setEditing(null))}>Save</button>
                    <button className="btn" onClick={() => setEditing(null)}>Cancel</button>
                  </div>
                ) : <b style={i.status === "rejected" ? { textDecoration: "line-through" } : null}>{i.value}</b>}
                <small>{STATUS[i.status]}{i.suggested ? " · the AI had written: " + i.suggested : ""}</small>
                <small style={{ lineHeight: 1.8 }}>“{i.quote}”</small>
                {canEdit && type !== "quality" && editing?.id !== i.id && (
                  <div className="buttons">
                    {["suggested", "rejected"].includes(i.status) && <button className="btn" disabled={busy} onClick={() => act("item", { item: i.id, decision: "confirm" })}><Check size={15} />Right</button>}
                    <button className="btn" disabled={busy} onClick={() => setEditing({ id: i.id, value: i.value })}><Pencil size={15} />Correct</button>
                    {i.status !== "rejected" && <button className="btn" disabled={busy} onClick={() => act("item", { item: i.id, decision: "reject" })}><X size={15} />Wrong</button>}
                  </div>
                )}
              </div>
            ))}
          </div>
        );
      })}
      {canNote && items.some((i) => ["confirmed", "corrected"].includes(i.status) && i.type !== "quality" && !i.noted) && <button className="primary" disabled={busy} onClick={() => act("to_lead")}>Add confirmed points to the customer</button>}
      <small>Made only on your own computer. Nothing was sent to another company.</small>
    </section>
  );
}

/** All calls with one customer, how far their recordings are and what was confirmed from them. */
export function LeadCalls({ lead }) {
  const { calls, go } = useCRM(), [more, setMore] = useState({}), [all, setAll] = useState(false);
  const mine = calls.filter((c) => c.lead === lead.id), stamp = mine.map((c) => c.rev).join();
  useEffect(() => {
    let gone = false;
    // The calls themselves are already here; without this answer only the confirmed points are missing.
    if (mine.length) voiceApi({ action: "history", lead: lead.id }).then((r) => !gone && setMore(Object.fromEntries(r.calls.map((c) => [c.id, c])))).catch(() => {});
    return () => { gone = true; };
  }, [lead.id, stamp]);
  if (!mine.length) return null;
  return (
    <section className="stack" data-testid="lead-calls">
      <h4>Calls and recordings ({mine.length})</h4>
      {mine.slice(0, all ? 100 : 5).map((c) => {
        const m = more[c.id];
        return (
          <div className="event" key={c.id}>
            <div className="between"><b>{c.direction} · {c.outcome}</b><RecordingBadge call={c} /></div>
            <small>{[date(c.created) + " " + time(c.created), mins(c.minutes), simOf(c), c.agent].filter(Boolean).join(" · ")}</small>
            {m?.summary && <p>AI summary: {m.summary}</p>}
            {!!m?.confirmed.length && <p><b>Confirmed:</b> {m.confirmed.map((i) => i.value).join("; ")}</p>}
            {!!m?.waiting && <small>{m.waiting} AI suggestion{m.waiting > 1 ? "s" : ""} to check</small>}
            <button className="link" onClick={() => go("Calls", { id: c.id })}>Open call review</button>
          </div>
        );
      })}
      {mine.length > 5 && <button className="link" onClick={() => setAll(!all)}>{all ? "Show less" : "Show all"}</button>}
    </section>
  );
}

const words = (p) => (!p.enabled ? "Recordings off" : [p.nativeImport && "import from the dialer", p.manual && "attach by hand", "AI: " + { off: "never", manual: "on request", auto: "every recording" }[p.analysis], "sound kept " + p.audioDays + " days"].filter(Boolean).join(" · "));
/** For a Business Admin their business, for the Super Admin all of them. It shows no conversation. */
export function RecordingOverview() {
  const [d, setD] = useState(null), [error, setError] = useState("");
  useEffect(() => { voiceApi({ action: "overview" }).then(setD).catch((e) => setError(e.message)); }, []);
  if (error) return <Empty title="Recording overview" sub={error} />;
  if (!d) return <p className="muted">Loading…</p>;
  return (
    <div className="stack" data-testid="recording-overview">
      {d.businesses.map((b) => (
        <div key={b.id} className="card stack">
          <b>{b.name}</b>
          <small>{words(b.policy)}</small>
          <small>{b.stored.n} stored, {(b.stored.bytes / 1000000).toFixed(1)} MB{b.stored.oldest ? ", oldest from " + date(b.stored.oldest) : ""}</small>
          <div className="row wrap gap">{Object.entries(b.states).filter(([s]) => RECORDING_STATES[s]).map(([s, n]) => <span className="tag" key={s}>{RECORDING_STATES[s]}: {n}</span>)}</div>
        </div>
      ))}
      {!!d.failed.length && <div className="stack"><h4>Failed</h4>{d.failed.map((f) => <small key={f.id}>{date(f.at)} · {f.agent} · {f.reason}</small>)}</div>}
      {!!d.access.length && <div className="stack"><h4>Who listened, downloaded, added or removed</h4>{d.access.map((a, i) => <small key={i}>{date(a.at)} {time(a.at)} · {a.actor} · {a.what.split(" · ")[0]}</small>)}</div>}
    </div>
  );
}
