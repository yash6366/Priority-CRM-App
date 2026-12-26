import { useState, useEffect } from "react";
import { LogOut, KeyRound, Copy, ShieldCheck, ArrowRight } from "lucide-react";
import { useCRM, Field, Modal } from "./components/ui";
export async function auth(action, params = {}) {
  const response = await fetch("/api/auth", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Priority": "1" },
    body: JSON.stringify({ ...params, action }),
  });
  const data = await response.json();
  if (!response.ok) throw Error(data.error || "Please try again.");
  return data;
}
export function Login({ ready, done, business, count }) {
  const view = ready ? "login" : "setup";
  const [busy, B] = useState(false),
    [message, M] = useState("");
  const [branding, setBranding] = useState(null);
  useEffect(() => {
    fetch("/api/branding")
      .then((r) => (r.ok ? r.json() : null))
      .then((b) => {
        if (b) {
          setBranding(b);
          if (b.companyName) document.title = b.companyName + " · " + (b.appName || "Priority CRM");
        }
      })
      .catch(() => {});
  }, []);
  const first = view === "setup",
    normal = view === "login";
  const field = (name, label, type, attrs = {}) => (
    <Field name={label}>
      <input
        name={name}
        type={type || "text"}
        required
        maxLength={220}
        {...attrs}
      />
    </Field>
  );
  async function submit(e) {
    e.preventDefault();
    M("");
    B(true);
    try {
      const data = Object.fromEntries(new FormData(e.currentTarget));
      if (!normal && data.password !== data.again)
        throw Error("The passwords must match.");
      delete data.again;
      if (first)
        data.services = data.services
          .split("\n")
          .map((s) => s.trim())
          .filter(Boolean);
      await auth(view, data);
      await done();
    } catch (e) {
      M(e.message);
    } finally {
      B(false);
    }
  }
  return (
    <div
      className="access-screen"
      data-theme={branding?.themeDefault || "light"}
      style={branding?.accent ? { "--green": branding.accent } : undefined}
    >
      <section className="access-wrap">
        <div className="access-mark">
          <img
            src={branding?.logoUrl || "/logo.png"}
            alt={branding?.companyName || "Priority Ads Agency"}
          />
        </div>
        <form key={view} className="panel stack access-panel" onSubmit={submit}>
          <h1>
            {first
              ? "Set up your business"
              : (branding?.companyName ? `Sign in to ${branding.companyName}` : "Welcome back")}
          </h1>
          <p>
            {first
              ? "Create the first account for this workspace. It will become the business owner."
              : (branding?.loginTagline || "Sign in to your private workspace.")}
          </p>
          {first && (
            <>
              <div className="formgrid">
                {field("name", "Business name", "text", {
                  maxLength: 72,
                  autoComplete: "organization",
                  defaultValue: business,
                })}
                {field("owner", "Owner name", "text", {
                  maxLength: 55,
                  autoComplete: "name",
                })}
              </div>
              {count > 0 && (
                <small>
                  {count} custom workflow{count === 1 ? "" : "s"} will be
                  installed in this workspace.
                </small>
              )}
              <Field name="Products or services · one per line">
                <textarea
                  name="services"
                  required
                  rows={2}
                  defaultValue={"General enquiry"}
                />
              </Field>
            </>
          )}
          {field("email", "Email", "email", { autoComplete: "username" })}
          {field(
            "password",
            normal ? "Password" : "Choose a password · 10+ characters",
            "password",
            {
              maxLength: 160,
              minLength: 10,
              autoComplete: normal ? "current-password" : "new-password",
            },
          )}
          {!normal &&
            field("again", "Confirm password", "password", {
              maxLength: 160,
              minLength: 10,
              autoComplete: "new-password",
            })}
          {message && (
            <div className="warning" role="alert">
              {message}
            </div>
          )}
          <button disabled={busy} className="primary">
            {busy
              ? "Please wait…"
              : first
                ? "Create owner account"
                : "Sign in"}
            <ArrowRight />
          </button>
          {!first && <small>First time here, or forgot your password? Ask your admin for a temporary password.</small>}
        </form>
        <small>
          <ShieldCheck size={15} /> Private installation
        </small>
      </section>
    </div>
  );
}
const hoursLeft = (until) => Math.max(0, Math.ceil((until - Date.now()) / 3600000));
export const signInState = (s) => ({ none: "No password yet", temporary: "Temporary password · " + hoursLeft(s?.until) + " h left", locked: "Locked" })[s?.state] || "";
/** Gives a person a temporary password. The same step starts, resets and unlocks an account. */
export function TemporaryPassword({ member, state, close }) {
  const { run, notify, busy } = useCRM(), [given, setGiven] = useState(null), locked = state === "locked", first = !state || state === "none";
  if (given)
    return (
      <div className="stack">
        <p>Give this to <b>{member.name}</b> privately. They sign in with <b>{member.email}</b> and this password.</p>
        <Field name="Temporary password"><input readOnly value={given.password} onFocus={(e) => e.target.select()} /></Field>
        <button className="btn" onClick={() => run(async () => { await navigator.clipboard.writeText(given.password); notify("Copied"); })}><Copy />Copy</button>
        <p><b>They must set their own password within 24 hours.</b> The CRM reminds them. Otherwise the account locks and you have to unlock it. It is not shown again. No email was sent.</p>
        <button className="primary" onClick={close}>Done</button>
      </div>
    );
  return (
    <div className="stack">
      <p><b>{member.name}</b> · {member.email}</p>
      <p>{locked ? "This account is locked, because no own password was set within 24 hours. Unlocking gives a new temporary password." : first ? "This person has no password yet." : "The present password stops working and this person is signed out everywhere."}</p>
      <button className="primary" disabled={busy} onClick={() => run(async () => setGiven(await auth("temporary", { id: member.id })))}><KeyRound />{locked ? "Unlock and give a temporary password" : first ? "Give a temporary password" : "Reset to a temporary password"}</button>
    </div>
  );
}
/** Stays on screen until the own password is set. */
export function PasswordReminder({ until, open }) {
  const [, tick] = useState(0);
  useEffect(() => { const t = setInterval(() => tick((n) => n + 1), 60000); return () => clearInterval(t); }, []);
  if (!until) return null;
  const h = hoursLeft(until);
  return <div className="warning between" role="alert" data-testid="password-reminder"><span><b>Set your own password.</b> You are using a temporary one. Your account locks in {h <= 1 ? "less than an hour" : h + " hours"}.</span><button className="primary" onClick={() => open("password")}>Set my password</button></div>;
}
export function AccessTools({ action, member }) {
  const { run, notify, close, busy, user, refreshUser } = useCRM(), [state, setState] = useState(null);
  useEffect(() => { if (action === "temporary") auth("team").then((r) => setState(r.people[member.id]?.state || "none"), () => setState("none")); }, []);
  if (action === "temporary")
    return <Modal title={state === "locked" ? "Unlock account" : "Temporary password"}>{state && <TemporaryPassword member={member} state={state} close={close} />}</Modal>;
  const temporary = !!user.temporaryUntil;
  return (
    <Modal title={temporary ? "Set your own password" : "Change password"}>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          const p = Object.fromEntries(new FormData(e.currentTarget));
          run(async () => {
            if (p.password !== p.again)
              throw Error("New passwords must match.");
            await auth("password", {
              current: p.current,
              password: p.password,
            });
            close();
            notify("Password changed. Other sessions signed out.");
            await refreshUser();
          });
        }}
      >
        <Field name={temporary ? "Temporary password" : "Current password"}>
          <input
            name="current"
            type="password"
            autoComplete="current-password"
            required
          />
        </Field>
        <Field name="New password · 10+ characters">
          <input
            name="password"
            minLength={10}
            maxLength={160}
            type="password"
            autoComplete="new-password"
            required
          />
        </Field>
        <Field name="Confirm password">
          <input
            name="again"
            type="password"
            minLength={10}
            maxLength={160}
            autoComplete="new-password"
            required
          />
        </Field>
        <button className="primary" disabled={busy}>
          Update password
        </button>
      </form>
    </Modal>
  );
}
export function SessionButtons() {
  const { run, open, busy } = useCRM();
  return (
    <div className="buttons">
      <button className="btn" disabled={busy} onClick={() => open("password")}>
        <KeyRound />
        Change password
      </button>
      <button
        className="btn"
        disabled={busy}
        onClick={() =>
          run(async () => {
            await auth("logout");
            window.location.replace("/");
          })
        }
      >
        <LogOut />
        Sign out
      </button>
    </div>
  );
}
