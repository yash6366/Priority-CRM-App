"use client";
import { useState, useEffect, useRef, useMemo } from "react";
import {
  Layers3,
  SlidersHorizontal,
  LayoutDashboard,
  MessagesSquare,
  UsersRound,
  Columns3,
  SquareCheckBig,
  Phone,
  CalendarDays,
  Plug,
  Users,
  Search,
  Bell,
  Plus,
  ChevronDown,
  X,
  PanelLeft,
  Menu,
  ChartNoAxesCombined,
  BookOpen,
  Settings,
  Command,
  ChevronsUpDown,
  Send,
  Activity,
  Database,
  Building2,
  PanelLeftClose,
  Radio,
  BriefcaseBusiness,
  Bot,
  ShieldCheck,
  Download,
  Headset,
} from "lucide-react";
import { Context, Brand, Avatar, Empty } from "./components/ui";
import {
  channels,
  startOfDay,
  day,
  csv,
  services,
  uid,
  fresh,
} from "./crm-utils.mjs";
import { normalizeStudioConfig, pipelineOf } from "./config-studio.mjs";
import Dashboard from "./components/dashboard";
import {
  Leads,
  Inbox,
  Tasks,
  Calls,
  Planner,
  Team,
  Templates,
  Connections,
} from "./components/pages";
import Studio, { WorkflowDesk } from "./components/studio";
import AiVoice from "./components/ai-voice";
import LeadDesk from "./components/lead-desk";
import Businesses from "./components/businesses";
import { MAIN_WORKSPACE } from "./voice-config.mjs";
import { inBusiness, openBusiness, setOpenBusiness } from "./open-business.mjs";
import Forms from "./components/forms";
import { clearInstallPrompt, subscribeInstallPrompt } from "./pwa.mjs";
import { createRealtimeClient } from "@neon/realtime/client";
const menu = [
  [
    "Workspace",
    [
      ["Dashboard", LayoutDashboard],
      ["Lead desk", Headset],
      ["Inbox", MessagesSquare],
      ["Leads", UsersRound],
      ["Pipeline", Columns3],
      ["Workflows", Layers3],
      ["Tasks", SquareCheckBig],
      ["Calls", Phone],
      ["AI Voice", Bot],
    ],
  ],
  [
    "Engagement",
    [
      ["Social planner", CalendarDays],
      ["Quick replies", BookOpen],
      ["Reports", ChartNoAxesCombined],
    ],
  ],
  [
    "Management",
    [
      ["CRM Studio", SlidersHorizontal],
      ["Channels", Plug],
      ["Team", Users],
      ["Businesses", Building2],
    ],
  ],
];
async function api(data) {
  const r = await fetch("/api/crm", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Priority": "1" },
    body: JSON.stringify(inBusiness(data)),
  });
  if (!r.headers.get("content-type")?.includes("application/json"))
    throw Error("Sign in to your private site and refresh to continue.");
  if (r.status === 401) {
    location.reload();
    throw Error("Sign in again.");
  }
  const result = await r.json();
  if (!r.ok) throw Error(result.error || "Could not save. Please refresh.");
  return result;
}
const sorted = (a, b) => b.created - a.created;
export default function App({ signedIn, externalEnabled }) {
  const [now, tick] = useState(0),
    [data, setData] = useState([]),
    [live, setLive] = useState(null),
    [page, setPage] = useState("Dashboard"),
    [opts, setOpts] = useState({}),
    [modal, setModal] = useState(null),
    [days, setDays] = useState(14),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [toast, setToast] = useState(""),
    [mobile, setMobile] = useState(false),
    [compact, setCompact] = useState(false),
    [installPrompt, setInstallPrompt] = useState(null),
    [lastSynced, setLastSynced] = useState(0),
    [serial, setSerial] = useState(1);
  const lock = useRef(false),
    timer = useRef(null),
    init = useRef(false);
  useEffect(() => {
    return subscribeInstallPrompt(setInstallPrompt);
  }, []);
  const today = startOfDay(now);
  const superAdmin = !!live?.user?.owner;
  // The server decides which business is open and sends only its records.
  const workspace = live?.user?.business || MAIN_WORKSPACE;
  async function switchBusiness(id) {
    if (lock.current || id === workspace) return;
    const before = openBusiness();
    setOpenBusiness(id);
    close();
    if (await run(load)) return go("Dashboard");
    // Refused, for example because it was deactivated: stay where we were.
    setOpenBusiness(before);
  }
  const identity = live?.user || signedIn;
  const profile = data.find((r) => r.kind === "profile");
  const studioRecord = data.find((r) => r.kind === "studio_config");
  const studioConfig = useMemo(
    () => normalizeStudioConfig(studioRecord?.config),
    [studioRecord],
  );
  const pipeline = useMemo(() => pipelineOf(studioConfig), [studioConfig]);
  const notifications = useMemo(
    () => data.filter((r) => r.kind === "notification").sort((a, b) => b.created - a.created),
    [data],
  );
  const [theme, setTheme] = useState(() => localStorage.getItem("crm_theme") || "light");
  const company = profile?.config || {
    name: studioConfig.branding.companyName || "Your business",
    owner: identity.name || "Owner",
    services,
    accent: studioConfig.branding.accent || "#057861",
  };
  useEffect(() => {
    document.title = (studioConfig.branding.companyName || company.name) + " · " + (studioConfig.branding.appName || "Priority CRM");
    if (studioConfig.branding.faviconUrl) {
      let link = document.querySelector("link[rel='icon']");
      if (!link) {
        link = document.createElement("link");
        link.rel = "icon";
        document.head.appendChild(link);
      }
      link.href = studioConfig.branding.faviconUrl;
    }
  }, [company.name, studioConfig.branding.companyName, studioConfig.branding.appName, studioConfig.branding.faviconUrl]);
  const user = identity.owner ? { ...identity, name: company.owner } : identity;
  const connections = live?.channels || [];
  function notify(s) {
    setToast(s);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setToast(""), 3600);
  }
  async function run(fn) {
    if (lock.current) return false;
    lock.current = true;
    setBusy(true);
    setError("");
    try {
      await fn();
      return true;
    } catch (e) {
      setError(e.message || "Could not complete the action.");
      return false;
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  function close() {
    setError("");
    setModal(null);
  }
  function open(type, item, extra) {
    setError("");
    setMobile(false);
    setModal({ type, item, extra });
  }
  function go(name, o = {}) {
    setPage(name);
    setSerial((n) => n + 1);
    setOpts(o);
    close();
    setMobile(false);
    window.scrollTo(0, 0);
  }
  async function load() {
    const asked = openBusiness();
    let s;
    try {
      s = await api({ op: "start" });
    } catch (e) {
      // The remembered business is not one of this account any more. Start with the one the server chooses.
      if (live || !asked || !/not a member|suspended|not exist/i.test(e.message)) throw e;
      setOpenBusiness("");
      return load();
    }
    // The Super Admin works in one business at a time as well.
    if (s.user.owner && !s.user.business) {
      setOpenBusiness(MAIN_WORKSPACE);
      return load();
    }
    let cursor = s.next;
    while (cursor) {
      let chunk = await api({ op: "load", after: cursor });
      s.records.push(...chunk.records);
      cursor = chunk.next;
    }
    // Another business was opened while this was loading. Its own answer counts.
    if (openBusiness() !== asked) return;
    if (!asked) setOpenBusiness(s.user.business);
    setLive({ user: s.user, channels: s.channels, actions: s.actions });
    setData(s.records);
    setLastSynced(Date.now());
  }
  useEffect(() => {
    if (init.current) return;
    init.current = true;
    tick(Date.now());
    run(load);
  }, []);
  useEffect(() => {
    const canRealtime =
      live?.user?.userId &&
      live?.user?.realtimeAvailable &&
      live?.user?.access?.scope === "all" &&
      Object.values(live?.user?.access?.modules || {}).every((m) => m.read);
    if (!canRealtime) return;
    let active = true;
    let client;
    let subscription;
    let renewalTimer;
    let retryDelay = 1000;
    let realtimeUrl = "";
    const scheduleRenewal = (expiresAt) => {
      clearTimeout(renewalTimer);
      renewalTimer = setTimeout(
        renew,
        Math.max(0, expiresAt - Date.now() - 10000),
      );
    };
    const renew = async () => {
      try {
        const next = await api({ op: "live" });
        if (next.url !== realtimeUrl)
          throw Error("Realtime endpoint changed; reload the workspace.");
        const { url, ...sealedQuery } = next;
        await subscription.renew(sealedQuery);
        retryDelay = 1000;
        setError("");
        scheduleRenewal(next.expiresAt);
      } catch (e) {
        if (!active) return;
        setError("Live updates need to reconnect: " + e.message);
        renewalTimer = setTimeout(renew, retryDelay);
        retryDelay = Math.min(retryDelay * 2, 30000);
      }
    };
    async function connect() {
      try {
        const first = await api({ op: "live" });
        if (!active) return; // also when another business was opened meanwhile
        realtimeUrl = first.url;
        const { url, ...sealedQuery } = first;
        client = createRealtimeClient({ url });
        subscription = client.subscribe(sealedQuery);
        subscription.onChange((snapshot) => {
          if (snapshot.status === "error")
            setError("Live updates stopped; periodic sync remains available.");
          if (!active || !Array.isArray(snapshot.data)) return;
          try {
            setData(
              snapshot.data.map((row) => ({
                ...JSON.parse(row.data),
                id: row.id,
                kind: row.kind,
                rev: row.rev,
              })),
            );
            setLastSynced(Date.now());
          } catch (e) {
            setError("Live update data could not be read: " + e.message);
          }
        });
        scheduleRenewal(first.expiresAt);
      } catch (e) {
        if (active)
          setError("Live updates unavailable; periodic sync remains active.");
        console.error("Neon Realtime connection failed", e);
      }
    }
    connect();
    return () => {
      active = false;
      clearTimeout(renewalTimer);
      subscription?.unsubscribe();
      client?.close();
    };
  }, [live?.user?.userId, live?.user?.realtimeAvailable, live?.user?.business, live?.user?.access]);
  useEffect(() => {
    const t = setInterval(() => tick(Date.now()), 30000);
    function key(e) {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        if (!lock.current && !document.querySelector("dialog[open]"))
          open("search");
      }
      if (e.key === "Escape") setMobile(false);
    }
    window.addEventListener("keydown", key);
    return () => {
      clearInterval(t);
      window.removeEventListener("keydown", key);
    };
  }, []);
  useEffect(() => {
    if (!live) return;
    let refreshing = false;
    const refresh = async () => {
      if (
        refreshing ||
        lock.current ||
        document.visibilityState !== "visible" ||
        document.querySelector("dialog[open]")
      )
        return;
      refreshing = true;
      try {
        await load();
      } catch {
        // Keep the current workspace visible when a background refresh fails.
      } finally {
        refreshing = false;
      }
    };
    const interval = setInterval(refresh, 60000);
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      clearInterval(interval);
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [!!live]);
  const byId = useMemo(
    () => Object.fromEntries(data.map((r) => [r.id, r])),
    [data],
  );
  const groups = useMemo(() => {
    const rows = (k) => data.filter((r) => r.kind === k).sort(sorted);
    const leads = rows("lead").filter((l) => !l.archived);
    const msgs = rows("msg"),
      messages = {};
    for (const m of msgs) (messages[m.lead] ??= []).push(m);
    const threads = leads
      .filter((l) => messages[l.id])
      .map((lead) => {
        const last = messages[lead.id][0];
        return {
          lead,
          last,
          unread: last.dir === "in" && last.created > (lead.readAt || 0),
        };
      })
      .sort((a, b) => sorted(a.last, b.last));
    const members = rows("member");
    return {
      leads,
      allLeads: rows("lead"),
      threads,
      messages,
      members,
      owners: {
        me: company.owner,
        ...Object.fromEntries(members.map((p) => [p.id, p.name])),
      },
      tasks: rows("task").sort((a, b) => a.done - b.done || a.due - b.due),
      calls: rows("call"),
      posts: rows("post"),
      notes: rows("note"),
      designs: rows("blueprint"),
      boards: rows("workflow"),
      workitems: rows("workitem"),
      snippets: rows("snippet"),
    };
  }, [data]);
  const { threads, tasks, posts, owners } = groups;
  const alerts =
    tasks.filter((t) => !t.done && t.due < today + day).length +
    posts.filter((p) => !p.published && p.due && p.due < now).length;
  const unread = threads.filter((t) => t.unread).length;
  function merge(saved) {
    const ids = new Set(saved.map((r) => r.id));
    setData((prev) => [...saved, ...prev.filter((r) => !ids.has(r.id))]);
  }
  function save(row, success = "Saved", after) {
    return run(async () => {
      const saved = (await api({ op: "save", data: row })).saved;
      merge(saved);
      close();
      if (success) notify(success);
      after?.(saved[0]);
    });
  }
  function remove(row) {
    return run(async () => {
      await api({ op: "remove", id: row.id, rev: row.rev });
      setData((prev) => prev.filter((r) => r.id !== row.id));
      close();
      notify("Removed");
    });
  }
  function external(payload, success, after) {
    return run(async () => {
      const account = connections.find(
        (c) => c.name === payload.channel,
      )?.account;
      const result = await api({ ...payload, account });
      await load();
      close();
      notify(
        payload.op === "sync"
          ? result.added + " new or updated records"
          : success,
      );
      after?.();
    });
  }
  // Module permissions from the server (missing = legacy full access). The server enforces them too.
  const can = (module, action) =>
    !!user?.owner || user?.access?.modules?.[module]?.[action] !== false;
  function exportLeads(list) {
    return run(async () => {
      // The server re-checks export permission and scope; only leads it returns are exported.
      const allowed = new Set(
        (await api({ op: "export", kind: "leads" })).records.map((r) => r.id),
      );
      download(list.filter((l) => allowed.has(l.id)));
    });
  }
  function download(leads) {
    const items = leads.map((l) => [
      l.name,
      l.phone,
      l.company,
      l.email,
      l.city,
      l.channel,
      l.service,
      l.stage,
      l.value,
      owners[l.owner],
      l.permission,
      l.tags,
      new Date(l.created).toISOString(),
    ]);
    const blob = new Blob(
      [
        "\ufeff" +
          csv([
            [
              "Name",
              "Phone",
              "Company",
              "Email",
              "City",
              "Channel",
              "Service",
              "Stage",
              "Value",
              "Owner",
              "Permission",
              "Tags",
              "Created",
            ],
            ...items,
          ]),
      ],
      { type: "text/csv;charset=utf-8;" },
    );
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "Priority-Leads.csv";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }
  async function installApp() {
    if (!installPrompt) return;
    await installPrompt.prompt();
    await installPrompt.userChoice;
    clearInstallPrompt();
  }
  if (!live && error)
    return (
      <main>
        <div className="warning">
          {error}
          <button className="btn" onClick={() => location.reload()}>
            Reload
          </button>
        </div>
      </main>
    );
  if (!now || !live)
    return (
      <div className="loading">
        <img src="/logo.png" width="160" alt="Priority Ads Agency" />
        Opening Priority CRM…
      </div>
    );
  const ctx = {
    ...groups,
    externalEnabled,
    profile,
    studioRecord,
    studioConfig,
    pipeline,
    notifications,
    theme,
    toggleTheme: () => {
      const next = theme === "dark" ? "light" : "dark";
      setTheme(next);
      localStorage.setItem("crm_theme", next);
    },
    company,
    byId,
    now,
    today,
    days,
    setDays,
    page,
    opts,
    open,
    close,
    go,
    modal,
    save,
    remove,
    busy,
    error,
    user,
    workspace,
    business: workspace,
    setWorkspace: switchBusiness,
    switchBusiness,
    refreshUser: () => load().catch(() => {}),
    connections,
    external,
    exportLeads,
    can,
    notify,
    run,
    api,
    merge,
    load,
    actions: live?.actions || [],
    setError,
  };
  return (
    <Context.Provider value={ctx}>
      <div
        data-theme={theme}
        className={
          "app " + (mobile ? "shown " : "") + (compact ? "compact" : "")
        }
        style={{
          "--green": studioConfig.branding.accent || company.accent,
          "--pale": (studioConfig.branding.accent || company.accent) + "12",
        }}
      >
        <a className="skiplink" href="#main-content">Skip to content</a>
        {mobile && (
          <button
            className="shade"
            aria-label="Close menu"
            onClick={() => setMobile(false)}
          />
        )}
        <aside>
          <div className="logo">
            <button onClick={() => go("Dashboard")}>
              <img
                alt={studioConfig.branding.companyName || company.name}
                src={studioConfig.branding.logoUrl || "/logo.png"}
              />
            </button>
            <button
              className="icon mobileonly"
              aria-label="Close menu"
              onClick={() => setMobile(false)}
            >
              <X />
            </button>
          </div>
          <button className="workspace" onClick={() => open("workspace")}>
            <span className="office">
              <Building2 />
            </span>
            <div className="grow">
              <b>{company.name}</b>
              <small>{user.businesses?.length > 1 ? "Change business" : "Live workspace"}</small>
            </div>
            <ChevronsUpDown size={15} />
          </button>
          <nav aria-label="Main navigation">
            {menu.map(([label, links]) => {
              const modKey = {
                Leads: "leads",
                Pipeline: "pipeline",
                Workflows: "workflows",
                Tasks: "tasks",
                Calls: "calls",
                Inbox: "inbox",
                "Social planner": "social",
                Reports: "reports",
                "AI Voice": "aivoice",
              };
              const visibleLinks = links.filter(([n]) => {
                if (n === "CRM Studio") return user.owner || user.admin;
                if (n === "Businesses") return user.owner;
                if (n === "Lead desk") return can("leads", "read");
                if (["Leads", "Tasks", "Calls", "Inbox", "Workflows", "Social planner"].includes(n) && !can(modKey[n], "read")) return false;
                if (n === "AI Voice") return studioConfig.modules?.aivoice?.enabled === true && (user.owner || user.access?.voice?.view);
                const k = modKey[n];
                return !k || studioConfig.modules?.[k]?.enabled !== false;
              });
              if (!visibleLinks.length) return null;
              return (
                <div key={label} className="navgroup">
                  <h3>{label}</h3>
                  {visibleLinks.map(([n, Icon]) => {
                    const k = modKey[n];
                    const display = (k && studioConfig.modules?.[k]?.label) || n;
                    return (
                      <button
                        key={n}
                        className={n === page ? "current" : ""}
                        aria-current={n === page ? "page" : undefined}
                        onClick={() => go(n)}
                      >
                        <Icon size={19} />
                        {display}
                        {n === "Inbox" && unread > 0 && (
                          <span className="badge">{unread}</span>
                        )}
                      </button>
                    );
                  })}
                </div>
              );
            })}
          </nav>
          <button className="account" onClick={() => open("workspace")}>
            <Avatar name={user.name} />
            <div className="grow">
              <b>{user.name}</b>
              <small>{user.role}</small>
            </div>
            <Settings size={18} />
          </button>
        </aside>
        <div className="screen">
          <header>
            <button
              className="icon mobileonly"
              onClick={() => setMobile(true)}
              aria-expanded={mobile}
              aria-label="Menu"
            >
              <Menu />
            </button>
            <button
              className="icon deskonly"
              onClick={() => setCompact(!compact)}
              aria-label="Toggle sidebar"
            >
              <PanelLeft />
            </button>
            <span className="vline deskonly" />
            <b className="crumb">{page}</b>
            <button
              className="search"
              onClick={() => open("search")}
              aria-label="Search"
            >
              <Search size={17} />
              <span>Search anything...</span>
              <kbd>Ctrl K</kbd>
            </button>
            <button
              className="icon"
              aria-label="Toggle theme"
              title={theme === "dark" ? "Switch to light theme" : "Switch to dark theme"}
              onClick={ctx.toggleTheme}
            >
              {theme === "dark" ? "☀️" : "🌙"}
            </button>
            <button
              className="icon bell"
              aria-label="Notifications"
              onClick={() => open("alerts")}
            >
              <Bell size={20} />
              {(alerts > 0 || notifications.some((n) => !n.read)) && <i />}
            </button>
            <span className="vline" />
            <button
              className="mode live"
              onClick={() => open("workspace")}
              title={
                lastSynced
                  ? "Workspace last refreshed " +
                    new Date(lastSynced).toLocaleTimeString()
                  : "Workspace data"
              }
            >
              <Database size={15} />
              Live data
              <ChevronDown size={15} />
            </button>
            {installPrompt && (
              <button className="btn installapp" onClick={installApp}>
                <Download size={16} />
                Install app
              </button>
            )}
          </header>
          <main id="main-content" key={workspace + serial} tabIndex={-1}>
            {error && !modal && (
              <div role="alert" className="warning">
                {error}
                <button className="icon" onClick={() => setError("")}>
                  <X />
                </button>
              </div>
            )}
            {page === "Dashboard" ? (
              <Dashboard />
            ) : page === "Inbox" ? (
              <Inbox />
            ) : page === "Leads" || page === "Pipeline" ? (
              <Leads board={page === "Pipeline"} />
            ) : page === "Lead desk" ? (
              <LeadDesk />
            ) : page === "Businesses" && user.owner ? (
              <Businesses />
            ) : page === "CRM Studio" && (user.owner || user.admin) ? (
              <Studio />
            ) : page === "Workflows" ? (
              <WorkflowDesk />
            ) : page === "Tasks" ? (
              <Tasks />
            ) : page === "Calls" ? (
              <Calls />
            ) : page === "AI Voice" && studioConfig.modules?.aivoice?.enabled ? (
              <AiVoice />
            ) : page === "Social planner" ? (
              <Planner />
            ) : page === "Quick replies" ? (
              <Templates />
            ) : page === "Channels" ? (
              <Connections />
            ) : page === "Reports" ? (
              <Dashboard reports />
            ) : (
              <Team />
            )}
          </main>
        </div>
        {modal && <Forms key={modal.type + (modal.item?.id || "")} />}
        {busy && <div className="progress" />}
        {toast && (
          <div role="status" className="toast">
            {toast}
          </div>
        )}
      </div>
    </Context.Provider>
  );
}
