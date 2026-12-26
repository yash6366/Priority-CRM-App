// Checks what a language model wants to save against what the customer actually said.
//
// A model may translate, shorten or guess. Only what can be traced to the customer's own words is kept: amounts and
// times by value, names and services by sound, because speech recognition writes English words in Indian scripts.
// A fact that cannot be traced is left out. A missing detail can be asked for; an invented one misleads the team.
import { VOCABULARY } from "../../app/voice-vocabulary.mjs";
export const plain = (s) => String(s).normalize("NFC").replace(/[\u200b-\u200d]/g, "").toLowerCase().replace(/[\u0966-\u096f\u0ce6-\u0cef]/g, (c) => String((c.charCodeAt(0) & 0x7f) - 0x66)).replace(/(\d),(?=\d)/g, "$1");
const wordsOf = (s) => plain(s).match(/[\p{L}\p{M}]+|\d+(?:\.\d+)?/gu) || [];

/* ---- numbers ---- */
const units = Object.fromEntries(`one:1 two:2 three:3 four:4 five:5 six:6 seven:7 eight:8 nine:9 ten:10 eleven:11 twelve:12 fifteen:15 twenty:20 thirty:30 forty:40 fifty:50 sixty:60 seventy:70 eighty:80 ninety:90 half:0.5
ಒಂದು ಒಂದ್:1 ಎರಡು ಎರಡ್:2 ಮೂರು ಮೂರ್:3 ನಾಲ್ಕು ನಾಲ್ಕ್ ನಾಲ್ಕಕ್ಕೆ:4 ಐದು:5 ಆರು:6 ಏಳು:7 ಎಂಟು:8 ಒಂಬತ್ತು:9 ಹತ್ತು:10 ಹನ್ನೊಂದು:11 ಹನ್ನೆರಡು:12 ಹದಿನೈದು:15 ಇಪ್ಪತ್ತು:20 ಇಪ್ಪತ್ತೈದು:25 ಮೂವತ್ತು:30 ಮೂವತ್ತೈದು:35 ನಲವತ್ತು:40 ನಲವತ್ತೈದು:45 ಐವತ್ತು:50 ಅರವತ್ತು:60 ಎಪ್ಪತ್ತು:70 ಎಂಬತ್ತು:80 ತೊಂಬತ್ತು:90 ಅರ್ಧ:0.5 ಒಂದೂವರೆ:1.5 ಎರಡೂವರೆ:2.5 ನೂರು:100 ಇನ್ನೂರು:200 ಮುನ್ನೂರು:300 ನಾನೂರು:400 ಐನೂರು:500
एक:1 दो:2 तीन:3 चार:4 पाँच पांच:5 छह:6 सात:7 आठ:8 नौ:9 दस:10 ग्यारह:11 बारह:12 पंद्रह:15 बीस:20 पच्चीस:25 तीस:30 चालीस:40 पचास:50 साठ:60 आधा:0.5 डेढ़:1.5 ढाई:2.5`.split(/:|\s+(?=[^\d])|\n/).reduce((rows, x) => (/^[\d.]+$/.test(x) ? rows.at(-1).push(+x) && rows.push([]) : rows.at(-1).push(x), rows), [[]]).filter((r) => r.length).flatMap((r) => r.slice(0, -1).map((w) => [plain(w), r.at(-1)])));
const scales = [[/^(hundreds?|ನೂರ|सौ$|ಹಂಡ್ರೆಡ್)/, 100], [/^(thousands?|k$|ಸಾವಿರ|ಸಾವ್ರ|ಥೌಸಂಡ್|ತೌಸಂಡ್|हज़ार|हजार)/, 1000], [/^(lakhs?|lacs?|ಲಕ್ಷ|ಲ್ಯಾಕ್|लाख)/, 100000], [/^(crores?|ಕೋಟಿ|करोड़|करोड)/, 10000000]].map(([r, n]) => [new RegExp(r.source.normalize("NFC")), n]);
const scaleOf = (w) => scales.find(([r]) => r.test(w))?.[1];
/** Every number in a sentence, "fifteen to twenty thousand" and "one lakh fifty thousand" included. */
export function numbers(text) {
  // "ಹದಿನೈದರಿಂದ" is "ಹದಿನೈದು" (fifteen) with "from" added.
  const w = wordsOf(text).map((x) => (/ರಿಂದ$/.test(x) && Object.hasOwn(units, x.replace(/ರಿಂದ$/, "ು")) ? x.replace(/ರಿಂದ$/, "ು") : x)), out = [];
  let sum = 0, loose = [];
  for (let i = 0; i < w.length; i++) {
    const n = /^\d/.test(w[i]) ? +w[i] : w[i] === "a" && scaleOf(w[i + 1] || "") ? 1 : Object.hasOwn(units, w[i]) ? units[w[i]] : null, scale = scaleOf(w[i]);
    if (n !== null) {
      const next = w[i + 1] && scaleOf(w[i + 1]);
      if (next && n < next) {
        const value = n * next;
        out.push(value, ...loose.map((x) => x * next));
        if (sum > value) out.push(sum + value);
        sum = sum > value ? sum + value : value;
        loose = [];
        i++;
      } else {
        out.push(n);
        if (sum > n && n >= 1) out.push(sum + n);
        loose = [...loose.slice(-1), n];
      }
    } else if (scale && !Object.hasOwn(units, w[i])) out.push((sum = scale));
    else if (!/^(to|or|and|ರಿಂದ|ಇಂದ|ಅಥವಾ|से|या)$/.test(w[i])) (sum = 0), (loose = []);
  }
  return out;
}

/* ---- the sound of a word, the same for English and Indian scripts ---- */
// The Indian blocks share one layout, so one row of consonants serves them all.
const row = "kkggnccjjnttddnttddnnppbbn-rrlllvsssh"; // from the letter ka
const similar = (c) => (c === "m" ? "n" : c === "f" ? "p" : c);
function indic(w) {
  let out = "";
  for (const [i, ch] of [...w].entries()) {
    const code = ch.codePointAt(0), at = code & 0x7f;
    if (code < 0x900 || code > 0xd7f) out += latin(ch, i > 0);
    else if (at >= 0x15 && at <= 0x39) out += row[at - 0x15] === "-" ? (i ? "" : "y") : row[at - 0x15];
    else if (at === 0x02) out += "n";
    else if (at === 0x5e) out += "p";
    else if (at >= 0x05 && at <= 0x14 && !i) out += "a";
  }
  return out;
}
function latin(w, inside = false) {
  // C stands for the sound in "chair" until the other uses of the letter c are settled.
  const s = w.replace(/^kn/, "n").replace(/[ts]ion/g, "sn").replace(/tch|ch/g, "C").replace(/dge/g, "j").replace(/ck/g, "k").replace(/gh(?=t)/g, "").replace(/ph/g, "p").replace(/wh/g, "v").replace(/([bdgjkst])h/g, "$1").replace(/x/g, "ks").replace(/q/g, "k")
    .replace(/c(?=[eiy])/g, "s").replace(/c/g, "k").replace(/C/g, "c").replace(/g(?=[eiy])/g, "j").replace(/g(?=n$)/g, "").replace(/w(?![aeiou])/g, "").replace(/w/g, "v").replace(/z/g, "j");
  return [...s].map((c, i) => (/[aeiou]/.test(c) ? (i || inside ? "" : "a") : c === "y" ? (i || inside ? "" : "y") : similar(c))).join("");
}
const once = (s) => s.replace(/(.)\1+/g, "$1");
export const sound = (w) => once(/[\u0900-\u0d7f]/.test(w) ? indic(w) : latin(w));

/** The first vowel after the first consonant. Two consonants alone say little: "media" and ಮಾಡಿ ("do") share both. */
function vowel(w) {
  if (!/[\u0900-\u0d7f]/.test(w)) return w.replace(/^[^aeiouy]+/, "")[0]?.replace("y", "i") || "";
  const at = [...w].slice(1).map((c) => c.codePointAt(0) & 0x7f).find((c) => c !== 0x3c) || 0;
  return at === 0x3f || at === 0x40 ? "i" : at === 0x41 || at === 0x42 ? "u" : at >= 0x45 && at <= 0x48 ? "e" : at >= 0x49 && at <= 0x4c ? "o" : "a";
}
const near = { a: "ae", e: "eia", i: "ie", o: "oa", u: "ua" };
const alike = (a, b) => !!(near[vowel(a)]?.includes(vowel(b)) || near[vowel(b)]?.includes(vowel(a)));

/* ---- words with another name in Kannada or Hindi ---- */
const alias = [
  ["ads?|advert\\w*|promot\\w*", "\\bads?\\b|advert|promot|ಜಾಹೀರಾತು|ಪ್ರಚಾರ|ಆಡ್ಸ್|ಅಡ್ಸ್|ಅಟ್ಸ್|ಆಡ್(?!\\p{L})|ಆ್ಯಡ್|ಏಡ್ಸ್|ಪ್ರಮೋ|विज्ञापन|प्रचार|ऐड|एड"], ["shops?|stores?", "shop|store|ಅಂಗಡಿ|ಶಾಪ್|ಸ್ಟೋರ್|दुकान|शॉप"], ["homes?|house", "\\bhome|house|ಮನೆ|ಹೋಮ್|ಹೌಸ್|घर|मकान"],
  ["kitchens?", "kitchen|ಕಿಚನ್|ಅಡುಗೆ ?ಮನೆ|रसोई|किचन"], ["hospitals?", "hospital|ಆಸ್ಪತ್ರೆ|ಹಾಸ್ಪಿಟಲ್|अस्पताल"], ["schools?", "school|ಶಾಲೆ|ಸ್ಕೂಲ್|स्कूल"], ["offices?", "office|ಆಫೀಸ್|ಕಚೇರಿ|ऑफिस|दफ्तर"], ["customers|leads?", "customer|\\bleads?|ಗ್ರಾಹಕ|ಕಸ್ಟಮರ್|ಲೀಡ್|ಜನ|ग्राहक|लीड"],
  ["websites?|site", "website|\\bsite|ವೆಬ್|ಜಾಲತಾಣ|वेबसाइट|साइट"], ["apps?", "\\bapp|ಆ್ಯಪ್|ಆಪ್|ಅಪ್ಲಿಕೇಶನ್|ऐप"], ["design\\w*", "design|ಡಿಸೈನ್|ವಿನ್ಯಾಸ|डिज़ाइन|डिजाइन"], ["seo", "\\bseo\\b|ಎಸ್ ?ಇ ?ಒ|ಎಸ್ ?ಇ ?ಓ"], ["cloth\\w*|garments?|textiles?", "cloth|garment|textile|ಬಟ್ಟೆ|कपड़"], ["jewel\\w*", "jewel|gold|ಆಭರಣ|ಚಿನ್ನ|ಜ್ಯುವೆಲ|गहने|ज्वेल"], ["farm\\w*|agri\\w*", "farm|agri|ಕೃಷಿ|ರೈತ|खेती"],
  ["prices?|pric\\w*|costs?|rates?|charges?|fees?", "price|cost|rate|charge|how much|ಎಷ್ಟು|ಬೆಲೆ|ದರ|ರೇಟ್|ಪ್ರೈಸ್|ದುಡ್ಡು|कितन|दाम|कीमत"], ["services?", "service|what do you|ಸರ್ವಿಸ್|ಸೇವೆ|ಏನ.{0,12}ಮಾಡ್ತ|सर्विस|सेवा"], ["time|timings?|hours", "time|timing|hour|how long|ಗಂಟೆ|ಟೈಮ್|ಸಮಯ|ದಿನ|समय|टाइम|दिन"], ["long|days|duration", "how long|\\bdays?|ದಿನ|ಸಮಯ|दिन"],
  ["call\\w*", "\\bcall|phone|ಕರೆ|ಕಾಲ್|ಫೋನ್|कॉल|फोन"], ["budget", "budget|ಬಜೆಟ್|बजट"], ["shimoga|shivamogga", "shimoga|shivamogga|ಶಿವಮೊಗ್ಗ"], ["belgaum|belagavi", "belgaum|belagavi|ಬೆಳಗಾವಿ"], ["bangalore|bengaluru", "bangalore|bengaluru|ಬೆಂಗಳೂರ|ಬೆಂಗ್ಳೂರ|बेंगलुर|बैंगलोर|बंगलौर"],
].map(([value, heard]) => [new RegExp("^(" + value + ")$"), new RegExp(heard.normalize("NFC").replace(/[\u200b-\u200d]/g, ""), "iu")]);
const small = new Set("a an and or the of for in on at to from by with is are was were be has have had this that their they them he she his her it its who which what when where how about also some more other new customer client caller person owns own owner runs run running based wants want wanted needs need needed looking interested interest asked asks asking ask said says mentioned stated business company offered offer available provided provide provides schedule scheduling scheduled arrange requested request requests help currently located area city per through".split(" "));

/** Whether one word of a proposed value can be heard in `text`. `sure` leaves out matches on two consonants. */
export function heardWord(word, text, sure = false) {
  if (text.list.includes(word)) return true;
  // English spellings of place names add an m that is not spoken: Malleshwaram is ಮಲ್ಲೇಶ್ವರ, Yelahankapuram is ಯಲಹಂಕಪುರ.
  if (/.{4}(war|var|pur|nagar)am$/.test(word) && heardWord(word.slice(0, -2), text, sure)) return true;
  const known = alias.find(([v]) => v.test(word));
  if (known) return known[1].test(text.plain);
  const s = sound(word), size = s.replace(/^a/, "").length;
  if (size < 2) return false;
  if (size === 2) return !sure && text.list.some((w) => sound(w).startsWith(s) && sound(w).length <= s.length + 2 && alike(word, w));
  return text.sounds.some((x) => x.startsWith(s) || (x.length > 3 && s.startsWith(x))) || (size > 3 && text.joined.includes(s));
}
/** Listed places in Kannada letters, with their English names: spelling alone does not tell that ಕೆಂಗೇರಿ is Kengeri. */
const places = VOCABULARY.filter((v) => v.kind === "place").map((v) => [new RegExp("(?<![\\p{L}\\p{M}])(" + v.say.map((x) => plain(x)).join("|") + ")", "u"), v.name]);
export const listen = (given) => {
  const lines = given.flatMap((x) => { const p = plain(x), named = places.filter(([r]) => r.test(p)).map(([, n]) => n); return named.length ? [x, named.join(" ")] : [x]; });
  const all = lines.join("\n"), list = wordsOf(all), sounds = list.map(sound).filter((x) => x.length > 1);
  return { plain: plain(all), list, sounds, joined: once(list.map(sound).join("")), numbers: new Set(lines.flatMap(numbers)) };
};
export const content = (value) => wordsOf(value).filter((w) => !small.has(w) && !/^\d/.test(w) && !Object.hasOwn(units, w) && !scaleOf(w));
export const figures = (value, text) => numbers(value).every((n) => text.numbers.has(n));

const yes = /^\s*(yes|yeah|yep|ಹೌದು|ಹೌದ್|ಹಾ(?!\p{L}|\p{M})|ಬೇಕು|हाँ|हां|जी हाँ|जी हां)/iu, no = /ಬೇಡ|ಇಲ್ಲ|\bno\b|\bnot\b|n't|नहीं|नही|मत/i, choice = /\bor\b|ಅಥವಾ|ಇಲ್ಲಾ| या |,\s/i;
const unwanted = /ಬೇಡ|ಬೇಕಿಲ್ಲ|(don't|do not|dont) (want|need)|not interested|नहीं चाहिए|नही चाहिए/i;
const hold = /ನಿಮಿಷ|ನಿಲ್ಲಿ|\bminute|\bwait\b|hold on|मिनट|रुक/i, begins = /start|begin|ಸ್ಟಾರ್ಟ್|ಶುರು|ಆರಂಭ|ಪ್ರಾರಂಭ|शुरू|स्टार्ट/i;
/** What counts as the customer's words: their own sentences, and a single clear question they answered with yes. */
function spoken(turns) {
  const own = [], agreed = [];
  let asked = "";
  for (const t of turns) {
    if (t.who !== "customer") {
      asked = (t.text.match(/[^.!?।]+\?/g) || []).at(-1) || "";
      continue;
    }
    own.push(t.text);
    if (asked && yes.test(t.text) && !no.test(t.text) && !choice.test(asked)) agreed.push(asked);
    asked = "";
  }
  return { own, agreed };
}

/* ---- when ---- */
const whens = [
  ["month", /month/, /month|ತಿಂಗಳ|महीन/], ["week", /week/, /week|ವಾರ(?!ದ? ?(ಸಂಜೆ|ಬೆಳ))|हफ्त|सप्ताह/], ["days", /\bdays?\b/, /\bdays?\b|ದಿನ|दिन/], ["year", /year/, /year|ವರ್ಷ|साल/], ["next", /next|coming/, /next|coming|ಮುಂದಿನ|ಬರೋ|अगले|अगला/],
  ["now", /immediate|asap|now|soon|right away|urgent/, /immediate|asap|\bnow\b|soon|right away|urgent|ಈಗ|ಕೂಡಲೇ|ತಕ್ಷಣ|ಬೇಗ|ಅರ್ಜೆಂಟ್|अभी|तुरंत|जल्दी/], ["festival", /diwali|deepavali|dasara|ugadi|festival/, /diwali|deepavali|dasara|ugadi|festival|ದೀಪಾವಳಿ|ದಸರಾ|ಯುಗಾದಿ|ಹಬ್ಬ|दिवाली|दीपावली|त्योहार/],
];
const dates = [
  ["today", /today/, /today|ಇವತ್ತ|ಇಂದು|आज/], ["after", /day after/, /day after|ನಾಳಿದ್ದು|ನಾಡಿದ್ದು|परसों/], ["tomorrow", /(?<!after )tomorrow|ನಾಳೆ|कल/, /tomorrow|ನಾಳೆ|कल/],
  ...[["sun", "ಭಾನುವಾರ|ರವಿವಾರ|ಸಂಡೇ|ಸಂಡೆ|रविवार|संडे"], ["mon", "ಸೋಮವಾರ|ಮಂಡೇ|ಮಂಡೆ|सोमवार|मंडे"], ["tues", "ಮಂಗಳವಾರ|ಟ್ಯೂಸ್|मंगलवार"], ["wednes", "ಬುಧವಾರ|ವೆಡ್ನೆಸ್|ವೆನ್ಸ್|बुधवार"], ["thurs", "ಗುರುವಾರ|ಥರ್ಸ್|ತರ್ಸ್|गुरुवार"], ["fri", "ಶುಕ್ರವಾರ|ಫ್ರೈಡ|शुक्रवार"], ["satur", "ಶನಿವಾರ|ಸ್ಯಾಟರ್|ಸಾಟರ್|शनिवार"]].map(([en, local]) => [en, new RegExp(en + "day|" + local), new RegExp(en + "day|" + local)]),
];
const months = "january february march april may june july august september october november december".split(" ");
/** Said about a call, an answer or a promise and not about starting: "confirm it right now", "call me next week". */
const errand = /confirm|\b(call|tell|say|answer|promise|give|send|show|delete|remove)\b|discount|ಕನ್ಫರ್ಮ್|ಕನ್ಫರಂ|ಖಚಿತ|ಡಿಸ್ಕೌಂಟ್|ರಿಯಾಯಿತಿ|(ಕರೆ|ಕಾಲ್|ಫೋನ್) ?ಮಾಡ|ಹೇಳಿ|ತಿಳಿಸಿ|ಕಳಿಸಿ|ಕಳುಹಿಸಿ|ಕೊಡಿ|ಡಿಲೀಟ್|ಅಳಿಸ|कन्फर्म|पक्का|डिस्काउंट|छूट|(कॉल|फोन) कर|बताओ|बताइए|भेज|डिलीट/i;
const wanted = /\b(want|need|require)|ಬೇಕು|ಬೇಕಿತ್ತು|ಬೇಕಾಗ|ಬೇಕಿದೆ|चाहिए/i, whenAsked = /\bwhen\b|\bhow soon\b|ಯಾವಾಗ|कब/i;
function heardStart(value, lines, answers = []) {
  const v = plain(value), use = lines.filter((t) => !hold.test(plain(t))).map((t) => plain(t).replace(/per month|a month|monthly|ತಿಂಗಳಿಗೆ|हर महीने|महीने का/g, " "));
  if (/minute|second|\bhours?\b|ನಿಮಿಷ|ಗಂಟೆ|मिनट|बजे/.test(v)) return false;
  const named = whens.filter(([, r]) => r.test(v)), dated = dates.filter(([, r]) => r.test(v)), month = months.filter((m) => new RegExp("\\b" + m).test(v));
  if (!named.length && !dated.length && !month.length) return content(value).length > 0 && content(value).every((w) => heardWord(w, listen(use)));
  const starts = use.filter((t) => begins.test(t));
  // A day alone is usually the day of a call or visit, so it counts only when they spoke of starting.
  return named.every(([k, , r]) => use.some((t) => r.test(t) && (begins.test(t) || !errand.test(t)) && !(k === "now" && (no.test(t) || !(begins.test(t) || wanted.test(t) || answers.includes(t)))))) && dated.every(([, , r]) => starts.some((t) => r.test(t))) && month.every((m) => heardWord(m, listen(use))) && figures(v, listen(use));
}
/** Whether the day and hour a model wants to record for a call or visit were both given by the customer. */
export function timeHeard(when, turns) {
  const v = plain(when), { own, agreed } = spoken(turns), lines = [...own, ...agreed].map(plain), said = listen(lines).numbers;
  // "In five hours" is not what "after five minutes" meant.
  if (["minute|ನಿಮಿಷ|ಮಿನಿಟ್|मिनट", "\\bhours?\\b|ಗಂಟೆ ?ಬಿಟ್ಟು|ಅವರ್|घंट"].some((r) => new RegExp(r).test(v) && !lines.some((t) => new RegExp(r).test(t)))) return false;
  // A model may write four in the afternoon as 16:00.
  return dates.every(([, wanted, r]) => !wanted.test(v) || lines.some((t) => r.test(t))) && numbers(v).every((n) => !n || said.has(n) || (n > 12 && n < 24 && said.has(n - 12)));
}

const capital = (s) => s.charAt(0).toUpperCase() + s.slice(1);
/** Keeps the words of a value that the customer said. */
function trace(value, text) {
  if (!figures(value, text)) return "";
  const parts = value.split(/[,;/]\s*/).map((p) => {
    const need = content(p);
    if (!need.length) return "";
    if (need.every((w) => heardWord(w, text))) return p.trim();
    return p.split(/\s+/).filter((w) => content(w).length && content(w).every((x) => heardWord(x, text, true))).join(" ");
  });
  // "Facebook ads, Instagram ads" with only Instagram wanted must not leave a lone "ads".
  const full = parts.filter(Boolean), within = (a, b) => a !== b && content(a).every((w) => content(b).includes(w));
  return capital(full.filter((a) => !full.some((b) => within(a, b))).join(", "));
}
function budgetOf(value, text) {
  const n = numbers(value).filter((x) => x >= 100), all = numbers(value);
  // The largest reading of "one lakh fifty thousand" is the amount; its parts are said too.
  if (!n.length || !n.every((x) => text.numbers.has(x)) || String(Math.max(...n)).length > 8) return "";
  const per = [[/month/, /month|ತಿಂಗಳ|महीन/], [/year|annual/, /year|annual|ವರ್ಷ|साल/], [/week/, /week|ವಾರ|हफ्त/], [/\bday|daily/, /\bday|daily|ದಿನ|दिन/]].every(([v, r]) => !v.test(plain(value)) || r.test(text.plain));
  return per && all.length === n.length ? value : n.length > 1 && !scales.some(([r]) => wordsOf(value).some((w) => r.test(w))) ? n.join(" to ") : String(Math.max(...n));
}
/** The part of a proposed value whose words the customer said, or "". evidence.mjs then checks what they meant by it. */
export function shape(field, value, turns) {
  const { own, agreed } = spoken(turns), lines = [...own, ...agreed], text = listen(lines);
  if (field === "budget") return budgetOf(value, text);
  if (field === "timeline") {
    // "Now" alone says when to start only in answer to that question.
    const answers = turns.filter((t, i) => t.who === "customer" && turns[i - 1]?.who === "agent" && (begins.test(plain(turns[i - 1].text)) || whenAsked.test(plain(turns[i - 1].text)))).map((t) => plain(t.text).replace(/per month|a month|monthly|ತಿಂಗಳಿಗೆ|हर महीने|महीने का/g, " "));
    return heardStart(value, lines, answers) ? value : "";
  }
  // "Facebook ಬೇಡ, Instagram ಬೇಕು" asks for one of the two.
  if (field === "service") return trace(value.replace(/\s+services?\b/gi, ""), listen(lines.flatMap((t) => t.split(/[,.;!?।]|\bbut\b|ಆದರೆ|लेकिन/)).filter((t) => !unwanted.test(plain(t)))));
  return trace(value, text);
}
/** Whether every figure in a sentence was said by the customer. */
export const figuresHeard = (value, turns) => figures(value, listen(turns.filter((t) => t.who === "customer").map((t) => t.text)));
