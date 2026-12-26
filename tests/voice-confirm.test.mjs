// Important details are read back, and only the customer's own "yes" settles them.
import test from "node:test";
import assert from "node:assert/strict";
import { kavyaAgent } from "../app/voice-config.mjs";
import { VOCABULARY, vocabularyFor } from "../app/voice-vocabulary.mjs";
import { decide, result, start, unfinished } from "../server/aivoice/engine.mjs";
import { agreedTurn, examine, nameNow, phoneNow, provable } from "../server/aivoice/evidence.mjs";
import { meaning, spokenWhen } from "../server/aivoice/confirm.mjs";

const now = Date.parse("2026-12-26T06:00:00Z"); // Saturday, 11:30 in Bengaluru.
const talk = (language = "Kannada-English") => start({ config: kavyaAgent().config, name: "Kavya", language });
/** One customer sentence. Fixed wording is spoken as in a real conversation. */
const hear = (s, text, likely) => {
  const v = decide(s, text, now, likely);
  if (v.say) s.turns.push({ who: "agent", text: v.say });
  return v;
};
const ads = [{ heard: "ಫೇಸ್ಬುಕ್ ಕಾರ್ಡ್ಸ್", name: "Facebook Ads", text: "ನನಗೆ ಫೇಸ್ಬುಕ್ ಆಡ್ಸ್ ಬೇಕು.", fit: -4.5 }];

test("a doubtful word is asked about, the original stays, and only a yes makes it a fact", () => {
  const s = talk(), v = hear(s, "ನನಗೆ ಫೇಸ್ಬುಕ್ ಕಾರ್ಡ್ಸ್ ಬೇಕು.", ads);
  assert.match(v.say, /Facebook Ads .*\?/);
  assert.equal(s.turns[0].text, "ನನಗೆ ಫೇಸ್ಬುಕ್ ಕಾರ್ಡ್ಸ್ ಬೇಕು.");
  assert.equal(s.turns[0].likely[0].name, "Facebook Ads");
  // Before the answer: whatever the model proposes stays marked for a person.
  for (const service of ["Facebook ads", "Facebook cards"]) {
    const f = examine({ service }, s.turns).facts.service;
    assert.ok(!f || (f.status === "approximate" && f.reason), service);
  }
  assert.match(hear(s, "ಹೌದು.").note, /Facebook Ads/);
  const f = result(s).facts.service;
  assert.deepEqual([f.value, f.status, f.source], ["Facebook Ads", "confirmed", "yes to a question"]);
  assert.equal(agreedTurn("service", "Facebook Ads", s.turns), 3);
  // Asked once only.
  assert.equal(hear(s, "ಫೇಸ್ಬುಕ್ ಕಾರ್ಡ್ಸ್ ಬೇಕು.", ads).say, undefined);
});
test("a no keeps the customer's real words, and a question is answered with the likely meaning", () => {
  const s = talk();
  hear(s, "ನನಗೆ ಫೇಸ್ಬುಕ್ ಕಾರ್ಡ್ಸ್ ಬೇಕು.", ads);
  assert.match(hear(s, "ಇಲ್ಲ.").say, /ಇನ್ನೊಂದ್ ಸಲ/);
  assert.equal(result(s).facts.service, undefined);
  assert.equal(agreedTurn("service", "Facebook Ads", s.turns), null);
  const q = talk();
  assert.equal(hear(q, "ಫೇಸ್ಬುಕ್ ಕಾರ್ಡ್ಸ್ ಗೆ ಎಷ್ಟು ಆಗುತ್ತೆ?", ads).say, undefined);
  assert.equal(meaning(q.turns[0]), "Facebook Ads ಗೆ ಎಷ್ಟು ಆಗುತ್ತೆ?");
  assert.equal(q.turns[0].text, "ಫೇಸ್ಬುಕ್ ಕಾರ್ಡ್ಸ್ ಗೆ ಎಷ್ಟು ಆಗುತ್ತೆ?");
});
test("a term the engine invents or one outside the vocabulary is ignored", () => {
  const s = talk();
  assert.equal(hear(s, "ನನಗೆ ಲೋಗೋ ಬೇಕು.", [{ heard: "ಲೋಗೋ", name: "Free gift" }, null, "x"]).say, undefined);
  assert.equal(s.turns[0].likely, undefined);
});
test("a budget is read back once; a correction is read back again", () => {
  const s = talk();
  assert.match(hear(s, "ನನ್ನ ಬಜೆಟ್ ಸುಮಾರು 20,000.").say, /ಸುಮಾರು 20,000/);
  assert.equal(agreedTurn("budget", "20000", s.turns), null);
  assert.match(hear(s, "ಇಲ್ಲ, ಬಜೆಟ್ 30,000.").say, /30,000/);
  assert.match(hear(s, "ಹೌದು.").note, /30000/);
  assert.equal(result(s).facts.budget.value, "30000");
  assert.ok(agreedTurn("budget", "30000", s.turns));
  assert.equal(agreedTurn("budget", "20000", s.turns), null);
});
test("a budget the customer says is wrong is not kept", () => {
  const s = talk();
  hear(s, "ನನ್ನ ಬಜೆಟ್ 20,000.");
  hear(s, "ಇಲ್ಲ.");
  assert.equal(result(s).facts.budget, undefined);
});
test("a phone number needs ten digits, may come in parts, and is read back in two halves", () => {
  const s = talk();
  assert.match(hear(s, "ನನ್ನ ನಂಬರ್ 98450 123.").say, /ಹತ್ತು/);
  const v = hear(s, "98450 12345");
  assert.match(v.say, /98450 12345/);
  hear(s, "ಹೌದು.");
  assert.deepEqual([result(s).facts.phone.value, !!agreedTurn("phone", "9845012345", s.turns)], ["9845012345", true]);
  const say = (...t) => phoneNow(t.map((text) => ({ who: "customer", text })));
  assert.equal(say("my number is nine eight double four zero one two three four five").value, "9844012345");
  assert.equal(say("ನಂಬರ್ ಒಂಬತ್ತು ಎಂಟು ನಾಲ್ಕು ಐದು ಸೊನ್ನೆ", "ಒಂದು ಎರಡು ಮೂರು ನಾಲ್ಕು ಐದು").value, "9845012345");
  assert.equal(say("+91 98450 12345").value, "9845012345");
  assert.equal(say("ನನ್ನ ಬಜೆಟ್ 20,000."), null);
  // A model cannot supply one.
  assert.equal(examine({ phone: "9999999999" }, s.turns).facts.phone, undefined);
});
test("a name is read back and never changes the lead", () => {
  const s = talk();
  assert.match(hear(s, "ನನ್ನ ಹೆಸರು ರಮೇಶ್ ಅಂತ.").say, /ರಮೇಶ್/);
  hear(s, "ಹೌದು.");
  const r = result(s);
  assert.equal(r.facts.name.value, "ರಮೇಶ್");
  assert.equal(r.fields.name, undefined);
  assert.equal(r.fields.phone, undefined);
  assert.equal(nameNow([{ who: "customer", text: "ನನ್ನ ಹೆಸರು ಏನು?" }]), null);
});
test("an appointment is requested only after the customer agrees to the time that was understood", () => {
  const s = talk(), v = hear(s, "ನಾಳೆ ಬೆಳಿಗ್ಗೆ 11 ಗಂಟೆಗೆ meeting ಮಾಡೋಣ.");
  assert.equal(v.act, undefined);
  assert.match(v.say, /ನಾಳೆ ಬೆಳಿಗ್ಗೆ 11 ಗಂಟೆ .*\?/);
  assert.equal(hear(s, "ಹೌದು.").act, "request_appointment");
  const n = talk();
  hear(n, "ನಾಳೆ ಬೆಳಿಗ್ಗೆ 11 ಗಂಟೆಗೆ meeting ಮಾಡೋಣ.");
  assert.match(hear(n, "ಇಲ್ಲ.").say, /ಯಾವ ದಿನ/);
  const c = talk();
  hear(c, "ನಾಳೆ ಬೆಳಿಗ್ಗೆ 11 ಗಂಟೆಗೆ meeting ಮಾಡೋಣ.");
  assert.match(hear(c, "ಇಲ್ಲ, ನಾಳೆ ಸಂಜೆ 5 ಗಂಟೆಗೆ.").say, /ಸಂಜೆ 5/);
  assert.equal(hear(c, "ಸರಿ.").act, "request_appointment");
  // Hung up before answering: the team is told that the time was not agreed.
  const h = talk();
  hear(h, "ನಾಳೆ ಬೆಳಿಗ್ಗೆ 11 ಗಂಟೆಗೆ meeting ಮಾಡೋಣ.");
  assert.match(unfinished(h).args.about, /not confirmed/);
});
test("a callback repeats the time it understood", () => {
  const v = hear(talk(), "ನಾಳೆ ಸಂಜೆ 5 ಗಂಟೆಗೆ ಕರೆ ಮಾಡಿ.");
  assert.equal(v.act, "create_followup_task");
  assert.match(v.say, /^ನಾಳೆ ಸಂಜೆ 5 ಗಂಟೆ/);
  assert.equal(spokenWhen(Date.parse("2026-12-28T05:30:00Z"), now, "Asia/Kolkata", "English"), "the day after tomorrow at 11 in the morning");
  assert.equal(spokenWhen(now, now, "Asia/Kolkata", "Tamil"), "");
});
test("a clear stop is obeyed at once; an unclear one is asked about and left for a person", () => {
  assert.equal(hear(talk(), "ನನಗೆ ಇನ್ನು ಮುಂದೆ ಕರೆ ಮಾಡಬೇಡಿ.").act, "register_opt_out");
  assert.equal(hear(talk(), "Do not call me again.").act, "register_opt_out");
  const s = talk();
  assert.match(hear(s, "ಈಗ ಕಾಲ್ ಮಾಡಬೇಡಿ.").say, /ಬೇಡ್ವಾ\?/);
  assert.equal(result(s).summary.review.length, 1);
  assert.equal(hear(s, "ಹೌದು, ಬೇಡ.").act, "register_opt_out");
  const n = talk();
  hear(n, "ನೀವು ಯಾಕೆ ಮತ್ತೆ ಮತ್ತೆ ಕರೆ ಮಾಡ್ತೀರಾ?");
  assert.notEqual(hear(n, "ಇಲ್ಲ, ಮಾಡಿ ಪರವಾಗಿಲ್ಲ.").act, "register_opt_out");
  assert.equal(result(n).summary.review, undefined);
  // Not now, but tomorrow: a callback, not a refusal.
  assert.equal(hear(talk(), "ಈಗ ಕಾಲ್ ಮಾಡಬೇಡಿ, ನಾಳೆ ಸಂಜೆ 5 ಗಂಟೆಗೆ ಕಾಲ್ ಮಾಡಿ.").act, "create_followup_task");
});
test("talk of paying is passed to a person and never recorded as a promise", () => {
  const s = talk(), v = hear(s, "ಸರಿ, ನಾಳೆ ಅಡ್ವಾನ್ಸ್ ಹಾಕ್ತೀನಿ.");
  assert.match(v.say, /team/);
  assert.equal(v.act, undefined);
  assert.match(result(s).summary.review[0], /Nothing was recorded as promised or paid/);
});
test("an unsettled doubt keeps the word out of the lead even at the last gate", () => {
  const turns = [{ who: "customer", text: "ನಾನು ಯಲಾಂಕದಲ್ಲಿ ಇದ್ದೀನಿ.", likely: [{ heard: "ಯಲಾಂಕದಲ್ಲಿ", name: "Yelahanka", kind: "place" }] }];
  const k = provable({ city: "Yelanka" }, turns).kept.city;
  assert.ok(!k || k.reason);
});
test("every listed service and place can be confirmed with a yes", () => {
  for (const v of VOCABULARY.filter((x) => x.kind !== "business")) {
    const s = talk();
    hear(s, "ನಮಗೆ ಅದು ಬೇಕು.", [{ heard: "ಅದು", name: v.name }]);
    hear(s, "ಹೌದು.");
    const f = result(s).facts[v.kind === "place" ? "city" : "service"];
    assert.equal(f?.value, v.name, v.name);
  }
});
test("an agent's own words are added, and only in letters the recogniser can listen for", () => {
  const own = vocabularyFor("Budget, Gowri Silks = ಗೌರಿ ಸಿಲ್ಕ್ಸ್, ಶಾಂತಿನಗರ", ["Ramesh", "ರಮೇಶ್"]).filter((v) => v.kind === "own");
  assert.deepEqual(own.map((v) => [v.name, v.say[0]]), [["Gowri Silks", "ಗೌರಿ ಸಿಲ್ಕ್ಸ್"], ["ಶಾಂತಿನಗರ", "ಶಾಂತಿನಗರ"], ["ರಮೇಶ್", "ರಮೇಶ್"]]);
});
test("a note does not repeat a doubtful word, and “unspecified” is not a detail", () => {
  const s = talk();
  hear(s, "ನನಗೆ ಫೇಸ್ಬುಕ್ ಕಾರ್ಡ್ಸ್ ಬೇಕು.", ads);
  hear(s, "ಹೌದು.");
  assert.equal(examine({ notes: "ಫೇಸ್ಬುಕ್ ಕಾರ್ಡ್ಸ್ ಬೇಕು" }, s.turns).facts.notes, undefined);
  for (const v of ["Unspecified", "Unknown", "N/A", "not mentioned"]) assert.deepEqual(examine({ city: v, budget: v }, s.turns), { facts: {}, refused: {} }, v);
});
