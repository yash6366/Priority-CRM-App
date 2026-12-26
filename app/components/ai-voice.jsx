import { useCallback, useEffect, useMemo, useState } from "react";
import { BadgeIndianRupee, BookOpen, Bot, CalendarCheck2, ChartNoAxesCombined, FileAudio, Gauge, FileText, Hash, History, Layers, Megaphone, Mic, PhoneForwarded, Plug, Radio, ScanSearch, Settings, Users } from "lucide-react";
import { useCRM, Page, Select } from "./ui";
import { Guard, Voice } from "./aivoice/kit";
import { Playground } from "./aivoice/playground";
import { Overview, LiveCalls, CallHistory, Recordings, Transcripts, Intelligence, Appointments, Analytics } from "./aivoice/monitor";
import { Agents, AgentVersions, Knowledge, Campaigns } from "./aivoice/build";
import { NativeSpeakers } from "./aivoice/people";
import { AutomaticCalling } from "./aivoice/auto";
import { Numbers, Integrations, Costs, VoiceSettings } from "./aivoice/admin";

const SECTIONS = [
  ["Overview", Gauge, "view", Overview],
  ["Playground", Mic, "agentsTest", Playground],
  ["Native Speakers", Users, "agentsTest", NativeSpeakers],
  ["Agent Builder", Bot, "view", Agents],
  ["Agent Versions", Layers, "view", AgentVersions],
  ["Knowledge Base", BookOpen, "knowledge", Knowledge],
  ["Campaigns", Megaphone, "view", Campaigns],
  ["Automatic Calling", PhoneForwarded, "settings", AutomaticCalling],
  ["Live Calls", Radio, "view", LiveCalls],
  ["Call History", History, "view", CallHistory],
  ["Recordings", FileAudio, "recordings", Recordings],
  ["Transcripts", FileText, "transcripts", Transcripts],
  ["Call Intelligence", ScanSearch, "transcripts", Intelligence],
  ["Appointments", CalendarCheck2, "view", Appointments],
  ["Analytics", ChartNoAxesCombined, "reports", Analytics],
  ["Phone Numbers", Hash, "settings", Numbers],
  ["Provider Management", Plug, "settings", Integrations],
  ["Usage and Costs", BadgeIndianRupee, "billing", Costs],
  ["Settings", Settings, "settings", VoiceSettings],
];
export default function AiVoice() {
  const ctx = useCRM(), { user, api, workspace, setWorkspace, opts } = ctx;
  const [section, setSection] = useState(opts.section || "Overview"), [focus, setFocus] = useState(opts.focus || null), [options, setOptions] = useState(null), [error, setError] = useState("");
  const allowed = useCallback((key) => user.owner || !!user.access?.voice?.[key], [user]);
  const act = useCallback((action, x = {}) => api({ ...x, op: "aivoice", action, ...(user.owner ? { workspace: x.workspace || workspace } : {}) }), [api, user.owner, workspace]);
  const refresh = useCallback(async () => {
    try {
      setOptions(await act("options"));
      setError("");
    } catch (e) {
      setError(e.message);
    }
  }, [act]);
  useEffect(() => { setOptions(null); refresh(); }, [refresh]);
  const go = useCallback((name, target = null) => { setSection(name); setFocus(target); ctx.setError(""); document.getElementById("main-content")?.scrollTo?.(0, 0); }, []);
  const value = useMemo(() => ({ act, options, refresh, allowed, go, focus, workspace }), [act, options, refresh, allowed, go, focus, workspace]);
  const visible = SECTIONS.filter(([, , key]) => allowed(key));
  const View = (visible.find(([n]) => n === section) || visible[0])[3];
  return (
    <div className="aivoice" style={options?.workspace.accent ? { "--green": options.workspace.accent } : undefined}>
      <Page title={section} hint={options ? options.workspace.name + (options.live ? " · real calls approved" : " · simulation only") : ""}>
        {options?.superAdmin && options.workspaces.length > 1 && <Select label="Workspace" value={workspace} onChange={setWorkspace} options={options.workspaces.map((w) => ({ value: w.id, label: w.name + (w.status === "suspended" ? " (suspended)" : "") }))} />}
      </Page>
      <nav className="tabs vnav" aria-label="AI Voice sections">
        {visible.map(([n, Icon]) => <button key={n} className={n === section ? "active" : ""} aria-current={n === section ? "page" : undefined} onClick={() => go(n)}><Icon size={16} />{n}</button>)}
      </nav>
      {error && <div role="alert" className="warning">{error}<button className="btn" onClick={refresh}>Try again</button>{user.owner && workspace !== "main" && <button className="btn" onClick={() => setWorkspace("main")}>Open main workspace</button>}</div>}
      {options && <Voice.Provider value={value}><Guard key={section + workspace + (focus?.id || "")}><View /></Guard></Voice.Provider>}
    </div>
  );
}
