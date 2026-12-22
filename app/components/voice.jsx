import { useState, useEffect, useRef } from "react";
import {
  Phone,
  Settings2,
  PhoneOutgoing,
  PhoneIncoming,
  Mic,
  Square,
  Upload,
  LockKeyhole,
  Sparkles,
  FileText,
  PhoneCall,
  Check,
  Copy,
  MessageCircle,
  Plus,
  ChevronLeft,
  CalendarPlus,
  Headphones,
  AudioLines,
  Trash2,
  ShieldCheck,
  RefreshCw,
  NotebookPen,
  ClipboardList,
  LoaderCircle,
} from "lucide-react";
import { Modal, Field, Select, Add, Avatar, Page, useCRM, Empty } from "./ui";
import { uid, date, time, digits } from "../crm-utils.mjs";
import { outline } from "../transcript-analysis.mjs";
const accept = ".mp3,.m4a,.wav,.mp4,.flac,.webm,.ogg,.mpeg";
async function request(input, file) {
  const path =
    "/api/voice" +
    (file
      ? "?" +
        new URLSearchParams({
          call: input.id,
          v: String(input.version),
          ext: file.name.split(".").pop(),
        })
      : "");
  const r = await fetch(path, {
    method: "POST",
    headers: {
      "Content-Type": file ? "application/octet-stream" : "application/json",
      "X-Priority": "1",
      "X-Confirmed": input.consent ? "yes" : "no",
    },
    body: file || JSON.stringify(input),
    cache: "no-store",
  });
  if (r.ok && input.action === "audio") return r.blob();
  if (!r.headers.get("content-type")?.includes("application/json"))
    throw Error("Please sign in again or use a smaller audio file.");
  const result = await r.json();
  if (!r.ok) throw Error(result.error || "Unable to complete the action.");
  return result;
}
export function PhoneSetup() {
  const { user, connections, busy, run, close, load, notify } = useCRM();
  const linked = connections.find((x) => x.name === "Exotel");
  const [remove, ask] = useState(false);
  const config = async (payload) =>
    run(async () => {
      await request(payload);
      await load();
      close();
      notify(
        payload.action === "connect" ? "Exotel connected" : "Line disconnected",
      );
    });
  return (
    <Modal title="Calling & AI settings">
      <div className="stack">
        <h4 className="inline">
          <Sparkles size={18} /> Call review agent
        </h4>
        <div className="notice">
          {user.localAI
            ? "Local Whisper & Ollama enabled · audio is processed on your CRM server."
            : user.aiAvailable
            ? "Cloud AI is configured · review transcripts through the available AI provider after confirming permission."
            : "Live AI is off. The server administrator can enable it after testing. You can use local text highlights meanwhile."}
        </div>
        <h4 className="inline">
          <Phone size={18} /> {linked ? linked.label : "Exotel recorded calls"}
        </h4>
        <p>
          For supported Indian mobile numbers. Exotel rings your registered
          phone first, then connects the customer. Use only with advance
          recording consent. Your provider may charge for both call legs and
          storage.
        </p>
        {user.owner ? (
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault();
              config({
                action: "connect",
                config: Object.fromEntries(new FormData(e.target)),
              });
            }}
          >
            <Field name="Account region">
              <select name="region">
                <option>India</option>
                <option>Singapore</option>
              </select>
            </Field>
            {[
              "Account SID",
              "API key",
              "API token",
              "ExoPhone number",
              "Your mobile number",
            ].map((label, i) => (
              <Field name={label} key={i}>
                <input
                  name={["sid", "key", "token", "caller", "agent"][i]}
                  type={
                    i === 1 || i === 2 ? "password" : i > 2 ? "tel" : "text"
                  }
                  autoComplete="off"
                  required
                />
              </Field>
            ))}
            <Field name="Staff callback numbers (optional)">
              <textarea
                name="agents"
                placeholder="One per line: staff email, mobile number"
                rows={3}
              />
            </Field>
            <small>
              Verifies the account without calling. Reconnecting replaces the
              previous line and staff mapping.
            </small>
            <div className="buttons">
              <button className="primary" disabled={busy}>
                Verify & connect
              </button>
              {linked && (
                <button
                  className="btn danger"
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    remove ? config({ action: "disconnect" }) : ask(true)
                  }
                >
                  {remove ? "Confirm disconnect" : "Disconnect"}
                </button>
              )}
            </div>
          </form>
        ) : (
          <small>Ask the owner to link your mobile to your account.</small>
        )}
        <h4>Install on Android</h4>
        <p>
          Open the private CRM in Chrome. In the browser menu choose Add to Home
          screen or Install app. You’ll still need to sign in and be online.
        </p>
      </div>
    </Modal>
  );
}
export function Dial({ lead }) {
  const { busy, run, load, go, connections, open } = useCRM();
  const [consent, C] = useState(false),
    [authorized, A] = useState(false),
    [nonce] = useState(uid);
  const linked = connections.find((x) => x.name === "Exotel");
  const ok = linked && lead.permission !== "Opted out" && !lead.archived;
  return (
    <Modal title="Recorded business call">
      <div className="stack">
        <div className="person">
          <Avatar name={lead.name} />
          <div>
            <b>{lead.name}</b>
            <small>{lead.phone || "No number saved"}</small>
          </div>
        </div>
        {!ok ? (
          <button className="btn" onClick={() => open("phoneSetup")}>
            View business line settings
          </button>
        ) : (
          <>
            <div className="notice">
              Exotel will first ring your registered mobile and then call this
              customer. Recording starts on connection. Charges may apply.
            </div>
            <label className="checkbox">
              <input
                type="checkbox"
                checked={authorized}
                onChange={(e) => A(e.target.checked)}
              />
              I’m authorised to call this customer at this number.
            </label>
            <label className="checkbox">
              <input
                type="checkbox"
                checked={consent}
                onChange={(e) => C(e.target.checked)}
              />
              All participants already agreed to recording and storage for
              follow-up.
            </label>
            <small>
              No advance agreement? Use the regular dialer without recording.
            </small>
            <button
              className="primary"
              disabled={busy || !consent || !authorized}
              onClick={() =>
                run(async () => {
                  const x = await request({
                    action: "dial",
                    lead: lead.id,
                    rev: lead.rev,
                    consent,
                    authorized,
                    nonce,
                  });
                  await load();
                  go("Calls", { id: x.id });
                })
              }
            >
              <PhoneCall />
              Call & record now
            </button>
          </>
        )}
      </div>
    </Modal>
  );
}
function Recorder({ onReady }) {
  const [state, S] = useState("idle"),
    mic = useRef(null),
    rec = useRef(null),
    timer = useRef(null),
    mounted = useRef(true);
  function cleanup() {
    clearTimeout(timer.current);
    mic.current?.getTracks().forEach((t) => t.stop());
  }
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      if (rec.current?.state === "recording") rec.current.stop();
      cleanup();
    };
  }, []);
  async function start() {
    try {
      S("asking");
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mic.current = stream;
      if (!mounted.current) {
        cleanup();
        return;
      }
      const device = (rec.current = new MediaRecorder(stream));
      const parts = [];
      let n = 0;
      device.ondataavailable = (e) => {
        if (e.data.size) {
          parts.push(e.data);
          n += e.data.size;
        }
        if (n > 19000000 && device.state === "recording") device.stop();
      };
      device.onstop = () => {
        cleanup();
        if (!mounted.current) return;
        const type = device.mimeType.split(";")[0];
        if (parts.length)
          onReady(
            new File(
              parts,
              [
                "note." +
                  (type.includes("mp4")
                    ? "m4a"
                    : type.includes("ogg")
                      ? "ogg"
                      : "webm"),
              ],
              { type },
            ),
          );
        S("idle");
      };
      device.start(1000);
      S("recording");
      timer.current = setTimeout(() => {
        if (device.state === "recording") device.stop();
      }, 1800000);
    } catch {
      cleanup();
      S("error");
    }
  }
  return (
    <div className="stack">
      {state === "recording" ? (
        <button className="btn danger" onClick={() => rec.current.stop()}>
          <Square />
          Stop recording
        </button>
      ) : (
        <button className="btn" disabled={state === "asking"} onClick={start}>
          <Mic />
          Record a voice note
        </button>
      )}
      {state === "recording" && (
        <b role="status" className="recording">
          ● Microphone recording · up to 30 min
        </b>
      )}
      {state === "error" && (
        <small>
          Microphone unavailable. Check the browser permission or attach a file.
        </small>
      )}
    </div>
  );
}
function Audio({ blob }) {
  const [url, set] = useState("");
  useEffect(() => {
    if (!blob) return;
    const u = URL.createObjectURL(blob);
    set(u);
    return () => URL.revokeObjectURL(u);
  }, [blob]);
  return url ? (
    <audio controls controlsList="nodownload" preload="metadata" src={url} />
  ) : null;
}
function Review({ call, lead }) {
  const { user, run, busy, load, open, go, setError, notify, api } = useCRM();
  const [d, D] = useState(null),
    [fail, F] = useState(""),
    [tab, T] = useState("Recording"),
    [text, E] = useState("");
  const [translation, setTranslation] = useState(null),
    [targetLang, setTargetLang] = useState("English");
  const [consent, C] = useState(false),
    [allowAI, A] = useState(false),
    [file, B] = useState(null),
    [audio, P] = useState(null),
    [deleteNow, Z] = useState(false),
    [hint, H] = useState(""),
    [working, W] = useState(""),
    [local, L] = useState(false);
  useEffect(() => {
    let stop = false;
    request({ action: "read", id: call.id })
      .then((r) => {
        if (!stop) {
          D(r);
          E(r.transcript);
          T(r.brief ? "Review" : r.transcript ? "Transcript" : "Recording");
        }
      })
      .catch((e) => {
        if (!stop) F(e.message);
      });
    return () => {
      stop = true;
    };
  }, []);
  if (fail)
    return <Empty Icon={LockKeyhole} title="Private call review" sub={fail} />;
  if (!d) return <Empty Icon={LoaderCircle} title="Loading call…" />;
  const brief = local ? outline(text) : d.brief;
  function act(action, fields = {}, audioFile) {
    run(async () => {
      W(action);
      H("");
      try {
        const res = await request(
          { id: call.id, action, version: d.version, nonce: uid(), ...fields },
          audioFile,
        );
        if (action === "audio") {
          P(res);
          return;
        }
        D(res);
        E(res.transcript);
        L(false);
        A(false);
        if (action === "sync") {
          await load();
          H(
            res.waiting
              ? "Recording not ready. Check again after the call ends."
              : "Recording imported.",
          );
        }
        if (action === "upload") {
          B(null);
          C(false);
          H("Private recording saved.");
        }
        if (action === "erase") {
          P(null);
          B(null);
          C(false);
          Z(false);
          T("Recording");
          H("Private review removed.");
        }
        if (action === "text" || action === "transcribe" || action === "localTranscribe") {
          T("Transcript");
          H("Transcript saved. Check names and numbers.");
        }
        if (action === "analyse" || action === "localAnalyse") T("Review");
      } finally {
        W("");
      }
    });
  }
  const aiControls = (action) => {
    const available =
      user.localAI ||
      (action === "transcribe"
        ? user.aiTranscribeAvailable
        : user.aiAvailable);
    const provider = user.localAI
      ? "the local AI server"
      : action === "analyse" && user.aiGateway
        ? "Neon AI Gateway"
        : "OpenAI";
    return (
      <div className="agentaction">
        {available ? (
          <>
            <label className="checkbox">
              <input
                type="checkbox"
                checked={allowAI}
                onChange={(e) => A(e.target.checked)}
              />
              I have permission to send this{" "}
              {action === "transcribe" ? "recording" : "transcript"} to{" "}
              {provider} (charges may apply) for processing.
            </label>
            <button
              className="primary"
              disabled={busy || !allowAI}
              onClick={() =>
                act(
                  user.localAI
                    ? action === "transcribe"
                      ? "localTranscribe"
                      : "localAnalyse"
                    : action,
                  { consent: true },
                )
              }
            >
              <Sparkles />
              {working === action ||
              working ===
                (action === "transcribe" ? "localTranscribe" : "localAnalyse")
                ? "Processing…"
                : action === "transcribe"
                  ? "Transcribe recording"
                  : "Generate AI review"}
            </button>
          </>
        ) : (
          <small>
            {action === "transcribe"
              ? "Cloud transcription is unavailable. Paste a transcript or use local Whisper."
              : "AI review is off. Paste a transcript to find local highlights."}
          </small>
        )}
      </div>
    );
  };
  const labels = {
    need: "Customer request",
    budget: "Budget",
    objection: "Concern",
    commitment: "What was promised",
    timing: "When to follow up",
    coaching: "Question to ask next",
  };
  return (
    <div className="review">
      <div className="between">
        <div className="person grow">
          <Avatar name={lead.name} channel={lead.channel} />
          <div>
            <b>{lead.name}</b>
            <small>
              {lead.service} · {call.minutes} min · {date(call.created)}{" "}
              {time(call.created)}
            </small>
          </div>
        </div>
        <button className="btn" onClick={() => open("detail", lead)}>
          Lead
        </button>
      </div>
      <div className="tabs">
        {["Recording", "Transcript", "Review"].map((s) => (
          <button
            key={s}
            disabled={busy}
            className={s === tab ? "active" : ""}
            onClick={() => {
              T(s);
              A(false);
              H("");
              setError("");
            }}
          >
            {s}
          </button>
        ))}
      </div>
      {hint && <div className="notice">{hint}</div>}
      {call.note && tab === "Recording" && <p>{call.note}</p>}
      {tab === "Recording" && (
        <>
          {d.provider && !d.audio && (
            <div className="agentaction">
              <b>Exotel · {call.outcome}</b>
              <p>
                After hanging up, sync to bring in the recording and duration.
                It may take a few minutes.
              </p>
              <button
                className="btn"
                disabled={busy}
                onClick={() => act("sync")}
              >
                <RefreshCw />
                Sync recording
              </button>
            </div>
          )}
          {d.audio ? (
            <>
              <div className="audioBox">
                <div className="inline">
                  <Headphones />
                  <b>{d.source}</b>
                  <small>{(d.audio.size / 1000000).toFixed(2)} MB</small>
                </div>
                {audio ? (
                  <Audio blob={audio} />
                ) : (
                  <button
                    className="btn"
                    disabled={busy}
                    onClick={() => act("audio")}
                  >
                    Load audio
                  </button>
                )}
              </div>
              {!d.transcript ? (
                aiControls("transcribe")
              ) : (
                <button className="link" onClick={() => T("Transcript")}>
                  Open transcript
                </button>
              )}
            </>
          ) : (
            <>
              <label className="checkbox">
                <input
                  type="checkbox"
                  checked={consent}
                  onChange={(e) => C(e.target.checked)}
                />
                I have permission from everyone involved to record and store
                this audio.
              </label>
              {consent && (
                <>
                  <label className="dropaudio">
                    <Upload />
                    <b>Attach a recording</b>
                    <span>From your phone or computer · max 4 MB</span>
                    <input
                      type="file"
                      accept={accept}
                      onChange={(e) => B(e.target.files[0] || null)}
                    />
                  </label>
                  <Recorder onReady={B} />
                  {file && (
                    <>
                      <Audio blob={file} />
                      <button
                        className="primary"
                        disabled={busy || file.size > 4000000}
                        onClick={() => act("upload", { consent }, file)}
                      >
                        Save audio · {(file.size / 1000000).toFixed(2)} MB
                      </button>
                    </>
                  )}
                </>
              )}
              <small>
                Use a supported dialer’s recording file for phone calls. The
                microphone is for in-person discussions or your own after-call
                notes. It cannot capture the other side of a SIM or WhatsApp
                call.
              </small>
            </>
          )}
          <button className="link" onClick={() => T("Transcript")}>
            Open or paste transcript
          </button>
        </>
      )}
      {tab === "Transcript" && (
        <>
          <Field name="Transcript or after-call notes">
            <textarea
              rows={9}
              maxLength={60000}
              value={text}
              onChange={(e) => {
                E(e.target.value);
                L(false);
              }}
              placeholder="Paste the customer conversation here in Kannada, English or both."
            />
          </Field>
          {text !== d.transcript && (
            <>
              <label className="checkbox">
                <input
                  type="checkbox"
                  checked={consent}
                  onChange={(e) => C(e.target.checked)}
                />
                I have permission to store these notes.
                {d.brief ? " Saving changes clears the old review." : ""}
              </label>
              <button
                className="btn"
                disabled={!consent || !text.trim() || busy}
                onClick={() => act("text", { text, consent })}
              >
                Save transcript
              </button>
            </>
          )}
          {text.trim() && (
            <button
              className="btn"
              onClick={() => {
                L(true);
                T("Review");
                H("");
              }}
            >
              <FileText />
              Find local highlights
            </button>
          )}
          {d.transcript && text === d.transcript && aiControls("analyse")}
          {d.transcript && text === d.transcript && user.aiAvailable && (
            <div className="panel stack" style={{ padding: 10, marginTop: 8 }}>
              <div className="row gap">
                <select value={targetLang} onChange={(e) => setTargetLang(e.target.value)} style={{ maxWidth: 140 }}>
                  <option value="English">English</option>
                  <option value="Hindi">Hindi</option>
                  <option value="Kannada">Kannada</option>
                </select>
                <button
                  className="btn"
                  disabled={busy}
                  onClick={() =>
                    run(async () => {
                      const res = await api({
                        op: "ai",
                        action: "translate_transcript",
                        transcript: d.transcript,
                        targetLanguage: targetLang,
                      });
                      setTranslation(res);
                    })
                  }
                >
                  Translate (keeps original)
                </button>
              </div>
              {translation && (
                <div className="notice" style={{ fontSize: 13 }}>
                  <b>Translation ({translation.targetLanguage}):</b>
                  <div>{translation.translation}</div>
                </div>
              )}
            </div>
          )}
          <small>
            Local highlights use simple keywords and excerpts in this browser.
            No data is sent for that step.
          </small>
        </>
      )}
      {tab === "Review" && (
        <>
          {!brief ? (
            <Empty
              Icon={Sparkles}
              title="Review a conversation"
              sub="Add a transcript to highlight the request and next steps."
              action={
                <button className="btn" onClick={() => T("Transcript")}>
                  Open transcript
                </button>
              }
            />
          ) : (
            <>
              <section className="summarybox">
                <div className="between">
                  <b className="inline">
                    <Sparkles size={18} />
                    {local
                      ? "Local highlights"
                      : d.reviewed
                        ? "Reviewed summary"
                        : "AI summary · draft"}
                  </b>
                  {local && d.brief && (
                    <button className="link" onClick={() => L(false)}>
                      Restore review
                    </button>
                  )}
                </div>
                <p>{brief.summary || "No summary available."}</p>
              </section>
              <div className="insights">
                {Object.entries(labels).map(
                  ([key, title]) =>
                    brief[key] && (
                      <div key={key}>
                        <small>{title}</small>
                        <p>{brief[key]}</p>
                      </div>
                    ),
                )}
              </div>
              {brief.evidence && <blockquote>“{brief.evidence}”</blockquote>}
              {brief.nextStep && (
                <div className="nextstep">
                  <div className="grow">
                    <small>Suggested task</small>
                    <b>{brief.nextStep}</b>
                  </div>
                  <button
                    className="btn"
                    onClick={() =>
                      open("task", null, {
                        title: brief.nextStep.slice(0, 200),
                        lead: lead.id,
                        owner: lead.owner,
                      })
                    }
                  >
                    <CalendarPlus />
                    Plan task
                  </button>
                </div>
              )}
              {brief.draft && lead.permission !== "Opted out" && (
                <div className="agentaction">
                  <b className="inline">
                    <MessageCircle size={17} /> Follow-up draft
                  </b>
                  <p>{brief.draft}</p>
                  <div className="buttons">
                    {lead.channel !== "Other" && !lead.archived && (
                      <button
                        className="btn"
                        onClick={() =>
                          go("Inbox", { active: lead.id, draft: brief.draft })
                        }
                      >
                        Review in inbox
                      </button>
                    )}
                    <button
                      className="link"
                      onClick={async () => {
                        try {
                          await navigator.clipboard.writeText(brief.draft);
                          notify("Draft copied");
                        } catch {
                          H("Select the draft text and copy it manually.");
                        }
                      }}
                    >
                      <Copy />
                      Copy
                    </button>
                  </div>
                </div>
              )}
              <small>
                Check amounts, names and dates before using this review. Nothing
                is sent automatically.
              </small>
              {!local && !d.reviewed && (
                <button
                  className="primary"
                  disabled={busy}
                  onClick={() => act("approve")}
                >
                  <Check />
                  Mark reviewed
                </button>
              )}
            </>
          )}
        </>
      )}
      <div className="privacy">
        <LockKeyhole size={15} /> Private to the caller and owner
      </div>
      {(d.audio || d.transcript || d.provider) &&
        (!deleteNow ? (
          <button className="link removeReview" onClick={() => Z(true)}>
            Remove private data
          </button>
        ) : (
          <div className="stack">
            <small>
              This clears the CRM audio, transcript, review and recording link.
              The call log, tasks, messages and any provider copies remain.
            </small>
            <div className="buttons">
              <button className="btn" onClick={() => Z(false)}>
                Cancel
              </button>
              <button
                className="btn danger"
                disabled={busy}
                onClick={() => act("erase", { confirm: true })}
              >
                Confirm removal
              </button>
            </div>
          </div>
        ))}
    </div>
  );
}
export default function CallDesk() {
  const { calls, byId, opts, open, user, busy, connections } = useCRM();
  const [q, Q] = useState(""),
    [selected, S] = useState(opts.id || "");
  const rows = calls.filter(
    (c) =>
      byId[c.lead] &&
      [byId[c.lead].name, byId[c.lead].phone, c.agent, c.note, c.outcome]
        .join(" ")
        .toLowerCase()
        .includes(q.toLowerCase()),
  );
  const call = rows.find((c) => c.id === selected) || rows[0];
  const linked = connections.some((c) => c.name === "Exotel");
  return (
    <>
      <Page
        title="Calls & reviews"
        hint="Review conversations and plan your next follow-up."
      >
        <button className="btn" onClick={() => open("phoneSetup")}>
          <Settings2 />
          Call settings
        </button>
        <Add label="New call" click={() => open("call")} />
      </Page>
      <section className="voiceStats panel">
        {[
          [Phone, "Calls logged", calls.length],
          [
            Headphones,
            "Talk time",
            calls.reduce((sum, x) => sum + x.minutes, 0) + " min",
          ],
          [PhoneOutgoing, "Business line", linked ? "Connected" : "Not linked"],
          [
            Sparkles,
            "AI review",
            user.localAI ? "Local AI" : user.aiAvailable ? "Configured" : "Off",
          ],
        ].map(([Icon, label, n]) => (
          <div key={label}>
            <Icon size={20} />
            <div>
              <small>{label}</small>
              <b>{n}</b>
            </div>
          </div>
        ))}
      </section>
      {!calls.length ? (
        <div className="panel">
          <Empty
            title="Log your first call"
            Icon={PhoneCall}
            sub="Add a lead, then use New call. Save a call log before attaching audio, recording a voice note or pasting a transcript."
            action={
              <button className="btn" onClick={() => open("lead")}>
                Add lead
              </button>
            }
          />
        </div>
      ) : (
        <div className={"callgrid " + (selected ? "detailopen" : "")}>
          <div className="panel calllist">
            <div className="filters">
              <input
                type="search"
                placeholder="Search calls, leads or notes"
                aria-label="Search calls"
                value={q}
                disabled={busy}
                onChange={(e) => {
                  Q(e.target.value);
                  S("");
                }}
              />
            </div>
            <div className="callscroll">
              {rows.map((c) => {
                const l = byId[c.lead];
                return (
                  <button
                    className={"callrow " + (call?.id === c.id ? "picked" : "")}
                    key={c.id}
                    onClick={() => S(c.id)}
                    disabled={busy}
                  >
                    <Avatar name={l.name} />
                    <div className="grow">
                      <b className="truncate">{l.name}</b>
                      <small className="truncate">
                        {c.direction === "Incoming" ? (
                          <PhoneIncoming size={14} />
                        ) : (
                          <PhoneOutgoing size={14} />
                        )}{" "}
                        {c.outcome} · {c.minutes} min
                      </small>
                    </div>
                    <small>
                      {date(c.created)}
                      <br />
                      {time(c.created)}
                    </small>
                  </button>
                );
              })}
              {!rows.length && <Empty title="No matching calls" />}
            </div>
          </div>
          {call && (
            <section className="panel reviewcard">
              <div className="between calltitle">
                <button
                  disabled={busy}
                  onClick={() => S("")}
                  className="link returncalls"
                >
                  <ChevronLeft />
                  All calls
                </button>
                <h2>Call review</h2>
                <button
                  className="btn"
                  disabled={busy}
                  onClick={() => open("call", null, { lead: call.lead })}
                >
                  <Phone />
                  Call back
                </button>
              </div>
              <Review key={call.id} call={call} lead={byId[call.lead]} />
            </section>
          )}
        </div>
      )}
    </>
  );
}
