// Calling windows in the customer's time zone.
export const DEFAULT_ZONE = "Asia/Kolkata";
// Default permitted band under India's TCCCPR 2018 time-band schedule. Live calls never go outside it.
export const LEGAL_HOURS = { from: "10:00", to: "21:00" };
const formats = new Map();
export function validZone(zone) {
  try {
    new Intl.DateTimeFormat("en", { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}
/** Local weekday (0 = Sunday), minutes since midnight and date for a moment. */
export function local(at, zone = DEFAULT_ZONE) {
  if (!formats.has(zone)) formats.set(zone, new Intl.DateTimeFormat("en-GB", { timeZone: zone, weekday: "short", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }));
  const p = Object.fromEntries(formats.get(zone).formatToParts(at).map((x) => [x.type, x.value]));
  return { day: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(p.weekday), minutes: +p.hour * 60 + +p.minute, date: `${p.year}-${p.month}-${p.day}` };
}
export const minutes = (s) => +s.slice(0, 2) * 60 + +s.slice(3);
export const period = (at) => local(at).date.slice(0, 7);
/** Combines several {from,to,days?} windows into the hours when all of them are open. */
export const intersect = (...windows) => ({
  from: Math.max(...windows.map((w) => minutes(w.from))),
  to: Math.min(...windows.map((w) => minutes(w.to))),
  days: windows.reduce((d, w) => (w.days ? d.filter((x) => w.days.includes(x)) : d), [0, 1, 2, 3, 4, 5, 6]),
});
export const isOpen = (at, w, zone) => {
  const l = local(at, zone);
  return w.days.includes(l.day) && l.minutes >= w.from && l.minutes < w.to;
};
/** The next permitted moment at or after `at`, or null when the windows never overlap. */
export function nextOpen(at, w, zone) {
  if (w.from >= w.to || !w.days.length) return null;
  let t = at;
  for (let i = 0; i < 24; i++) {
    const l = local(t, zone);
    if (w.days.includes(l.day) && l.minutes < w.to) {
      if (l.minutes >= w.from) return t;
      t += (w.from - l.minutes) * 60000 - (t % 60000);
    } else t += (1440 - l.minutes) * 60000 - (t % 60000);
  }
  return null;
}
/** The next moment that suits both the chosen hours and, for an Indian number, the legal band in India,
 *  whatever time zone was chosen. Null when they never meet. */
export function nextAllowed(at, w, zone, phone) {
  const legal = String(phone).startsWith("91") ? intersect(LEGAL_HOURS) : null;
  for (let i = 0, t = at; i < 20; i++) {
    const a = nextOpen(t, w, zone);
    if (a === null || !legal) return a;
    t = nextOpen(a, legal, DEFAULT_ZONE);
    if (t === a) return t;
  }
  return null;
}
const dayMs = 86400000;
export function startOfLocalDay(at, zone = DEFAULT_ZONE) {
  return at - local(at, zone).minutes * 60000 - (at % 60000);
}
const words = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12,
  ಒಂದು: 1, ಎರಡು: 2, ಮೂರು: 3, ನಾಲ್ಕು: 4, ನಾಲ್ಕಕ್ಕೆ: 4, ನಾಲ್ಕ್: 4, ಐದು: 5, ಆರು: 6, ಹತ್ತು: 10, ಹನ್ನೊಂದು: 11, ಹನ್ನೆರಡು: 12,
  एक: 1, दो: 2, तीन: 3, चार: 4, पाँच: 5, पांच: 5, छह: 6, दस: 10, ग्यारह: 11, बारह: 12, నాలుగు: 4, நான்கு: 4, നാല്: 4 };
const tomorrow = /tomorrow|ನಾಳೆ|कल|రేపు|நாளை|നാളെ|उद्या/i;
const today = /today|ಇವತ್ತ|ಇಂದು|आज|ఈరోజు|இன்று|ഇന്ന്/i;
const weekdays = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
/** Reads simple spoken times such as "tomorrow at four". Returns null when unsure, so the agent asks. */
export function spokenTime(text, now, zone = DEFAULT_ZONE) {
  const s = String(text).toLowerCase();
  let hour = null, minute = 0;
  const digits = s.match(/(?:^|[^\d])(\d{1,2})(?![\d,]*\d)(?:[:.](\d{2}))?\s*(am|pm|a\.m|p\.m)?/);
  if (digits) {
    hour = +digits[1];
    minute = +(digits[2] || 0);
    if (digits[3]?.startsWith("p") && hour < 12) hour += 12;
    if (digits[3]?.startsWith("a") && hour === 12) hour = 0;
  } else for (const token of s.split(/[^\p{L}\p{M}]+/u)) if (Object.hasOwn(words, token)) hour = words[token];
  if (hour === null || hour > 23 || minute > 59) return null;
  // People rarely mean 4 in the morning when they say "four".
  if (hour >= 1 && hour <= 7 && !/\bam\b|morning|ಬೆಳಗ್ಗೆ|ಬೆಳಿಗ್ಗೆ|सुबह/.test(s)) hour += 12;
  const base = startOfLocalDay(now, zone);
  let add = null;
  if (tomorrow.test(s)) add = 1;
  else if (today.test(s)) add = 0;
  else {
    const d = weekdays.findIndex((w) => s.includes(w));
    if (d >= 0) add = (d - local(now, zone).day + 7) % 7 || 7;
  }
  if (add === null) return null;
  const at = base + add * dayMs + (hour * 60 + minute) * 60000;
  return at > now ? at : null;
}
