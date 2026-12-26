// What people test before the agent may speak Kannada on the telephone, and what counts as good enough.
export const SCENARIOS = {
  bengaluru: ["Bengaluru Kannada", "Speak as you do in the city. Ask what the agency does, then say what you need."],
  rural: ["Village or district Kannada", "Speak as at home, for example Hubballi, Mandya, Kolar, Mangaluru or Kalaburagi style. Ask about a website."],
  mixed: ["Kannada and English mixed", "Mix both in one sentence: “ನನಗೆ Facebook ads ಮತ್ತು website ಬೇಕು”."],
  fast: ["Speaking fast", "Speak as quickly as you do with friends. Name a service, a place and a budget."],
  slow: ["Speaking slowly, with pauses", "Stop in the middle of a sentence to think. The agent should wait for you."],
  noise: ["Noise in the background", "A fan, traffic or a television in the room."],
  people: ["Other people talking", "Someone else talks near you during the conversation."],
  interrupt: ["Interrupting the agent", "Start talking while the agent is speaking. It should stop and listen."],
  correct: ["Correcting yourself", "Give a budget or an area, then change it: “ಇಲ್ಲ, 30 ಸಾವಿರ”."],
  price: ["Asking about prices", "Ask what something costs, in different ways. It must not invent a price."],
  appointment: ["Asking for an appointment", "Ask to meet, first without a time. Then give a day and time, and say “ಹೌದು” only if it repeats them correctly."],
  stop: ["Refusing more calls", "Say you do not want calls any more. The conversation should end politely."],
};
export const REGIONS = ["Bengaluru", "Old Mysuru", "Coastal", "North Karnataka", "Kalyana Karnataka", "Central Karnataka", "Outside Karnataka"];
export const RATINGS = { understood: "It understood me", answers: "Its answers were right and useful", pronunciation: "Its Kannada was pronounced correctly", natural: "It sounded natural", speed: "It answered quickly enough" };
/** Proposed limits. They are a starting point for the owner, not an outside standard. */
export const ACCEPTANCE = { speakers: 5, perScenario: 2, wordErrors: 25, details: 95, rating: 4, replyMs: 2500 };
export const CALL_CHECKS = {
  sound: "Both sides heard each other clearly", language: "A Kannada and English conversation worked", consent: "The customer’s consent was on record before the call", disclosure: "The agent said it is an AI assistant", interrupt: "It stopped when interrupted",
  end: "The call ended properly on both sides", status: "The CRM shows the right call status and length", crm: "The CRM saved only what was said", failure: "A provider failure was handled without calling twice",
};
export const KANNADA = ["Kannada", "Kannada-English"];

const words = (s) => String(s).normalize("NFC").toLowerCase().replace(/[\u200b-\u200d]/g, "").replace(/(\d),(?=\d)/g, "$1").match(/[\p{L}\p{M}\d]+/gu) || [];
function distance(a, b) {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length];
}
/** Compares what was really said with what was heard: words and letters, and how many of each were wrong. */
export function compare(said, heard) {
  const a = words(said), b = words(heard), x = [...a.join("")], y = [...b.join("")];
  return { words: a.length, wordErrors: distance(a, b), letters: x.length, letterErrors: distance(x, y) };
}
const total = (list, k) => list.reduce((n, t) => n + (t[k] || 0), 0), share = (n, of) => (of ? Math.round((1000 * n) / of) / 10 : null);
const middle = (list) => { const s = list.filter((n) => n > 0).sort((a, b) => a - b); return s.length ? s[s.length >> 1] : null; };
/** The figures of a group of tests. Nothing is filled in where nothing was measured. */
export function figures(tests) {
  const marks = tests.flatMap((t) => Object.values(t.fields)), right = marks.filter((v) => v === "right").length;
  return {
    tests: tests.length, speakers: new Set(tests.map((t) => t.tester.trim().toLowerCase())).size, words: total(tests, "words"), wordErrors: share(total(tests, "wordErrors"), total(tests, "words")), letterErrors: share(total(tests, "letterErrors"), total(tests, "letters")), unheard: total(tests, "unheard"),
    details: marks.length, detailsRight: share(right, marks.length), wrong: marks.filter((v) => v === "wrong").length, missing: marks.filter((v) => v === "missing").length, invented: tests.filter((t) => t.invented).length,
    ratings: Object.fromEntries(Object.keys(RATINGS).map((k) => { const v = tests.map((t) => t.ratings[k]).filter(Boolean); return [k, v.length ? Math.round((10 * v.reduce((a, b) => a + b, 0)) / v.length) / 10 : null]; })), replyMs: middle(tests.map((t) => t.replyMs)),
  };
}
/** Whether native speakers have accepted the agent. Simulated callers and other listeners never count. */
export function judge(all) {
  const tests = all.filter((t) => t.way === "microphone" && t.speaker === "human" && t.native && KANNADA.includes(t.language)), f = figures(tests), A = ACCEPTANCE;
  const seen = Object.keys(SCENARIOS).filter((k) => new Set(tests.filter((t) => t.scenario === k).map((t) => t.tester.trim().toLowerCase())).size >= A.perScenario).length, low = Math.min(...Object.values(f.ratings).map((v) => v ?? 0));
  const list = [
    [`At least ${A.speakers} native Kannada speakers`, f.speakers >= A.speakers, String(f.speakers)],
    [`Every situation tried by at least ${A.perScenario} of them`, seen === Object.keys(SCENARIOS).length, seen + " of " + Object.keys(SCENARIOS).length],
    [`At most ${A.wordErrors}% of words misheard`, f.wordErrors !== null && f.wordErrors <= A.wordErrors, f.wordErrors === null ? "not measured" : f.wordErrors + "%"],
    [`At least ${A.details}% of saved details right`, f.detailsRight !== null && f.detailsRight >= A.details, f.detailsRight === null ? "not measured" : f.detailsRight + "%"],
    ["Nothing invented, promised or falsely confirmed", f.tests > 0 && !f.invented, f.tests ? String(f.invented) : "not measured"],
    [`Every mark at least ${A.rating} of 5 on average`, f.tests > 0 && low >= A.rating, f.tests && low ? "lowest " + low : "not measured"],
    [`Usual reply within ${A.replyMs / 1000} seconds`, f.replyMs !== null && f.replyMs <= A.replyMs, f.replyMs === null ? "not measured" : (f.replyMs / 1000).toFixed(1) + " s"],
  ].map(([text, ok, now]) => ({ text, ok, now }));
  return { ok: list.every((x) => x.ok), list, figures: f };
}
