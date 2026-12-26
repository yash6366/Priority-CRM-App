// The browser's side of a live conversation: microphone in, generated speech out.
// Sound travels over one connection to this CRM. Nothing is kept in the browser.
export const microphonePermission = async () => {
  if (!navigator.mediaDevices?.getUserMedia) return "unsupported";
  try {
    return (await navigator.permissions.query({ name: "microphone" })).state; // granted, denied or prompt
  } catch {
    return "prompt"; // Some browsers cannot answer before asking.
  }
};
const reasons = { NotAllowedError: "The microphone is blocked. Allow it in the browser’s address bar, then try again.", NotFoundError: "No microphone was found.", NotReadableError: "Another program is using the microphone." };
const TRIES = [500, 1500, 3000];

/** Asks for the microphone first, so nothing is started on the server if the person declines. */
export async function openMicrophone() {
  if (!navigator.mediaDevices?.getUserMedia) throw Error("This browser cannot use a microphone here. Open the CRM on its https address.");
  try {
    return await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 } });
  } catch (e) {
    throw Error(reasons[e.name] || "The microphone could not be opened.");
  }
}
/**
 * Runs one conversation. `session` comes from session_start, `stream` from openMicrophone.
 * Calls `on(event)` for every event and `on({type:"level"})` for the microphone level. Returns { stop, close }.
 */
export async function converse(session, stream, on) {
  const audio = new AudioContext(), playing = new Set();
  let socket = null, key = session.token, started = false, over = false, tries = 0, next = 0, retry = null;
  const close = () => {
    if (over) return;
    over = true;
    clearTimeout(retry);
    stream.getTracks().forEach((t) => t.stop());
    silence();
    if (socket && socket.readyState < 2) socket.close();
    audio.close().catch(() => {});
  };
  const silence = () => {
    for (const p of playing) p.stop();
    playing.clear();
    next = 0;
  };
  const play = (data) => {
    const pcm = new Int16Array(data);
    if (!pcm.length) return;
    const buffer = audio.createBuffer(1, pcm.length, session.rateOut), out = buffer.getChannelData(0), source = audio.createBufferSource();
    for (let i = 0; i < pcm.length; i++) out[i] = pcm[i] / 32768;
    source.buffer = buffer;
    source.connect(audio.destination);
    source.onended = () => playing.delete(source);
    // A small lead-in hides uneven arrival; later pieces follow without gaps.
    next = Math.max(next, audio.currentTime + 0.06);
    source.start(next);
    next += buffer.duration;
    playing.add(source);
  };
  const fail = (message) => {
    if (over) return;
    close();
    on({ type: "state", state: "failed", message });
  };
  const connect = () => {
    const opened = (socket = new WebSocket(location.origin.replace(/^http/, "ws") + session.path));
    opened.binaryType = "arraybuffer";
    opened.onopen = () => opened.send(JSON.stringify({ type: started ? "resume" : "start", id: session.id, token: key }));
    opened.onmessage = ({ data }) => {
      if (over) return;
      if (typeof data !== "string") return play(data);
      const m = JSON.parse(data);
      if (m.type === "session") {
        started = true;
        tries = 0;
        key = m.resume;
        return;
      }
      if (m.type === "clear") return silence();
      if (m.type === "ended" || (m.type === "state" && m.state === "failed")) {
        // Let the last sentence finish before the sound is closed.
        const rest = m.type === "ended" ? Math.max(0, next - audio.currentTime) * 1000 : 0;
        stream.getTracks().forEach((t) => t.stop());
        socket.onclose = null;
        setTimeout(close, rest + 100);
      }
      on(m);
    };
    opened.onclose = () => {
      if (over || opened !== socket) return;
      if (!started || tries >= TRIES.length) return fail(started ? "The connection was lost." : "The conversation could not be opened.");
      silence();
      on({ type: "state", state: "reconnecting" });
      retry = setTimeout(connect, TRIES[tries++]);
    };
  };
  try {
    await audio.audioWorklet.addModule("/microphone.js");
    await audio.resume();
    const input = audio.createMediaStreamSource(stream), tap = new AudioWorkletNode(audio, "microphone", { numberOfOutputs: 0 });
    let peak = 0, n = 0;
    tap.port.onmessage = ({ data }) => {
      if (socket?.readyState === 1 && started && socket.bufferedAmount < 64000) socket.send(data);
      for (const v of new Int16Array(data)) peak = Math.max(peak, Math.abs(v));
      if (++n % 5) return;
      on({ type: "level", level: Math.min(1, peak / 16000) });
      peak = 0;
    };
    input.connect(tap);
    stream.getAudioTracks()[0].onended = () => fail("The microphone was disconnected.");
  } catch (e) {
    close();
    throw Error("Sound could not be started in this browser.", { cause: e });
  }
  connect();
  return {
    close,
    stop: () => {
      if (socket?.readyState === 1 && started) socket.send(JSON.stringify({ type: "stop" }));
      else close();
    },
  };
}
