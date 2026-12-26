import { createContext, useContext, useEffect, useRef } from "react";
import {
  ChevronDown,
  X,
  Inbox,
  Globe2,
  Plus,
  CalendarDays,
} from "lucide-react";
import { channels } from "../crm-utils.mjs";
export const Context = createContext(null);
export const useCRM = () => useContext(Context);
export function Brand({ name, size = 20 }) {
  const i = channels.indexOf(name);
  if (i === 0)
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" aria-label={name}>
        <path fill="#19c66b" d="M2 22l1.47-5.2a10.55 10.55 0 1 1 4.1 4Z" />
        <path
          fill="#fff"
          d="M8 6.5q.6-.1.9.6l1 2.3q.13.4-.25.9l-.73.84q1.1 2.52 4.12 3.62l.97-1.2q.3-.44.83-.2l2.35 1.12q.5.2.28 1.2c-.3 1.24-1.6 2-3.07 1.67-4.14-.87-7.62-4.55-8.3-7.46Q5.8 7.7 7.4 6.6Z"
        />
      </svg>
    );
  if (i === 1)
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" aria-label={name}>
        <defs>
          <linearGradient id="ig" x1=".15" x2=".78" y1="1" y2="0">
            <stop stopColor="#ffb326" />
            <stop offset=".36" stopColor="#f74249" />
            <stop offset=".67" stopColor="#dd1987" />
            <stop offset="1" stopColor="#8540db" />
          </linearGradient>
        </defs>
        <rect x="1" y="1" width="22" height="22" rx="6" fill="url(#ig)" />
        <g stroke="white" strokeWidth="1.7" fill="none">
          <rect x="5" y="5" width="14" height="14" rx="4" />
          <circle cx="12" cy="12" r="3.4" />
        </g>
        <circle fill="white" cx="16.32" cy="7.7" r="1.1" />
      </svg>
    );
  if (i === 2)
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" aria-label={name}>
        <circle cx="12" cy="12" r="11" fill="#1877f2" />
        <path
          d="M10 23V15h-3v-3.5h3V9q0-5 5-4.7l2.3.2v3.2H16q-2 0-2 2v1.8h3.4l-.6 3.5H14v8Z"
          fill="white"
        />
      </svg>
    );
  return <Globe2 size={size} color="#8693a9" />;
}
export function Avatar({ name = "", channel, big = false }) {
  const words = name.trim().split(/\s+/).filter(Boolean);
  const letters = (words[0]?.[0] || "?") + (words[1]?.[0] || "");
  return (
    <span
      className={
        "avatar av" +
        ((name.charCodeAt(0) + name.length) % 7) +
        (big ? " big" : "")
      }
      aria-label={name || "Unknown user"}
      role="img"
    >
      {letters.toUpperCase()}
      {channel && (
        <i>
          <Brand name={channel} size={16} />
        </i>
      )}
    </span>
  );
}
export function Stage({ value }) {
  const { pipeline } = useCRM();
  return <span className={"stage s" + pipeline.tone(value)}>{value}</span>;
}
export function Select({
  value,
  onChange,
  options,
  children,
  className = "",
  label = "Choose",
  icon,
  ...rest
}) {
  return (
    <div className={"select " + className}>
      {icon}
      <select
        aria-label={label}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        {...rest}
      >
        {children ||
          options?.map((x) => (
            <option key={x.value ?? x} value={x.value ?? x}>
              {x.label ?? x}
            </option>
          ))}
      </select>
      <ChevronDown size={15} />
    </div>
  );
}
export function Empty({ title, sub, action, Icon = Inbox }) {
  return (
    <div className="empty">
      <Icon size={30} />
      <b>{title}</b>
      {sub && <p>{sub}</p>}
      {action}
    </div>
  );
}
export function Page({ title, hint, children }) {
  return (
    <div className="pageheading">
      <div>
        <h1>{title}</h1>
        {hint && <p>{hint}</p>}
      </div>
      <div className="buttons">{children}</div>
    </div>
  );
}
export function Add({ label, click, secondary }) {
  return (
    <button className={secondary ? "btn" : "primary"} onClick={click}>
      <Plus size={18} />
      {label}
    </button>
  );
}
export function Modal({ title, children, wide, close }) {
  const ctx = useCRM(),
    dialog = useRef(null);
  useEffect(() => {
    let n = dialog.current;
    n.showModal();
    return () => n.close();
  }, []);
  return (
    <dialog
      ref={dialog}
      className={wide ? "wide" : ""}
      onClick={(e) => {
        if (e.target === dialog.current && !ctx.busy) (close || ctx.close)();
      }}
      onCancel={(e) => {
        e.preventDefault();
        if (!ctx.busy) (close || ctx.close)();
      }}
    >
      <div className="dialogbox">
        <div className="modalhead">
          <h2>{title}</h2>
          <button
            type="button"
            aria-label="Close"
            disabled={ctx.busy}
            className="icon"
            onClick={close || ctx.close}
          >
            <X />
          </button>
        </div>
        <div className="modalbody">
          {ctx.error && (
            <div role="alert" className="warning">
              {ctx.error}
            </div>
          )}
          {children}
        </div>
      </div>
    </dialog>
  );
}
export function Field({ name, children, full = false }) {
  return (
    <label className={"field " + (full ? "span" : "")}>
      {name}
      {children}
    </label>
  );
}
export function Period() {
  const { days, setDays } = useCRM();
  return (
    <Select
      className="period"
      icon={<CalendarDays size={16} />}
      label="Dashboard period"
      value={days}
      onChange={(s) => setDays(+s)}
      options={[7, 14, 30].map((d) => ({
        label: "Last " + d + " days",
        value: d,
      }))}
    />
  );
}
