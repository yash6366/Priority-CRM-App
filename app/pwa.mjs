let promptEvent = null;
const listeners = new Set();
const publish = () => listeners.forEach((listener) => listener(promptEvent));

if (typeof window !== "undefined") {
  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    promptEvent = event;
    publish();
  });
  window.addEventListener("appinstalled", () => {
    promptEvent = null;
    publish();
  });
}

export function subscribeInstallPrompt(listener) {
  listeners.add(listener);
  listener(promptEvent);
  return () => listeners.delete(listener);
}

export function clearInstallPrompt() {
  promptEvent = null;
  publish();
}
