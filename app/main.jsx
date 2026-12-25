import { createRoot } from "react-dom/client";
import { useState, useEffect } from "react";
import { auth, Login } from "./auth";
import App from "./crm-app";
import "./styles/globals.css";
import "./styles/calls.css";
import "./styles/studio.css";
import "./styles/login.css";
import "./styles/voice.css";
if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("/service-worker.js", { scope: "/" }).catch(() => {});
  });
}
function Root() {
  const [state, S] = useState(null),
    [err, E] = useState("");
  async function refresh() {
    E("");
    try {
      S(await auth("status"));
    } catch (e) {
      E(e.message);
    }
  }
  useEffect(() => {
    refresh();
  }, []);
  useEffect(() => {
    if (!state?.user) return;
    const recheck = async () => {
      try {
        const data = await auth("status");
        if (data.user?.userId !== state.user.userId) location.reload();
      } catch {}
    };
    const i = setInterval(recheck, 60000);
    window.addEventListener("focus", recheck);
    return () => {
      clearInterval(i);
      window.removeEventListener("focus", recheck);
    };
  }, [state]);
  if (err)
    return (
      <div className="loading">
        {err}
        <button className="btn" onClick={refresh}>
          Retry
        </button>
      </div>
    );
  if (!state) return <div className="loading">Opening workspace…</div>;
  return state.user ? (
    <App signedIn={state.user} externalEnabled={state.external} />
  ) : (
    <Login
      ready={state.ready}
      business={state.business}
      count={state.workflowCount}
      done={refresh}
    />
  );
}
createRoot(document.getElementById("root")).render(<Root />);
