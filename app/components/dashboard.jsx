import { useState } from "react";
import {
  UsersRound,
  BriefcaseBusiness,
  Target,
  IndianRupee,
  TrendingUp,
  TrendingDown,
  CalendarCheck2,
  Check,
  Plus,
  Clock3,
  CircleCheck,
  Phone,
  Download,
} from "lucide-react";
import {
  day,
  startOfDay,
  fmt,
  date,
  money,
  channels,
  colors,
  stages,
  time,
  relative,
} from "../crm-utils.mjs";
import { Brand, Avatar, Add, Empty, useCRM, Period, Page, Stage } from "./ui";
const accents = ["#069a76", "#4585f6", "#9261e9", "#ed942a"];
function path(points) {
  return points
    .map(([x, y], i) => {
      if (!i) return "M" + x + "," + y;
      const [a, b] = points[i - 1];
      return (
        " C" +
        (a + (x - a) * 0.44) +
        "," +
        b +
        " " +
        (x - (x - a) * 0.44) +
        "," +
        y +
        " " +
        x +
        "," +
        y
      );
    })
    .join("");
}
function Spark({ n, arr }) {
  const max = Math.max(...arr, 1),
    min = Math.min(...arr);
  const d = path(
    arr.map((a, i) => [
      (i * 94) / (arr.length - 1),
      34 - ((a - min) * 29) / (max - min || 1),
    ]),
  );
  return (
    <svg className="spark" viewBox="0 0 94 40" preserveAspectRatio="none">
      <defs>
        <linearGradient id={"c" + n} x1="0" x2="0" y1="0" y2="1">
          <stop stopColor={accents[n]} stopOpacity=".2" />
          <stop offset="1" stopColor={accents[n]} stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={d + "L94,40L0,40Z"} fill={"url(#c" + n + ")"} />
      <path
        d={d}
        stroke={accents[n]}
        strokeLinecap="round"
        strokeWidth="2"
        fill="none"
      />
    </svg>
  );
}
function Plot({ counts, qualified, start }) {
  const [tip, setTip] = useState(null);
  const max = Math.max(4, Math.ceil(Math.max(...counts) / 4 / 2) * 8);
  const pts = (a) =>
    a.map((v, i) => [(i * 600) / (a.length - 1), 200 - (v * 190) / max]);
  const d = path(pts(counts)),
    d2 = path(pts(qualified));
  const n = counts.length - 1;
  return (
    <div className="panel chart">
      <div className="panelhead">
        <h2>Lead activity</h2>
        <div className="legend">
          <span>New leads</span>
          <span>Qualified</span>
        </div>
      </div>
      <div className="plot">
        {[0, 1, 2, 3, 4].map((i) => (
          <div key={i} className="y" style={{ bottom: i * 23.75 + "%" }}>
            <span>{(max / 4) * i}</span>
          </div>
        ))}
        <svg
          viewBox="0 0 600 200"
          preserveAspectRatio="none"
          aria-label={"New leads by date: " + counts.join(", ")}
          role="img"
        >
          <defs>
            <linearGradient id="shade" x1="0" x2="0" y1="0" y2="1">
              <stop stopColor="#18b890" stopOpacity=".23" />
              <stop offset="1" stopColor="#17b98b" stopOpacity=".01" />
            </linearGradient>
          </defs>
          <path d={d + "L600 200H0Z"} fill="url(#shade)" />
          <path
            d={d}
            fill="none"
            stroke="#09a47d"
            strokeWidth="2.8"
            vectorEffect="non-scaling-stroke"
            strokeLinecap="round"
          />
          <path
            d={d2}
            fill="none"
            stroke="#9272e9"
            strokeWidth="2.4"
            vectorEffect="non-scaling-stroke"
            strokeLinecap="round"
          />
        </svg>
        <div className="xaxis">
          {counts.map((v, i) =>
            Array.from({ length: 7 }, (_, k) =>
              Math.round((n * k) / 6),
            ).includes(i) ? (
              <span key={i} style={{ left: (i / n) * 100 + "%" }}>
                {date(start + i * day)}
              </span>
            ) : null,
          )}
        </div>
        <div
          className="hit"
          onPointerMove={(e) => {
            const r = e.currentTarget.getBoundingClientRect();
            setTip(
              Math.min(
                n,
                Math.max(0, Math.round(((e.clientX - r.left) * n) / r.width)),
              ),
            );
          }}
          onPointerLeave={() => setTip(null)}
        >
          {tip !== null && tip <= n && (
            <div className="hint" style={{ left: (tip / n) * 100 + "%" }}>
              <i style={{ top: pts(counts)[tip][1] / 2 + "%" }} />
              <section
                style={{
                  right: tip > n * 0.58 ? "9px" : "auto",
                  left: tip > n * 0.58 ? "auto" : "9px",
                }}
              >
                {date(start + tip * day)}
                <br />
                {counts[tip]} new leads
                <br />
                {qualified[tip]} qualified
              </section>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
export function TaskRow({ item: t, full }) {
  const { now, today, save, open, byId, owners } = useCRM();
  return (
    <div className={"taskrow " + (t.done ? "finished" : "")}>
      <button
        aria-label={t.done ? "Reopen task" : "Complete task"}
        className="check"
        onClick={() =>
          save(
            { ...t, done: !t.done },
            t.done ? "Task reopened" : "Task completed",
          )
        }
      >
        {t.done && <Check size={14} />}
      </button>
      <button className="flat grow" onClick={() => open("task", t)}>
        <b className="truncate">{t.title}</b>
        {full && (
          <small className="truncate">
            {[byId[t.lead]?.name, owners[t.owner]].filter(Boolean).join(" · ")}
          </small>
        )}
      </button>
      <button
        className={"due " + (!t.done && t.due < now ? "late" : "")}
        onClick={() => open("task", t)}
      >
        {startOfDay(t.due) !== today && date(t.due) + " "}
        {time(t.due)}
      </button>
    </div>
  );
}
function Sources({ items }) {
  const { go } = useCRM();
  let acc = 0;
  const slices = channels.map((name, i) => {
    let n = items.filter((x) => x.channel === name).length,
      p = (n / (items.length || 1)) * 100;
    acc += p;
    return { name, n, p, c: colors[i], from: acc - p };
  });
  return (
    <div className="panel sourc">
      <div className="panelhead">
        <h2>Lead sources</h2>
      </div>
      <div className="sources">
        <div className="ring">
          <svg viewBox="0 0 120 120">
            <circle
              cx="60"
              cy="60"
              r="49"
              stroke="#f1f4f6"
              fill="none"
              strokeWidth="14"
            />
            {slices.map(
              (s) =>
                s.p > 0 && (
                  <circle
                    key={s.name}
                    transform="rotate(-90 60 60)"
                    fill="none"
                    strokeWidth="14"
                    pathLength="100"
                    strokeDasharray={Math.max(s.p - 0.65, 0.06) + " 100"}
                    strokeDashoffset={-s.from}
                    cx="60"
                    cy="60"
                    r="49"
                    stroke={s.c}
                  />
                ),
            )}
          </svg>
          <div>
            <strong>{items.length}</strong>
            <span>Total leads</span>
          </div>
        </div>
        <div className="breakdown">
          {slices.map((s) => (
            <button
              key={s.name}
              onClick={() => go("Leads", { channel: s.name, period: true })}
            >
              <Brand size={18} name={s.name} />
              <span>{s.name}</span>
              <b>{s.n}</b>
              <small>{Math.round(s.p)}%</small>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
const qualified = (l) => ["Qualified", "Proposal", "Won"].includes(l.stage);
export default function Dashboard({ reports }) {
  const {
    today,
    now,
    days,
    leads,
    open,
    go,
    threads,
    tasks,
    owners,
    members,
    exportLeads,
    api,
    user,
    notify,
    studioConfig,
  } = useCRM();
  const [insights, setInsights] = useState(null);
  const [insBusy, setInsBusy] = useState(false);
  const loadInsights = async () => {
    setInsBusy(true);
    try {
      setInsights(await api({ op: "ai", action: "employee_insights" }));
    } catch (e) {
      notify(e.message || "Could not load employee insights");
    } finally {
      setInsBusy(false);
    }
  };
  const start = today - (days - 1) * day;
  const slice = (s, d) =>
    leads.filter((l) => l.created >= s && l.created < s + d * day);
  const curr = slice(start, days),
    prev = slice(start - days * day, days);
  const stats = (a) => [
    a.length,
    a.filter((l) => !["Won", "Lost"].includes(l.stage)).length,
    a.length
      ? +((100 * a.filter((l) => l.stage === "Won").length) / a.length).toFixed(
          1,
        )
      : 0,
    a.filter((l) => l.stage === "Won").reduce((s, l) => s + l.value, 0),
  ];
  const metrics = stats(curr),
    last = stats(prev);
  const daily = Array.from({ length: days }, (_, i) =>
    slice(start + i * day, 1),
  );
  const todayTasks = tasks.filter((t) => startOfDay(t.due) === today);
  const hour = new Date(now + 19800000).getUTCHours();
  const widgets = studioConfig?.dashboard?.widgets || [];
  const widgetEnabled = (id) => {
    const w = widgets.find((x) => x.id === id);
    return w ? w.enabled !== false : true;
  };
  const widgetOrder = (id) => {
    const w = widgets.find((x) => x.id === id);
    return w ? w.order : 99;
  };
  return (
    <>
      <Page
        title={
          reports
            ? "Sales reports"
            : "Good " +
              (hour < 12 ? "morning" : hour < 17 ? "afternoon" : "evening") +
              ", " +
              user.name.split(" ")[0]
        }
        hint={
          reports
            ? "Results for leads acquired during the selected period."
            : fmt(now, {
                weekday: "long",
                day: "numeric",
                month: "long",
                year: "numeric",
              })
        }
      >
        <Period />
        {reports ? (
          <button className="primary" onClick={() => exportLeads(curr)}>
            <Download />
            Export CSV
          </button>
        ) : (
          <Add label="Add lead" click={() => open("lead")} />
        )}
      </Page>
      {(widgetEnabled("sales_performance") || widgetEnabled("lead_conversion")) && (
      <section className="metrics">
        {[UsersRound, BriefcaseBusiness, Target, IndianRupee].map((Icon, i) => {
          const diff = last[i]
            ? Math.round(((metrics[i] - last[i]) * 100) / last[i])
            : null;
          return (
            <button
              key={i}
              className={"panel kpi k" + i}
              onClick={() =>
                go(i === 1 ? "Pipeline" : "Leads", {
                  period: true,
                  stage: i >= 2 ? "Won" : "All",
                  open: i === 1,
                })
              }
            >
              <div className="kt">
                <span>
                  <Icon size={18} />
                </span>
                {
                  [
                    "Total leads",
                    "Open deals",
                    "Conversion rate",
                    "Won deal value",
                  ][i]
                }
              </div>
              <strong>
                {i === 3
                  ? money(metrics[i])
                  : metrics[i] + (i === 2 ? "%" : "")}
              </strong>
              <div className="comparison">
                {diff !== null ? (
                  <span className={diff < 0 ? "negative" : ""}>
                    {diff < 0 ? (
                      <TrendingDown size={14} />
                    ) : (
                      <TrendingUp size={14} />
                    )}
                    {Math.abs(diff)}%
                  </span>
                ) : (
                  "—"
                )}{" "}
                vs prev. {days} days
              </div>
              <Spark n={i} arr={daily.map((a) => stats(a)[i])} />
            </button>
          );
        })}
      </section>
      )}
      <section className="dashgrid">
        {widgetEnabled("pipeline_summary") && (
        <div style={{ order: widgetOrder("pipeline_summary") }}>
        <Plot
          counts={daily.map((a) => a.length)}
          qualified={daily.map((a) => a.filter(qualified).length)}
          start={start}
        />
        </div>
        )}
        {widgetEnabled("lead_conversion") && (
        <div style={{ order: widgetOrder("lead_conversion") }}>
        <Sources items={curr} />
        </div>
        )}
        {reports ? (
          <>
            <div className="panel">
              <div className="panelhead">
                <h2>Team performance</h2>
              </div>
              <div className="scroll">
                <table>
                  <thead>
                    <tr>
                      <th>Owner</th>
                      <th>Leads</th>
                      <th>Won</th>
                      <th>Revenue</th>
                    </tr>
                  </thead>
                  <tbody>
                    {Object.entries(owners).map(([k, name]) => {
                      let rows = curr.filter((l) => l.owner === k);
                      return (
                        <tr key={k}>
                          <td>{name}</td>
                          <td>{rows.length}</td>
                          <td>
                            {rows.filter((x) => x.stage === "Won").length}
                          </td>
                          <td>{money(stats(rows)[3])}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
            <div className="panel">
              <div className="panelhead">
                <h2>Pipeline by stage</h2>
              </div>
              {stages.map((s) => (
                <button
                  className="line"
                  key={s}
                  onClick={() => go("Leads", { period: true, stage: s })}
                >
                  <Stage value={s} />
                  <b>{curr.filter((l) => l.stage === s).length}</b>
                </button>
              ))}
            </div>
          </>
        ) : (
          <>
            {widgetEnabled("followup_metrics") && (
            <div className="panel" style={{ order: widgetOrder("followup_metrics") }}>
              <div className="panelhead">
                <h2>Recent conversations</h2>
                <button className="link" onClick={() => go("Inbox")}>
                  View inbox
                </button>
              </div>
              {threads.slice(0, 5).map(({ lead: l, last, unread }) => (
                <button
                  className="convo"
                  key={l.id}
                  onClick={() => go("Inbox", { active: l.id })}
                >
                  <Avatar name={l.name} channel={l.channel} />
                  <div className="grow">
                    <b>{l.name}</b>
                    <small className="truncate">
                      {last.dir === "out" ? "You: " : ""}
                      {last.body}
                    </small>
                  </div>
                  <div className="stamp">
                    {relative(last.created, now)}
                    {unread && <i />}
                  </div>
                </button>
              ))}
              {!threads.length && (
                <Empty
                  title="No conversations yet"
                  sub="Connect a channel and sync your inbox."
                  action={
                    <button className="btn" onClick={() => go("Channels")}>
                      Connect channels
                    </button>
                  }
                />
              )}
            </div>
            )}
            {widgetEnabled("task_completion") && (
            <div className="panel" style={{ order: widgetOrder("task_completion") }}>
              <div className="panelhead">
                <h2>
                  Today’s tasks{" "}
                  <small className="num">
                    {todayTasks.filter((t) => !t.done).length}
                  </small>
                </h2>
                <button className="link" onClick={() => go("Tasks")}>
                  View all
                </button>
              </div>
              {todayTasks.slice(0, 5).map((t) => (
                <TaskRow key={t.id} item={t} />
              ))}
              {!todayTasks.length && (
                <Empty Icon={CalendarCheck2} title="Nothing due today" />
              )}
              <button className="link padded" onClick={() => open("task")}>
                <Plus />
                Add task
              </button>
            </div>
            )}
          </>
        )}
      </section>
      {reports && (user?.owner || user?.access?.scope === "all") && studioConfig?.modules?.ai?.enabled !== false && (
        <section className="panel stack" style={{ marginTop: 16 }}>
          <div className="panelhead">
            <div>
              <h2>Employee Performance Insights</h2>
              <small className="muted">Advisory coaching metrics only — never used for automated employment decisions.</small>
            </div>
            <button className="btn primary" disabled={insBusy} onClick={loadInsights}>
              {insBusy ? "Loading…" : insights ? "Refresh insights" : "Load insights"}
            </button>
          </div>
          {insights && (
            <>
              <div className="notice" style={{ fontSize: 13 }}>
                <b>Advisory coaching:</b> {insights.coaching}
              </div>
              <div className="grid3">
                {(insights.metrics || []).map((m) => (
                  <div key={m.memberId} className="card">
                    <strong>{m.name}</strong> <span className="pill">{m.role}</span>
                    <div className="muted" style={{ fontSize: 13, marginTop: 6 }}>
                      Leads: {m.leadsCount} · Won: {m.wonCount} ({m.conversionRate}%)<br />
                      Calls: {m.callsCompleted} · Tasks: {m.tasksCompleted}/{m.tasksTotal} ({m.taskCompletionRate}%)
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}
        </section>
      )}
    </>
  );
}
