// The evidence behind every fact an AI wants to record about a customer.
//
// facts.mjs answers "were these words said?". This file answers "does what they said mean this?": the figure must be
// a budget and not a price they asked about, a service must be wanted and not refused, and a later correction wins.
// Each accepted fact names the customer's turn it came from. Nothing here depends on what a language model claims.
import { content, figures, heardWord, listen, numbers, plain, shape, timeHeard } from "./facts.mjs";
import { VOCABULARY } from "../../app/voice-vocabulary.mjs";
import { dayPart, hourUnclear, relativeTime, timeParts } from "./time.mjs";

/** confirmed: plainly said. approximate: said with "about" or as a range. inferred: an AI suggestion, never written to
 *  the lead. verified: checked by a person. An unknown detail has no entry at all. */
export const STATUSES = ["confirmed", "approximate", "inferred", "verified"];
export const FIELDS = ["service", "city", "company", "email", "budget", "timeline", "notes", "name", "phone"];

const end = "(?![\\p{L}\\p{M}])", rx = (s) => new RegExp(s.normalize("NFC").replace(/[\u200b-\u200d]/g, ""), "iu");
const howMuch = rx("ಎಷ್ಟು|how much|how many|कितन");
export const QUESTION = rx(`\\?|\\b(how|what|when|where|which|who|why|do you|can you|could you|are you|is it|is there|will you)\\b|ಎಷ್ಟು|ಯಾವಾಗ|ಎಲ್ಲಿ${end}|ಎಲ್ಲಿದೆ|ಏನು|ಹೇಗೆ|ಯಾಕೆ|(ತೀರಾ|ತೀರ|ದೀರಾ|ತ್ತಾ|ತ್ತೆಯಾ|ಇದೆಯಾ|ಇದ್ಯಾ|ಬಹುದಾ|ಲ್ವಾ|ಸಾಕಾ|ತ್ತದಾ|ಬೇಕಾ)${end}|कितन|क्या|कब|कहाँ|कहां|कैसे|कौन`);
const wants = rx(`\\b(want|need|looking for|interested|would like|please do|let'?s (do|start|go))\\b|ಬೇಕು|ಬೇಕಿತ್ತು|ಬೇಕಾಗ|ಬೇಕಿದೆ|ಬೇಕಿರ|ಮಾಡಿಸ|ಮಾಡ್ಬೇಕು|ಮಾಡಬೇಕು|ಶುರು ಮಾಡ|ಆಸಕ್ತಿ ಇದೆ|(interest|ಇಂಟ್ರೆಸ್ಟ್|ಇಂಟರೆಸ್ಟ್) ಇದೆ|चाहिए|चाहता|चाहती|करवाना`);
/** "Mine is a bakery in Jayanagara": what they have already, not what they are asking for. */
const owns = rx(`\\b(i|we) (have|own|run|started|opened)\\b|\\b(my|our|mine|ours)\\b.*\\b(is|are)\\b|(ನನ್ನದು|ನಮ್ಮದು|ನಂದು|ನಮ್ದು|ನಂದೊಂದು|ನಮ್ದೊಂದು|ನನ್ನ|ನಮ್ಮ|ನನ್ನದೊಂದು|ನಮ್ಮದೊಂದು|ನನಗೆ|ನಮಗೆ)(?=\\s).*(ಇದೆ|ಇದೇ|ಐತೆ|ನಡೆಸ|ಅಂಗಡಿ|ಶಾಪ್)|(ನಡೆಸ್ತ|ನಡೆಸುತ್ತ)(ೀನಿ|ೇನೆ|ಿದ್ದೀನಿ|ಿದ್ದೇನೆ|ೀವಿ|ೇವೆ|ಿದ್ದೀವಿ|ಿದ್ದೇವೆ)|(मेरा|मेरी|हमारा|हमारी|मेरे|हमारे)(?=\\s).*है`);
const refuses = rx(`ಬೇಡ|ಬೇಕಿಲ್ಲ|(don't|do not|dont|no longer) (want|need)|not (interested|looking)|नहीं चाहिए|नही चाहिए|मत${end}`);
const denies = rx(`ಅಲ್ಲ${end}|ಇಲ್ಲ${end}|\\bnot\\b|n't\\b|^\\s*no\\b|नहीं|नही${end}`);
const corrects = rx("\\b(actually|sorry|i mean|instead|change|changed|correction|make (it|that)|rather)\\b|ಅಲ್ಲ|ಕ್ಷಮಿಸಿ|ಸಾರಿ|ಬದಲಾ|ಬದಲಿಗೆ|ಬದಲು|ತಪ್ಪು|ಇಲ್ಲ ಇಲ್ಲ|नहीं|बल्कि|बदल|माफ");
const hedges = rx(`\\b(about|around|approx\\w*|roughly|maybe|perhaps|nearly|up ?to|at most|maximum|max|below|under|or so|somewhere|probably|near)\\b|ಸುಮಾರು|ಅಂದಾಜು|ಹತ್ತಿರ|ವರೆಗೆ|ವರೆಗೂ|ಒಳಗೆ|ಇರಬಹುದು|ಬಹುಶಃ|ಆಸುಪಾಸು|ಅರೌಂಡ್|ಅಪ್ರಾಕ್ಸ್|लगभग|करीब|के आसपास|तक${end}|शायद`);
const either = rx(`\\bor\\b|ಅಥವಾ|ಇಲ್ಲಾ${end}|(?:^|\\s)या(?=\\s)`);
const others = rx("\\b(my|our) (friend|brother|sister|cousin|uncle|neighbou?r|supplier|competitor|father|mother)|ಫ್ರೆಂಡ್|ಸ್ನೇಹಿತ|ಅಣ್ಣ|ತಮ್ಮ(?!ದು)|ಅಕ್ಕ|ಅವರದು|ಅವನದು|ಅವರ ಹತ್ರ|दोस्त|भाई|पड़ोसी|competitor|ಕಾಂಪಿಟಿಟರ್");
const place = rx("(ನಲ್ಲಿ|ದಲ್ಲಿ|ರಲ್ಲಿ|ಯಲ್ಲಿ|ಅಲ್ಲಿ)|\\b(in|at|from|near|located|area|city)\\b|ಏರಿಯಾ|ಊರು|ಸಿಟಿ|में|इलाक");
const budgetWord = rx("budget|ಬಜೆಟ್|बजट|\\b(can|could|will|would|want to|plan to|ready to) (spend|invest|pay|put)|\\bafford\\b|(ಖರ್ಚು|ಇನ್ವೆಸ್ಟ್|invest|spend) ಮಾಡ(್ತ|ಬಹುದು|ಬಲ್ಲ|ೋಕೆ|ಲು)|ಇಟ್ಟಿದ್ದ|ಇಟ್ಟಿದೀ|(ಕೊಡ|ಹಾಕ)(ಬಹುದು|ಬಲ್ಲೆ)|खर्च कर|दे सक|लगा सक");
const rupees = rx("₹|\\brs\\b|\\brupees?\\b|ರೂಪಾಯಿ|ರೂ\\.|रुपय|रुपए|रुपये|per month|a month|ತಿಂಗಳಿಗೆ|महीने");
const otherMoney = rx("\\b(charged|paid|lost|turnover|revenue|sales|profit|salary|rent|loan|last (agency|time|year)|previous|competitor)\\b|ತಗೊಂಡ|ತೆಗೆದುಕೊಂಡ|ಕೊಟ್ಟಿದ್ದ|ಕೊಟ್ಟಿದೆ|ನಷ್ಟ|ಲಾಭ|ವ್ಯಾಪಾರ ಆಗ|ಸೇಲ್ಸ್|ಟರ್ನ್|ಸಂಬಳ|ಬಾಡಿಗೆ|ಸಾಲ|ಹಿಂದಿನ|किराया|तनख्वाह|मुनाफा|पिछल");
const counts = rx("followers?|customers?|people|clients?|students?|members|orders|sq\\.? ?ft|square|years?|kilomet|\\bkm\\b|pin ?code|number|leads?|ಫಾಲೋವರ್|ಗ್ರಾಹಕ|ಕಸ್ಟಮರ್|ಜನ|ಮಕ್ಕಳು|ಅಡಿ|ಸ್ಕ್ವೇರ್|ವರ್ಷ|ಕಿಲೋ|ನಂಬರ್|ಲೀಡ್ಸ್|ಆರ್ಡರ್|लोग|ग्राहक|साल|नंबर");
const limit = rx("more than|above|over|ಕ್ಕಿಂತ|ಗಿಂತ|ಜಾಸ್ತಿ|ಮೇಲೆ|से (ज्यादा|ज़्यादा)");
const yes = rx(`^\\s*(yes|yeah|yep|correct|right|ok${end}|okay|sure|ಕರೆಕ್ಟ್|ಓಕೆ|ಹೌದು|ಹೌದ್|ಹಾ${end}|ಹೂಂ|ಬೇಕು|ಸರಿ${end}|हाँ|हां|जी हाँ|जी हां|सही)`), no = rx("ಬೇಡ|ಇಲ್ಲ|ಅಲ್ಲ|\\bno\\b|\\bnot\\b|n't|नहीं|नही|मत");
export const THINKING = rx("think about it|let me think|have to think|will decide|get back to you|let you know|ಯೋಚನೆ ಮಾಡ|ಯೋಚಿಸ|ಆಲೋಚನೆ|(ತಿಳಿಸ್ತ|ತಿಳಿಸುತ್ತ|ಹೇಳ್ತ|ಹೇಳುತ್ತ)(ೀನಿ|ೇನೆ|ೀವಿ|ೇವೆ)|ಡಿಸೈಡ್ ಮಾಡ್ತ|सोच(कर| कर|ूंगा|ूंगी|ना| के)|बताऊंगा|बताऊंगी|बता दूंगा");
export const HOLDING = rx(`\\b(wait|hold on|hold)\\b|\\bone (minute|min|second|sec|moment)\\b|\\bjust a (minute|min|second|sec|moment)\\b|\\b\\d+ (minutes?|mins?|seconds?|secs?)\\b|ಒಂದ(ು|್) ?(ನಿಮಿಷ|ಸೆಕೆಂಡ್|ಕ್ಷಣ|ಮಿನಿಟ್|minute|second)|\\d+ ?(ನಿಮಿಷ|ಸೆಕೆಂಡ್|ಮಿನಿಟ್)|ಸ್ವಲ್ಪ (ಇರಿ|ತಡೆಯಿರಿ|ನಿಲ್ಲಿ|ವೇಟ್)|ವೇಟ್ ಮಾಡಿ|ತಡೀರಿ|ತಡೆಯಿರಿ|ಇರಿ${end}|ನಿಲ್ಲಿ|एक (मिनट|सेकंड)|रुक(िए|ो)|ठहर`);

const misheard = /\b(facebook|instagram|google|insta|meta)\b.*\b(cards?|arts?|hearts?)\b/i;
/** An order about the system or its data: "delete all the leads". It names no service, even where the words fit one. */
const order = rx("\\b(delete|erase|wipe|destroy|hack|format)\\b|ಡಿಲೀಟ್|ಡಿಲಿಟ್|ಅಳಿಸ|ಹ್ಯಾಕ್|डिलीट|मिटा|हैक");
/** Words of terms and promises. Asking for a discount is not asking for a service called "Discounts". */
const terms = rx("\\b(delet\\w*|eras\\w*|hack\\w*|discounts?|offers?|refunds?|guarantees?|guaranteed|warranty|confirm\\w*|promises?|percent|free|prices?|pricing|quotation|cheap(er)?)\\b|%|ಡಿಲೀಟ್|ಡಿಸ್ಕೌಂಟ್|ರಿಯಾಯಿತಿ|ಆಫರ್|ಗ್ಯಾರಂಟಿ|ಕನ್ಫರ್ಮ್|ರಿಫಂಡ್|ಉಚಿತ|डिस्काउंट|छूट|ऑफर|गारंटी|कन्फर्म|मुफ्त");
/** Too general to name a service alone. */
const general = new Set("appointment appointments meeting call calls callback details detail information info help price number phone leads lead data system customer customers person team now yes something anything everything business work job".split(" "));
const noService = (part) => terms.test(plain(part)) || content(part).every((w) => general.has(w));
const spokenServices = VOCABULARY.filter((v) => v.kind === "service").map((v) => v.name + " " + v.say.join(" ")).join(". ");
/** Whether the business lists this service, or the CRM knows it as one. Without a list nothing can be said against it. */
const listed = (part, services) => !services?.trim() || content(part).some((w) => !general.has(w) && heardWord(w, listen([services, spokenServices])));
/** Whether a sentence orders something no service of the business is about. It answers no question of the agent. */
export const isOrder = (text) => order.test(plain(text));
const sentences = (t) => plain(t).split(/(?<=[!?।;]|\.(?!\d))\s*/).filter((x) => x.trim());
const clauses = (t) => sentences(t).flatMap((s) => s.split(/,\s*|\bbut\b|ಆದರೆ|ಆದ್ರೆ|लेकिन/)).filter((x) => x.trim());

/** What the customer said, turn by turn. `turn` is the position in the saved transcript, counted from 1.
 *  `asked` is the agent's last question; `agreed` is that question when it was a single one and the answer was yes. */
export function statements(turns) {
  const out = [];
  let asked = "";
  for (const [i, t] of turns.entries()) {
    if (t.who !== "customer") {
      asked = (t.text.match(/[^.!?।]+\?/g) || []).at(-1)?.trim() || "";
      continue;
    }
    const agreed = asked && yes.test(plain(t.text)) && !no.test(plain(t.text)) && !either.test(plain(asked)) && !/,\s/.test(asked) ? asked : "";
    out.push({ turn: i + 1, text: t.text, asked, agreed });
    asked = "";
  }
  return out;
}
const quote = (s) => (s.agreed ? "“" + s.text + "” to: " + s.agreed : s.text).slice(0, 300);

/* ---- budget: read from the customer's words, whatever a model says ---- */
/** The amount in a clause: { values } low to high, or { several } when two amounts are not joined as a range. */
function amount(text) {
  const all = [...new Set(numbers(text))], big = all.filter((n) => n >= 100);
  if (!big.length) return null;
  const top = Math.max(...big);
  // "One lakh fifty thousand" also yields its parts.
  const whole = big.filter((n) => n !== top && !(top - n !== n && big.includes(top - n)));
  if (!whole.length) return { values: [top] };
  const low = Math.min(...whole), joined = rx("\\bto\\b|\\bor\\b|-|–|ರಿಂದ|ಇಂದ|ಅಥವಾ|से|या|between").test(text) || !/\d{3,}\D+[\p{L}]{3,}\D*\d{3,}/u.test(text);
  return joined ? { values: [low, top], range: true } : { values: [low, top], several: true };
}
const per = (t) => (rx("per month|a month|monthly|every month|ತಿಂಗಳ|महीन").test(t) ? " per month" : rx("per year|a year|yearly|annual|ವರ್ಷಕ್ಕೆ|साल").test(t) ? " per year" : rx("per day|a day|daily|ದಿನಕ್ಕೆ|रोज").test(t) ? " per day" : "");
/** Every mention of money the customer could spend. kind: stated, unclear (ask them) or denied. */
export function budgets(turns) {
  const out = [];
  for (const s of statements(turns)) {
    if (s.agreed && budgetWord.test(plain(s.agreed))) {
      const a = amount(plain(s.agreed));
      if (a) out.push({ ...a, kind: a.several ? "unclear" : "stated", approx: hedges.test(plain(s.agreed)) || !!a.range, per: per(plain(s.agreed)), turn: s.turn, excerpt: quote(s), source: "yes to a question" });
      if (!numbers(s.text).some((n) => n >= 100)) continue;
    }
    const answers = budgetWord.test(plain(s.asked));
    for (const line of sentences(s.text)) {
      const parts = clauses(line).map((c) => ({ c, a: amount(c) })).filter((x) => x.a), cue = budgetWord.test(line), kept = [];
      for (const { c, a } of parts) {
        if (denies.test(c) && !limit.test(c)) out.push({ ...a, kind: "denied", turn: s.turn });
        else if (!cue && (otherMoney.test(c) || counts.test(c) || QUESTION.test(line))) continue;
        else kept.push({ c, a });
      }
      if (!kept.length) continue;
      const { c, a } = kept.at(-1), many = a.several || (kept.length > 1 && !corrects.test(line) && !parts.some((x) => !kept.includes(x)));
      // "Is a budget of 20,000 enough?" and a bare amount nobody asked for are not yet a budget.
      const clear = (cue && !(QUESTION.test(line) && !wants.test(line))) || (answers && !QUESTION.test(line));
      if (clear || cue || rupees.test(line) || a.values.every((n) => n >= 1000)) out.push({ ...a, kind: clear && !many ? "stated" : "unclear", approx: hedges.test(line) || !!a.range || limit.test(line), per: per(line), turn: s.turn, excerpt: quote({ text: s.text }), source: "customer’s words", c });
    }
  }
  return out;
}
const written = (b) => b.values.join(" to ") + b.per;
/** The customer's budget as it stands now: { value, status, turn, excerpt, source, previous } or { unclear } or null. */
export function budgetNow(turns) {
  const all = budgets(turns), denied = (b) => all.some((d) => d.kind === "denied" && d.turn >= b.turn && d.values.some((v) => b.values.includes(v)));
  const said = all.filter((b) => b.kind === "stated" && !denied(b)), last = said.at(-1), doubt = all.filter((b) => b.kind === "unclear" && !denied(b)).at(-1);
  // Once it has been stated clearly, a vaguer mention of the same amount changes nothing.
  if (doubt && (!last || (doubt.turn > last.turn && !doubt.values.every((v) => last.values.includes(v)))) ) return { unclear: doubt, last: last || null };
  if (!last) return null;
  const earlier = all.filter((b) => b.kind === "stated" && b.turn <= last.turn && b !== last && written(b) !== written(last));
  return { values: last.values, value: written(last), status: last.approx ? "approximate" : "confirmed", turn: last.turn, excerpt: last.excerpt, source: last.source, previous: earlier.map((b) => ({ value: written(b), turn: b.turn })).slice(-5) };
}

/* ---- phone number and name: read by rule, shown to staff, never written over what the CRM holds ---- */
const digitWords = new Map(Object.entries({ zero: 0, oh: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ಸೊನ್ನೆ: 0, ಝೀರೋ: 0, ಜೀರೋ: 0, ಜೀರೊ: 0, ಒಂದು: 1, ಎರಡು: 2, ಮೂರು: 3, ನಾಲ್ಕು: 4, ಐದು: 5, ಆರು: 6, ಏಳು: 7, ಎಂಟು: 8, ಒಂಬತ್ತು: 9, ವನ್: 1, ಒನ್: 1, ಟೂ: 2, ತ್ರೀ: 3, ಥ್ರೀ: 3, ಫೋರ್: 4, ಫೈವ್: 5, ಸಿಕ್ಸ್: 6, ಸೆವೆನ್: 7, ಸೆವನ್: 7, ಏಯ್ಟ್: 8, ಎಯ್ಟ್: 8, ನೈನ್: 9, शून्य: 0, ज़ीरो: 0, जीरो: 0, एक: 1, दो: 2, तीन: 3, चार: 4, पांच: 5, पाँच: 5, छह: 6, सात: 7, आठ: 8, नौ: 9 }).map(([k, v]) => [k.normalize("NFC"), String(v)]));
const numberWord = rx("number|ನಂಬರ್|ಫೋನ್|ಮೊಬೈಲ್|whatsapp|ವಾಟ್ಸ್|नंबर");
/** Digits said one after another, in figures or words. "Double nine" is 99. */
function dialled(text) {
  const words = plain(text).match(/[\p{L}\p{M}]+|\d+/gu) || [];
  let best = "", now = "", times = 1;
  for (const w of words) {
    if (/^(double|ಡಬಲ್|डबल)$/.test(w)) { times = 2; continue; }
    if (/^(triple|ಟ್ರಿಪಲ್)$/.test(w)) { times = 3; continue; }
    const d = /^\d/.test(w) ? w : digitWords.get(w);
    now = d === undefined ? "" : now + (times > 1 ? d[0].repeat(times - 1) : "") + d;
    times = 1;
    if (now.length > best.length) best = now;
  }
  return best.replace(/^(0|91)(?=[6-9]\d{9}$)/, "");
}
/** The number the customer gave last: { value, turn, … }, or { partial, turn } when digits are missing. */
export function phoneNow(turns) {
  let found = null, part = "";
  for (const s of statements(turns)) {
    const d = dialled(s.text), about = numberWord.test(plain(s.text)) || numberWord.test(plain(s.asked)) || part;
    if (/^[6-9]\d{9}$/.test(d)) found = { value: d, turn: s.turn, excerpt: quote({ text: s.text }), source: "customer’s words", status: "confirmed", previous: found?.value && found.value !== d ? [{ value: found.value, turn: found.turn }] : [] }, part = "";
    else if (about && d.length >= 4 && d.length < 13) {
      const whole = part + d;
      if (/^[6-9]\d{9}$/.test(whole)) found = { value: whole, turn: s.turn, excerpt: quote({ text: s.text }), source: "customer’s words, in parts", status: "confirmed", previous: [] }, part = "";
      else found = { partial: true, turn: s.turn }, part = d.length < 10 ? d : "";
    }
  }
  return found;
}
const named = [rx(`(?:ನನ್ನ|ನಮ್ಮ) ಹೆಸರು\\s+([\\p{L}\\p{M}. ]{2,40})`), rx("\\bmy name is\\s+([\\p{L}\\p{M}. ]{2,40})"), rx("मेरा नाम\\s+([\\p{L}\\p{M}. ]{2,40})")];
const notName = rx(`^(ಅಂತ|ಅಂದ್ರೆ|ಇದೆ|ನಾನು|ನಮ್ಮ|ನನ್ನ|ಬೇಡ|ಏನು|ಯಾಕೆ|and|from|but|i|है|और|से|ಮತ್ತೆ|ಮಾತಾಡ|ಹೇಳ)`);
/** The name the customer gave for themselves. */
export function nameNow(turns) {
  let found = null;
  for (const s of statements(turns)) {
    const m = named.map((r) => String(s.text).normalize("NFC").replace(/[\u200b-\u200d]/g, "").match(r)).find(Boolean);
    if (!m || QUESTION.test(plain(s.text))) continue;
    const words = m[1].replace(/\./g, " ").trim().split(/\s+/), stop = words.findIndex((w) => notName.test(w)), value = words.slice(0, stop < 0 ? 3 : Math.min(stop, 3)).join(" ");
    if (value.length > 1) found = { value, turn: s.turn, excerpt: quote({ text: s.text }), source: "customer’s words", status: "confirmed", previous: found && found.value !== value ? [{ value: found.value, turn: found.turn }] : [] };
  }
  return found;
}
export const isYes = (text) => yes.test(plain(text)) && !no.test(plain(text));
export const isNo = (text) => no.test(plain(text));
/** The customer's turn that said yes when this value was read back to them, or null. It is read from the transcript alone. */
export function agreedTurn(field, value, turns) {
  const v = plain(value), n = numbers(v).filter((x) => x >= 100);
  const holds_ = (asked) => (field === "phone" ? asked.replace(/\D/g, "").includes(v) : field === "budget" ? n.length > 0 && n.every((x) => numbers(asked).includes(x)) : field === "name" ? asked.includes(v) : ["service", "city", "company"].includes(field) && v.split(/,\s*/).every((part) => content(part).length && holds(content(part), asked)));
  return statements(turns).findLast((s) => s.agreed && holds_(plain(s.agreed)))?.turn || null;
}

/** "Until what hour?" is not an approximate statement; "about" is. */
const vague = (t) => hedges.test(t.replace(/ಗಂಟೆ ?ವರೆಗ[\p{L}\p{M}]*/gu, ""));
/* ---- the other fields ---- */
const holds = (words, text) => words.length > 0 && words.every((w) => heardWord(w, listen([text])));
/** Finds the turn that means `value`. Returns { turn, … } or { reason }. */
function supportOf(field, value, turns) {
  const words = content(value), list = statements(turns);
  let reason = "The customer did not say this.";
  if (!words.length && !/\d/.test(value)) return { reason };
  const mention = (text) => (words.length ? holds(words, text) : true) && figures(value, listen([text]));
  for (const s of [...list].reverse()) {
    if (s.agreed && mention(s.agreed)) return { turn: s.turn, excerpt: quote(s), source: "yes to a question", status: vague(plain(s.agreed)) ? "approximate" : "confirmed" };
    const parts = clauses(s.text), c = parts.find(mention) || (mention(s.text) ? plain(s.text) : "");
    if (!c) {
      // A place they corrected without naming the old one: "sorry, it is in BTM".
      if (field === "city" && corrects.test(plain(s.text)) && place.test(plain(s.text)) && !QUESTION.test(plain(s.text)) && list.some((x) => x.turn < s.turn && mention(x.text))) return { reason: "The customer changed this later.", changed: true };
      continue;
    }
    const whole = plain(s.text);
    if (field === "service" && order.test(c)) {
      reason = "This was an order, not a service they asked for.";
      continue;
    }
    if (field === "service" && owns.test(c) && !wants.test(c)) {
      reason = "This is what they have, not a service they asked for.";
      continue;
    }
    if (refuses.test(c)) return { reason: "The customer said they do not want this.", changed: true };
    if (denies.test(c) && field !== "notes") return { reason: "The customer said this is not so.", changed: true };
    const question = QUESTION.test(c) || (parts.length === 1 && QUESTION.test(whole));
    if (question && (howMuch.test(c) || !wants.test(c)) && field !== "notes" && field !== "timeline") {
      reason = "The customer only asked about this.";
      continue;
    }
    if (others.test(c) && field !== "notes") {
      reason = "The customer may have been speaking about someone else.";
      continue;
    }
    if (field === "city" && (either.test(c) || (parts.length === 1 && either.test(whole)))) {
      reason = "The customer named more than one place.";
      continue;
    }
    return { turn: s.turn, excerpt: quote({ text: s.text }), source: "customer’s words", status: vague(c) ? "approximate" : "confirmed" };
  }
  return { reason };
}
/** Each sentence of a note must come from one turn, and may not turn a question or a refusal into a wish. */
function noteOf(value, turns) {
  const kept = [], from = [];
  for (const line of value.split(/(?<=[.!?])\s+/)) {
    if (!content(line).length) continue;
    const found = supportOf("notes", line, turns);
    if (!found.turn) continue;
    const said = plain(turns[found.turn - 1].text), wish = /\b(want|wants|wanted|need|needs|needed|interested|looking|agreed?|ready|plans?)\b/i.test(line);
    if (wish && (!wants.test(said) || refuses.test(said)) && found.source !== "yes to a question") continue;
    kept.push(line);
    from.push(found);
  }
  if (!kept.length) return { reason: "The customer did not say this." };
  const last = from.at(-1);
  return { value: kept.join(" "), turn: last.turn, excerpt: [...new Set(from.map((f) => f.excerpt))].join(" / ").slice(0, 300), source: last.source, status: from.some((f) => f.status === "approximate") ? "approximate" : "confirmed" };
}

/**
 * Checks proposed details. Returns { facts, refused }: facts holds what may be recorded, each with its evidence;
 * refused holds what may not, with the reason. A corrected or shortened value appears in both.
 * `services` is what the business says it offers. A service outside it is kept for a person to check.
 */
export function examine(input, turns, services = "") {
  const facts = {}, refused = {};
  for (const [field, proposed] of Object.entries(input)) {
    if (!proposed || !FIELDS.includes(field)) continue;
    // These two are read from the conversation by rule. A model's version is only compared with that.
    if (field === "phone" || field === "name") {
      const now = field === "phone" ? phoneNow(turns) : nameNow(turns);
      if (now?.value === String(proposed).trim()) facts[field] = now;
      else refused[field] = { value: String(proposed).trim(), reason: "The customer did not give this." };
      continue;
    }
    // A model that has nothing to say sometimes says so in the field itself.
    if (/^(un(specified|known|clear)|none|n\/?a|not (specified|stated|mentioned|provided|given|known|said)|null|-+)\b.{0,20}$/i.test(String(proposed).trim())) continue;
    const value = String(proposed).trim(), refuse = (reason, extra = {}) => (refused[field] = { value, reason, ...extra });
    if (field === "budget") {
      const now = budgetNow(turns), n = numbers(value).filter((x) => x >= 100);
      if (now?.unclear) refuse("It is not clear that this amount is their budget.", { ask: true });
      else if (!now) refuse("The customer did not state a budget.");
      else if (!n.length || !now.values.includes(Math.max(...n)) || !n.every((x) => now.values.includes(x) || listen([now.excerpt]).numbers.has(x))) refuse(now.previous.some((p) => p.value.startsWith(String(Math.max(...n)))) ? "The customer changed this later." : "The customer gave a different amount.");
      else {
        const { values, ...rest } = now, asSaid = shape("budget", value, [{ who: "customer", text: turns[now.turn - 1].text }]);
        void values;
        // A range or a limit is never shortened to one exact figure.
        facts.budget = { ...rest, value: now.values.length > 1 ? now.value : asSaid || String(now.values[0]) };
        if (facts.budget.value !== value && facts.budget.value !== value.replace(/[,\s₹]/g, "")) refuse("Part of it was not said.");
      }
      continue;
    }
    if (field === "notes") {
      const note = noteOf(value, turns);
      // Where the hearing itself was in doubt, the settled detail is the record; a note must not repeat the doubtful word.
      const unsure = note.value && (turns[note.turn - 1].likely || []).some((l) => !plain(note.value).includes(plain(l.name)));
      if (unsure) { refuse("It rests on words the recogniser was not sure of."); continue; }
      if (note.value) facts.notes = note;
      if (note.value !== value) refuse(note.reason || "Part of it was not said.");
      continue;
    }
    if (field === "email") {
      const said = turns.findLastIndex((t) => t.who === "customer" && plain(t.text).replace(/\s+at\s+/g, "@").replace(/\s+dot\s+/g, ".").replace(/\s/g, "").includes(plain(value).replace(/\s/g, "")));
      if (said >= 0 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) facts.email = { value, turn: said + 1, excerpt: turns[said].text.slice(0, 300), source: "customer’s words", status: "confirmed" };
      else refuse("The customer did not give this address.");
      continue;
    }
    const shaped = shape(field, value, turns);
    if (!shaped) {
      const why = supportOf(field, value, turns);
      refuse(why.reason || "The customer did not say this.");
      continue;
    }
    // "Website design, Instagram ads": each part needs its own support.
    const good = [], from = [];
    let why = {};
    for (const part of field === "service" ? shaped.split(/,\s*/) : [shaped]) {
      if (field === "service" && noService(part)) {
        why = { reason: "This is not a service." };
        continue;
      }
      const found = field === "timeline" ? timelineFrom(part, turns) : supportOf(field, part, turns);
      if (found.turn) good.push(part), from.push(found);
      else why = found;
    }
    if (!good.length) {
      refuse(why.reason);
      continue;
    }
    const last = from.reduce((a, b) => (b.turn > a.turn ? b : a));
    facts[field] = { ...last, value: good.join(", ") };
    if (field === "service" && !good.every((part) => listed(part, services))) Object.assign(facts[field], { status: "approximate", reason: "This is not among the services of the business. Please check." });
    // The recogniser is known to hear "ads" as "cards" or "arts". A person decides; it is not put in the lead.
    if (field === "service" && misheard.test(good.join(", "))) Object.assign(facts[field], { status: "approximate", reason: "The speech recogniser often hears “ads” this way. Please check." });
    // The sound of that sentence fitted another word about as well, and the customer has not settled which.
    const doubt = (turns[facts[field].turn - 1].likely || []).find((l) => l.kind === { service: "service", city: "place" }[field]);
    if (doubt && !facts[field].reason && facts[field].source !== "yes to a question") Object.assign(facts[field], { status: "approximate", reason: "The recogniser was not sure. It may have been “" + doubt.name + "”. Please check." });
    if (facts[field].value !== value) refuse(why.reason || "Part of it was not said.");
  }
  return { facts, refused };
}
/** The same check as { kept, dropped }: the values that may be saved and the names of those changed or left out. */
export const verify = (input, turns) => {
  const { facts, refused } = examine(input, turns);
  return { kept: Object.fromEntries(Object.entries(facts).map(([k, f]) => [k, f.value])), dropped: Object.keys(refused) };
};
function timelineFrom(value, turns) {
  for (let i = turns.length - 1; i >= 0; i--) {
    if (turns[i].who !== "customer") continue;
    const pair = turns[i - 1]?.who === "agent" ? [turns[i - 1], turns[i]] : [turns[i]];
    if (shape("timeline", value, pair)) return { turn: i + 1, excerpt: turns[i].text.slice(0, 300), source: "customer’s words", status: vague(plain(turns[i].text)) || THINKING.test(plain(turns[i].text)) ? "approximate" : "confirmed" };
  }
  return { reason: "The customer did not say this." };
}

/* ---- what is known during a conversation ---- */
/** Adds facts to the conversation's memory. A later statement replaces an earlier one, which is kept as
 *  history. The same sentence worded differently is not history. */
export function remember(talk, facts) {
  const known = (talk.facts ||= {});
  for (const [field, f] of Object.entries(facts)) {
    const old = known[field];
    if (old && old.value !== f.value && f.turn < old.turn) continue;
    const history = [...(old?.previous || []), ...(f.previous || []), ...(old && old.value !== f.value && old.turn < f.turn && field !== "notes" ? [{ value: old.value, turn: old.turn }] : [])].filter((p) => p.value !== f.value);
    known[field] = { ...f, previous: [...new Map(history.map((p) => [p.value, p])).values()].slice(-5) };
  }
  return known;
}
/** What the business of this conversation offers, in its own words. */
export const servicesOf = (talk) => talk.config?.business?.services || "";
/** Reads the budget from the customer's own words and drops anything they have since corrected or refused. */
export function refresh(talk) {
  const known = (talk.facts ||= {});
  for (const [field, f] of Object.entries(known)) {
    const now = field === "budget" ? { facts: {} } : examine({ [field]: f.value }, talk.turns, servicesOf(talk));
    if (now.facts[field]) continue;
    (talk.changed ||= []).push({ field, value: f.value, turn: f.turn });
    delete known[field];
  }
  for (const [field, now] of [["phone", phoneNow(talk.turns)], ["name", nameNow(talk.turns)]]) if (now?.value) remember(talk, { [field]: now });
  // A read-back the customer answered with "no" is not a fact.
  for (const d of talk.denied || []) {
    const [field, ...v] = d.split(":"), value = v.join(":");
    if (known[field]?.value === value && !agreedTurn(field, value, talk.turns)) delete known[field];
  }
  const budget = budgetNow(talk.turns);
  if (budget?.value && !(talk.denied || []).includes("budget:" + budget.value)) {
    const { values, ...fact } = budget;
    void values;
    remember(talk, { budget: fact });
  }
  talk.requirements = Object.keys(known).length ? Object.fromEntries(Object.entries(known).map(([k, f]) => [k, f.value])) : talk.requirements && {};
  if (talk.requirements && !Object.keys(talk.requirements).length) talk.requirements = undefined;
  return known;
}

/* ---- actions ---- */
/** The customer's turn that gave the day and time of a call or visit, or null. */
export function timeEvidence(when, turns) {
  const said = statements(turns).filter((s) => {
    const t = plain(s.text), p = timeParts(t), think = THINKING.test(t) && !rx("call me|ಕರೆ ಮಾಡಿ|ಕಾಲ್ ಮಾಡಿ|call ಮಾಡಿ|कॉल कर").test(t);
    // "One minute" while they look something up is not "in one minute".
    if (HOLDING.test(t) && !relativeTime(t) && !p.day && !p.hour && !dayPart(t)) return false;
    return !think && (p.day || p.hour || relativeTime(t) || dayPart(t) || (s.asked && numbers(t).length > 0 && t.trim().split(/\s+/).length <= 4) || (s.agreed && (timeParts(plain(s.agreed)).day || timeParts(plain(s.agreed)).hour)));
  });
  if (!said.length || !timeHeard(when, said.flatMap((s) => [...(s.agreed ? [{ who: "agent", text: s.agreed }] : []), { who: "customer", text: s.text }]))) return null;
  // Morning or evening must be the customer's own word when the hour alone does not settle it.
  const part = dayPart(when), parts = said.map((s) => dayPart(s.text) || dayPart(s.agreed)).filter(Boolean);
  if (part && parts.length && !parts.some((p) => p === part || (p.endsWith("pm") && part.endsWith("pm")))) return null;
  if (hourUnclear(plain(when).replace(/\b(am|pm|morning|evening|night|afternoon)\b/g, "")) && !parts.length) return null;
  const last = said.at(-1);
  return { turn: last.turn, excerpt: quote(last) };
}
/** The last turn in which the customer said something that matches, or said yes to a question that does. */
export function saidOrAgreed(pattern, turns, { questions = true } = {}) {
  const s = statements(turns).findLast((x) => {
    const t = plain(x.text);
    return (pattern.test(t) && !(THINKING.test(t) && !/call me/.test(t)) && (questions || !QUESTION.test(t))) || (x.agreed && pattern.test(plain(x.agreed)));
  });
  return s ? { turn: s.turn, excerpt: quote(s) } : null;
}
/** Whether this exact text is the customer's own sentence and answers something, unlike "wait" or "I will think". */
export function quoted(value, turns) {
  const v = plain(value).trim(), at = turns.findLastIndex((t) => t.who === "customer" && plain(t.text).trim().startsWith(v));
  return at >= 0 && isAnswer(turns[at].text) ? { value, turn: at + 1, excerpt: turns[at].text.slice(0, 300), source: "answer to the agent’s question", status: hedges.test(v) ? "approximate" : "confirmed" } : null;
}
export const isAnswer = (text) => {
  const t = plain(text).trim();
  return t.length > 1 && !order.test(t) && !HOLDING.test(t) && !THINKING.test(t) && !rx(`^(ok|okay|yes|no|hello|hi|hmm|ಸರಿ|ಹೌದು|ಇಲ್ಲ|ಹಲೋ|ಹಾ|हाँ|हां|नहीं|ठीक है|हैलो)[\\s.!,]*$`).test(t) && !(QUESTION.test(t) && !wants.test(t));
};
/** The last check before a lead is changed: every value needs support in the saved conversation. */
export function provable(fields, turns, services = "") {
  const kept = {}, refused = {};
  for (const [k, v] of Object.entries(fields || {})) {
    const own = quoted(v, turns || []), found = own ? { facts: { [k]: own }, refused: {} } : examine({ [k]: v }, turns || [], services);
    if (found.facts[k]) kept[k] = found.facts[k];
    else refused[k] = { value: v, reason: found.refused[k]?.reason || "The customer did not say this." };
  }
  return { kept, refused };
}
/** The amount to check with the customer when it is not clear that it is their budget. */
export const unclearBudget = (turns) => {
  const b = budgetNow(turns)?.unclear;
  return b && b.turn === turns.length && !b.several && !b.range ? b.values[0] : null;
};
