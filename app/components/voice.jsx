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
  NotebookPen,
  ClipboardList,
  LoaderCircle,
  Download,
} from "lucide-react";
import { Modal, Field, Add, Avatar, Page, useCRM, Empty } from "./ui";
import { uid, date, time, digits } from "../crm-utils.mjs";
import { inBusiness } from "../open-business.mjs";
import { normalizeStudioConfig } from "../config-studio.mjs";
import { fetchRecording, Insights, MAX_FILE, mins, RecordingBadge, RecordingOverview, sendRecording, simOf } from "./recordings";
import { outline } from "../transcript-analysis.mjs";
const accept = ".mp3,.m4a,.wav,.mp4,.flac,.webm,.ogg,.mpeg,.amr,.3gp,.aac";
async function request(input, file) {
  if (file) return sendRecording(input.id, input.version, file);
  if (["audio", "download"].includes(input.action)) return fetchRecording(input);
  const r = await fetch("/api/voice", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Priority": "1" },
    body: JSON.stringify(inBusiness(input)),
    cache: "no-store",
  });
  if (!r.headers.get("content-type")?.includes("application/json"))
    throw Error("Please sign in again or use a smaller audio file.");
  const result = await r.json();
  if (!r.ok) throw Error(result.error || "Unable to complete the action.");
  return result;
}
export function PhoneSetup() {
  return (
    <Modal title="Calling & recording">
      <div className="stack">
        <h4 className="inline"><Phone size={18} /> Calls use your phone's SIM</h4>
        <p>Priority CRM opens your phone's native dialer. The phone places the call using its SIM and carrier plan.</p>
        <div className="notice">Android does not allow ordinary apps to record both sides of a cellular call. If your phone's dialer supports call recording, import its saved recording into the CRM call review after the call. Recording availability depends on the phone and dialer.</div>
        <p>Ask everyone for permission before recording or importing audio. The microphone recorder here is for in-person conversations and after-call notes; it cannot capture the other side of a SIM call.</p>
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
  const { user, run, busy, load, open, go, setError, notify, api, studioConfig, can } = useCRM(),
    policy = normalizeStudioConfig(studioConfig).recording;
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
    if (call.recording?.state !== "transcription_pending") H((h) => (h.startsWith("Waiting for your own") ? "" : h));
    request({ action: "read", id: call.id })
      .then((r) => {
        if (!stop) {
          D(r);
          E(r.transcript);
          T(r.brief || r.insights ? "Review" : r.transcript ? "Transcript" : "Recording");
        }
      })
      .catch((e) => {
        if (!stop) F(e.message);
      });
    return () => {
      stop = true;
    };
  }, [call.recording?.state]);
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
        if (action === "process" || action === "to_lead") {
          H(action === "process" ? "Waiting for your own voice engine. The call shows when it is done." : "Added to the customer as a note.");
          await load();
        }
      } finally {
        W("");
      }
    });
  }
  function downloadRecording() {
    run(async () => {
      const blob = await request({ id: call.id, action: "download", version: d.version, nonce: uid() });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = "call-recording." + (d.audio?.type?.includes("mpeg") ? "mp3" : d.audio?.type?.includes("wav") ? "wav" : "m4a");
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
      notify("Recording downloaded");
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
  // Runs only on the company's own computer. It is a wish: the work itself takes minutes and shows on the call.
  function ownAI() {
    const waiting = call.recording?.state === "transcription_pending";
    if (policy.analysis === "off" || !d.permissions?.aiReview || !d.permissions?.transcript || !d.permissions?.edit) return null;
    return (
      <div className="agentaction">
        <button className="btn" disabled={busy || waiting} onClick={() => act("process", { consent: true })}>
          <AudioLines />
          {waiting ? "Waiting for your own voice engine" : d.transcript ? "Read through with your own AI" : "Write down with your own voice engine"}
        </button>
        <small>Runs only on your own computer, for conversations you may process. Nothing goes to another company.</small>
      </div>
    );
  }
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
              {lead.service} · {mins(call.minutes)} · {date(call.created)}{" "}
              {time(call.created)}{simOf(call) ? " · " + simOf(call) : ""}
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
      {call.recording && <div className="row gap wrap"><RecordingBadge call={call} />{call.recording.reason && <small>{call.recording.reason}</small>}</div>}
      {call.note && tab === "Recording" && <p>{call.note}</p>}
      {tab === "Recording" && (
        <>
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
              {d.permissions?.download && <button className="btn" disabled={busy} onClick={downloadRecording}><Download size={16}/> Download</button>}
              {!d.transcript && ownAI()}
              {!d.transcript && d.permissions?.aiReview ? (
                aiControls("transcribe")
              ) : d.transcript && d.permissions?.transcript ? (
                <button className="link" onClick={() => T("Transcript")}>
                  Open transcript
                </button>
              ) : <small>You do not have permission to view or process this transcript.</small>}
            </>
          ) : d.stored ? (
            <small>A recording is stored. Your access does not include listening to it.</small>
          ) : !policy.enabled || !policy.manual ? (
            <small>Your business does not allow attaching recordings by hand.</small>
          ) : (
            <>
              {d.permissions?.edit && <label className="checkbox">
                <input
                  type="checkbox"
                  checked={consent}
                  onChange={(e) => C(e.target.checked)}
                />
                I have permission from everyone involved to record and store
                this audio.
              </label>}
              {consent && d.permissions?.edit && (
                <>
                  <label className="dropaudio">
                    <Upload />
                    <b>Attach a recording</b>
                    <span>From your phone or computer · max 20 MB</span>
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
                        disabled={busy || file.size > MAX_FILE}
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
      {tab === "Transcript" && d.permissions?.transcript && (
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
                {d.transcript ? " The first written version is kept." : ""}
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
          {d.original && d.original.text !== d.transcript && (
            <details>
              <summary>Original, before it was corrected</summary>
              <p style={{ whiteSpace: "pre-wrap" }}>{d.original.text}</p>
            </details>
          )}
          {d.original && <small>Written by a machine{d.original.model ? " (" + d.original.model + ")" : ""}. It may contain mistakes and does not say who speaks.</small>}
          {d.transcript && text === d.transcript && ownAI()}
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
      {tab === "Review" && d.permissions?.aiReview && (
        <>
          {d.insights && !local && <Insights insights={d.insights} canEdit={d.permissions?.edit} canNote={can("leads", "create")} busy={busy} act={act} />}
          {d.insights && !brief ? null : !brief ? (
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
        <LockKeyhole size={15} /> Only for people whose role includes it. Listening is noted.
      </div>
      {(d.audio || d.transcript) &&
        (!deleteNow ? (
          <button className="link removeReview" onClick={() => Z(true)}>
            Remove private data
          </button>
        ) : (
          <div className="stack">
            <small>
              This clears the CRM audio, transcript, review and recording link.
              The call log, tasks and messages remain.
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
  const { calls, byId, opts, open, user, busy } = useCRM();
  const [q, Q] = useState(""),
    [selected, S] = useState(opts.id || ""),
    [oversight, setOversight] = useState(false);
  const rows = calls.filter(
    (c) =>
      byId[c.lead] &&
      [byId[c.lead].name, byId[c.lead].phone, c.agent, c.note, c.outcome]
        .join(" ")
        .toLowerCase()
        .includes(q.toLowerCase()),
  );
  const call = rows.find((c) => c.id === selected) || rows[0];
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
      {(user.owner || user.admin) && (
        <details className="panel pad" onToggle={(e) => setOversight(e.currentTarget.open)}>
          <summary>How recordings stand</summary>
          {oversight && <RecordingOverview />}
        </details>
      )}
      <section className="voiceStats panel">
        {[
          [Phone, "Calls logged", calls.length],
          [
            Headphones,
            "Talk time",
            mins(calls.reduce((sum, x) => sum + x.minutes, 0)),
          ],
          [PhoneOutgoing, "Call method", "Phone SIM"],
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
                        {c.outcome} · {mins(c.minutes)}
                      </small>
                      <RecordingBadge call={c} />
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
