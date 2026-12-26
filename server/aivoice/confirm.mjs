// Checks important details with the customer before anyone relies on them.
//
// Budget, phone number, name, an appointment, and any business term the recogniser was unsure of are read back once.
// Only the customer's "yes" to that question counts, and it is found again in the saved transcript (agreedTurn in
// evidence.mjs), so nothing else in the system can mark a detail as agreed. An unclear request to stop calls and any
// talk of paying are put to the customer or a person; neither is ever decided by a model.
import { VOCABULARY } from "../../app/voice-vocabulary.mjs";
import { LINES } from "../../app/voice-config.mjs";
import { QUESTION, budgetNow, isNo, isYes, nameNow, phoneNow, remember, examine, servicesOf } from "./evidence.mjs";
import { local } from "./time.mjs";
import { plain } from "./facts.mjs";

const line = (s, key, values = {}) => Object.entries(values).reduce((t, [k, v]) => t.replaceAll("{" + k + "}", () => v), LINES[s.lang][key] || LINES.English[key]);
const kannada = (s) => s.lang.startsWith("Kannada");
/** How a term is written in a question: places in the customer's script, services and initials as the CRM names them. */
const shown = (s, name) => {
  const v = VOCABULARY.find((x) => x.name === name);
  return v?.kind === "place" && kannada(s) && !/\b[A-Z]{2}/.test(name) ? v.say[0] : name;
};
const pays = /\b(i'?ll|i will|we'?ll|we will|going to|can) (pay|transfer|send (the )?(money|amount|advance))\b|(ಪೇಮೆಂಟ್|payment|ದುಡ್ಡು|ಹಣ|ಅಡ್ವಾನ್ಸ್|advance|amount|ಅಮೌಂಟ್)[^.?!]{0,30}(ಮಾಡ್ತ|ಮಾಡುತ್ತ|ಹಾಕ್ತ|ಹಾಕುತ್ತ|ಕೊಡ್ತ|ಕೊಡುತ್ತ|ಕಳಿಸ್ತ|ಕಳುಹಿಸುತ್ತ)(ೀನಿ|ೇನೆ|ೀವಿ|ೇವೆ)|(पेमेंट|पैसे|एडवांस)[^.?!]{0,30}(करूँगा|करूंगा|करूंगी|दूंगा|दूंगी|भेज)/i;
/** "Don't call now" or "why do you keep calling": perhaps a request to stop for good, perhaps not. */
const maybeStop = /ಯಾಕೆ[^.?!]{0,25}(ಕರೆ|ಕಾಲ್|call|ಫೋನ್)|(ತೊಂದರೆ|ಡಿಸ್ಟರ್ಬ್|disturb)[^.?!]{0,12}(ಕೊಡ|ಮಾಡ)ಬೇಡ|\bwhy (do|are) you (keep )?call|\bstop (disturb|bother)|परेशान मत|बार.?बार (कॉल|फोन)/i;
export const notNow = /(^|\s)(ಈಗ|ಇವಾಗ|ಇವತ್ತು|ಸದ್ಯ)(\s|$)|\b(now|today|right now|at the moment)\b|(अभी|आज)(\s|$)/i;

/** Digits in groups, so that they are read slowly: 98450 12345. */
export const spokenPhone = (n) => n.slice(0, 5) + " " + n.slice(5);
const DAYS = {
  English: [["today", "tomorrow", "the day after tomorrow"], ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"], ["in the morning", "in the afternoon", "in the evening", "at night"], (d, p, t) => `${d} at ${t} ${p}`],
  Kannada: [["ಇವತ್ತು", "ನಾಳೆ", "ನಾಡಿದ್ದು"], ["ಭಾನುವಾರ", "ಸೋಮವಾರ", "ಮಂಗಳವಾರ", "ಬುಧವಾರ", "ಗುರುವಾರ", "ಶುಕ್ರವಾರ", "ಶನಿವಾರ"], ["ಬೆಳಿಗ್ಗೆ", "ಮಧ್ಯಾಹ್ನ", "ಸಂಜೆ", "ರಾತ್ರಿ"], (d, p, t) => `${d} ${p} ${t} ಗಂಟೆ`],
  Hindi: [["आज", "कल", "परसों"], ["रविवार", "सोमवार", "मंगलवार", "बुधवार", "गुरुवार", "शुक्रवार", "शनिवार"], ["सुबह", "दोपहर", "शाम", "रात"], (d, p, t) => `${d} ${p} ${t} बजे`],
};
/** A moment in the customer's language, so that they hear what was understood: "ನಾಳೆ ಸಂಜೆ 4 ಗಂಟೆ". "" when the language has no wording yet. */
export function spokenWhen(at, now, zone, lang) {
  const d = DAYS[lang === "Kannada-English" ? "Kannada" : lang];
  if (!d) return "";
  const a = local(at, zone), n = local(now, zone), ahead = Math.round((Date.parse(a.date) - Date.parse(n.date)) / 86400000), h = Math.floor(a.minutes / 60), m = a.minutes % 60;
  const day = ahead < 3 ? d[0][ahead] : d[1][a.day] + (ahead > 6 ? " " + a.date.slice(8) : "");
  const part = d[2][h < 12 ? 0 : h < 16 ? 1 : h < 20 ? 2 : 3];
  return d[3](day, part, (h % 12 || 12) + (m ? ":" + String(m).padStart(2, "0") : ""));
}

/** Terms the voice engine found in the sound, kept beside the words that were heard. */
export function likelyTerms(given) {
  return (Array.isArray(given) ? given : []).slice(0, 3).flatMap((x) => {
    const v = VOCABULARY.find((w) => w.name === x?.name), heard = String(x?.heard || "").slice(0, 80);
    return v && heard ? [{ heard, name: v.name, kind: v.kind, fit: Number(x.fit) || 0 }] : [];
  });
}
/** A note for the language model and the search: what was probably meant. The words on record do not change. */
export const meaning = (turn) => (turn?.likely || []).reduce((t, l) => (t.includes(l.heard) ? t.replace(l.heard, () => l.name) : t + " " + l.name), turn?.text || "");

/**
 * Called for each customer sentence that no fixed rule has answered. Returns { say } to read something back,
 * { note } to tell the model what was just settled, or null. `s.checking` is the question that is open.
 */
export function check(s) {
  const turn = s.turns.at(-1), said = plain(turn.text), open = s.checking, asked = (s.checked ||= []);
  s.checking = null;
  const ask = (field, value, say, extra = {}) => {
    asked.push(field + ":" + value);
    s.checking = { field, value, ...extra };
    return { say };
  };
  const isNew = (field, value) => !asked.includes(field + ":" + value);
  const question = QUESTION.test(said);

  // A phone number is often given in two breaths, or misheard. It is only read back when it has ten digits.
  const phone = phoneNow(s.turns);
  if (phone?.value && phone.turn === s.turns.length && isNew("phone", phone.value)) return ask("phone", phone.value, line(s, "phoneAsk", { phone: spokenPhone(phone.value) }));
  if (phone?.partial && phone.turn === s.turns.length && (s.badPhone = (s.badPhone || 0) + 1) < 3) return { say: line(s, "phoneAgain") };

  const budget = budgetNow(s.turns);
  if (budget?.value && budget.turn === s.turns.length && isNew("budget", budget.value) && !question) {
    const amount = budget.values.map((n) => n.toLocaleString("en-IN")).join(kannada(s) ? " ರಿಂದ " : " to ");
    // Said again with "yes" or in answer to the read-back: that is the agreement.
    if (!(open?.field === "budget" && isYes(said))) return ask("budget", budget.value, line(s, budget.status === "approximate" ? "budgetAbout" : "budgetAsk", { amount }));
  }
  const name = nameNow(s.turns);
  if (name?.turn === s.turns.length && isNew("name", name.value) && !question) return ask("name", name.value, line(s, "nameAsk", { name: name.value }));

  if (open) {
    if (isYes(said)) {
      if (open.field === "term") remember(s, examine({ [open.kind === "place" ? "city" : "service"]: open.value }, s.turns, servicesOf(s)).facts);
      return { note: "The customer has just confirmed: " + { term: "they said " + open.value, budget: "their budget is " + open.value + " rupees", phone: "their phone number", name: "their name is " + open.value }[open.field] + ". Thank them in two or three words and ask the next thing you still need to know. Do not repeat it." };
    }
    if (isNo(said)) {
      s.denied = [...(s.denied || []), open.field + ":" + open.value];
      // "No" alone: ask again. "No, 30,000" was handled above or is answered by the model.
      if (said.trim().split(/\s+/).length <= 3) return { say: line(s, "sayAgain") };
    }
  }

  // Asked only when it matters: a wish or a place. A question is answered with the likely meaning instead.
  const doubt = (turn.likely || []).find((l) => ["service", "place"].includes(l.kind) && isNew("term", l.name));
  if (doubt && !question && !isNo(said)) return ask("term", doubt.name, line(s, "termAsk", { term: shown(s, doubt.name) }), { kind: doubt.kind });

  if (pays.test(said) && !s.paid) {
    s.paid = true;
    (s.review ||= []).push("The customer spoke about paying: “" + turn.text.slice(0, 160) + "”. Nothing was recorded as promised or paid. Please confirm it with them.");
    s.unanswered.push(turn.text.slice(0, 300));
    return { say: line(s, "payment") };
  }
  return null;
}
/** Whether to ask if calls should stop for good. A clear request never comes here: it is obeyed at once. */
export const unsureStop = (said) => maybeStop.test(plain(said));
