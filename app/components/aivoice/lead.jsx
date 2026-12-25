import { useCallback, useEffect, useMemo, useState } from "react";
import { PhoneCall, ShieldCheck } from "lucide-react";
import { useCRM } from "../ui";
import { workspaceOf } from "../../voice-config.mjs";
import { Guard, Voice, plural, useDo } from "./kit";
import { ConsentForm } from "./monitor";

/* AI Voice on a lead: permission to call, and the way into calls. */
export function LeadVoice({ lead }) {
  const { user, api, studioConfig, go } = useCRM(), can = (k) => user.owner || !!user.access?.voice?.[k];
  const workspace = workspaceOf(lead);
  const act = useCallback((action, x = {}) => api({ ...x, op: "aivoice", action, ...(user.owner ? { workspace } : {}) }), [api, user.owner, workspace]);
  const value = useMemo(() => ({ act, refresh: async () => {} }), [act]);
  if (!studioConfig.modules?.aivoice?.enabled || !can("view")) return null;
  return (
    <Voice.Provider value={value}>
      <div className="panel pad stack aivoice">
        <div className="between vwrap">
          <b>AI Voice</b>
          <span className="buttons">
            <button className="btn" onClick={() => go("AI Voice", { section: "Call History", focus: { lead: lead.id } })}>AI calls</button>
            {can("callsPlace") && lead.permission !== "Opted out" && <button className="btn" onClick={() => go("AI Voice", { section: "Call History", focus: { lead: lead.id, place: true } })}><PhoneCall size={15} />New AI call</button>}
          </span>
        </div>
        {can("consent") && <Guard><Consent lead={lead} act={act} /></Guard>}
      </div>
    </Voice.Provider>
  );
}
function Consent({ lead, act }) {
  const [info, setInfo] = useState(null), [failed, setFailed] = useState(""), [open, setOpen] = useState(false), run = useDo();
  const load = useCallback(() => act("consents", { lead: lead.id }).then((d) => { setInfo(d); setFailed(""); }, (e) => setFailed(e.message)), [act, lead.id]);
  useEffect(() => { load(); }, [load]);
  if (failed) return <small className="muted">{failed}</small>;
  if (!info) return <small className="muted">Checking consent…</small>;
  return (
    <>
      <small><ShieldCheck size={14} /> {info.suppressed ? "On the do-not-call list" : info.call ? "Agreed to AI calls" + (info.recording ? " and recording" : ", not to recording") : "No consent for AI calls"}{info.history.length ? " · " + plural(info.history.length, "record") : ""}</small>
      <span className="buttons">
        {!info.suppressed && !(info.call && info.recording) && lead.phone && lead.permission !== "Opted out" && <button className="btn" onClick={() => setOpen(true)}>Record consent</button>}
        {(info.call || info.recording) && <button className="btn" onClick={() => run("consent_withdraw", { lead: lead.id, kinds: ["call", "recording"].filter((k) => info[k]), reason: "Withdrawn by the customer" }, { sync: true, say: "Consent withdrawn. Waiting calls were cancelled.", then: load })}>Withdraw consent</button>}
      </span>
      {open && <ConsentForm lead={lead} close={() => { setOpen(false); load(); }} />}
    </>
  );
}
