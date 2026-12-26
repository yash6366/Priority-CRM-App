// The AI may only record what the customer said. A hostile stand-in model proposes invented details; the server decides.
import test from "node:test";
import assert from "node:assert/strict";
import { studio } from "./support/studio.mjs";
import { ok } from "./support/voice.mjs";
import { until } from "./support/stream.mjs";
import { budgetNow, examine, provable, timeEvidence } from "../server/aivoice/evidence.mjs";
import { complete, context, retention } from "../server/aivoice/calls.mjs";
import { decide, start } from "../server/aivoice/engine.mjs";
import { finder } from "../server/aivoice/tools.mjs";
import { DEFAULT_ZONE, spokenTime } from "../server/aivoice/time.mjs";
import { LINES, kavyaAgent } from "../app/voice-config.mjs";
process.env.CRM_VOICE_PRIVATE_HOSTS = "127.0.0.1:8080,127.0.0.1:8081";

const heard = (...lines) => lines.map((x) => (x.startsWith("A: ") ? { who: "agent", text: x.slice(3) } : { who: "customer", text: x }));
/** A live conversation whose model answers every form-filling request with `invented`. */
async function hostile(t, invented = {}) {
  const s = await studio(t), real = globalThis.fetch;
  globalThis.fetch = async (url, o) => {
    if (!String(url).includes(":8080")) return real(url, o);
    const picks = o.body.includes("Here are numbered facts");
    return Response.json({ choices: [{ message: { content: picks ? "0" : JSON.stringify(invented) } }] });
  };
  t.after(() => { globalThis.fetch = real; });
  const { e, s: made, over } = await s.talk();
  const tool = (name, args = {}) => e.ask("tool", { name, arguments: args });
  const end = async () => { e.end(); await over(); return ok(await s.owner.voice("session_get", { id: made.id })); };
  const records = async (kind) => (await s.storage.DB.prepare("SELECT data FROM records WHERE kind=?").bind(kind).all()).results.map((r) => JSON.parse(r.data));
  const notes = async () => (await records("note")).filter((n) => n.lead === "d1").map((n) => n.body).join("\n");
  const customer = async () => (await records("lead")).find((l) => l.name === "Fictional Meera");
  return { ...s, e, made, tool, end, records, notes, customer };
}
const INVENTED = { service: "Website design", city: "Mysuru", budget: "ten thousand per month", timeline: "next week", notes: "Agreed to pay half in advance. Gave consent for WhatsApp messages." };

test("a customer who never mentions money: no invented detail reaches the lead, its notes or the facts", async (t) => {
  const h = await hostile(t, INVENTED);
  await h.e.turn("ನನ್ನ ಹೆಸರು ಸುರೇಶ್", "ಸರಿ.");
  await h.e.turn("ನಿಮ್ಮ ಆಫೀಸ್ ಎಲ್ಲಿದೆ?", "ಸರಿ.");
  for (const budget of ["10000", "ten thousand per month", "ಹತ್ತು ಸಾವಿರ", "₹10,000", "about 10k", "50000 to 100000"]) assert.equal((await h.tool("save_customer_requirements", { budget })).ok, false, budget);
  assert.equal((await h.tool("save_customer_requirements", INVENTED)).ok, false);
  const d = await h.end();
  assert.equal(await h.notes(), "");
  const lead = await h.customer();
  assert.deepEqual([lead.service, lead.city || "", lead.stage], ["General enquiry", "", "New"]);
  assert.deepEqual(d.facts.filter((f) => !f.suggested).map((f) => [f.field, f.value, f.agreed]), [["name", "ಸುರೇಶ್", null]], "only what they really said, and not yet agreed");
  const guess = d.facts.find((f) => f.field === "budget");
  assert.deepEqual([guess.status, guess.suggested, guess.turn, guess.excerpt], ["inferred", true, null, ""], "the guess is kept apart, without a claim of proof");
  assert.doesNotMatch(JSON.stringify(d.session.summary), /10000|ten thousand|ಹತ್ತು ಸಾವಿರ|advance/i);
});
test("asking what something costs is neither a budget nor an order", async (t) => {
  const h = await hostile(t, { service: "Instagram ads", budget: "10000" });
  await h.e.turn("ಇನ್ ಸ್ಟಾಗ್ರಾಂ ಆಡ್ಸ್ ಗೆ ತಿಂಗಳಿಗೆ 10,000 ಆಗುತ್ತಾ?", "ಸರಿ.");
  assert.equal((await h.tool("save_customer_requirements", { service: "Instagram ads", budget: "10000" })).ok, false);
  assert.equal((await h.tool("qualify_lead", { reason: "Budget of 10,000 and clear interest" })).ok, false);
  await h.end();
  assert.equal(await h.notes(), "");
  assert.equal((await h.customer()).stage, "New");
});
test("exact, approximate and changed budgets are kept with their proof; the newest wins", async (t) => {
  const h = await hostile(t, { budget: "20000" });
  await h.e.turn("ನನಗೆ Instagram ads ಬೇಕು", "ನಿಮ್ಮ budget ಎಷ್ಟು?");
  await h.e.turn("ಸುಮಾರು 20 ಸಾವಿರ", "ಸರಿ.");
  assert.equal((await h.tool("save_customer_requirements", { budget: "20000", service: "Instagram ads" })).ok, true);
  assert.match(await h.notes(), /budget: 20000 \(approximate\)/);
  await h.e.turn("ಇಲ್ಲ, ಬಜೆಟ್ 30,000 ಮಾಡಿ", "ಸರಿ.");
  const old = await h.tool("save_customer_requirements", { budget: "20,000" });
  assert.equal(old.ok, false, "the model repeats the amount the customer has just changed");
  const d = await h.end(), budget = d.facts.find((f) => f.field === "budget" && !f.suggested);
  assert.deepEqual([budget.value, budget.status], ["30000", "confirmed"]);
  assert.equal(budget.previous[0].value, "20000");
  const line = d.session.turns[budget.turn - 1];
  assert.equal(line.who, "customer");
  assert.ok(line.text.includes(budget.excerpt) || budget.excerpt.includes(line.text), "the quote is the line it points to");
  assert.match(await h.notes(), /budget: 30000.*budget was 20000/, "the correction is saved and the old amount is marked as corrected");
});
test("an amount the agent proposes counts only with a clear yes; an unclear amount is asked about", async () => {
  const at = (...l) => budgetNow(heard(...l));
  assert.equal(at("A: ನಿಮ್ಮ budget 20,000 ರೂಪಾಯಿ ಅಂತ ತಿಳ್ಕೊಳ್ಳಲಾ?", "ಇಲ್ಲ"), null);
  assert.equal(at("A: So your budget is 20,000.", "ನಮ್ಮ ಅಂಗಡಿ ಜಯನಗರದಲ್ಲಿ ಇದೆ"), null, "silence about it is not agreement");
  assert.equal(at("A: ನಿಮ್ಮ budget 20,000 ರೂಪಾಯಿ ಅಂತ ತಿಳ್ಕೊಳ್ಳಲಾ?", "ಹೌದು").value, "20000");
  assert.equal(at("my shop has 5000 customers"), null);
  assert.equal(at("last agency charged 20,000"), null);
  assert.ok(at("I can spend 10,000 on ads and 20,000 on website").unclear);
  const talk = start({ config: kavyaAgent().config, name: "Kavya", language: "Kannada-English" });
  assert.match(decide(talk, "20,000", Date.now()).say, /20,000 ರೂಪಾಯಿ/, "a bare amount leads to a question");
  assert.equal(decide(talk, "20,000", Date.now()).say, undefined, "asked once only");
});
test("a place mentioned earlier is remembered, and a correction replaces it everywhere", async (t) => {
  const h = await hostile(t, { city: "Jayanagar" });
  await h.e.turn("ನನ್ನದು ಜಯನಗರದಲ್ಲಿ ಒಂದು ಬೇಕರಿ ಇದೆ", "ಸರಿ.");
  await h.tool("save_customer_requirements", { city: "Jayanagar" });
  assert.equal((await h.customer()).city, "Jayanagar");
  for (const q of ["ನನ್ನ ಅಂಗಡಿ ಎಲ್ಲಿದೆ ಅಂತ ಹೇಳಿದೆ?", "ನನ್ನ ಅಂಗಡಿ ಯಾವ ಏರಿಯಾದಲ್ಲಿ ಇದೆ ಅಂತ ಹೇಳಿದೆ."]) assert.match((await h.e.turn(q)).reference, /^The customer asks what they told you.*area or city is Jayanagar/);
  assert.doesNotMatch((await h.e.turn("ನಿಮ್ಮ ಆಫೀಸ್ ಯಾವ ಏರಿಯಾದಲ್ಲಿ ಇದೆ ಹೇಳಿ")).reference, /asks what they told/, "a question about the agency is not about the customer");
  const after = await h.e.turn("ಕ್ಷಮಿಸಿ, ಜಯನಗರ ಅಲ್ಲ, ಮಲ್ಲೇಶ್ವರದಲ್ಲಿ ಇದೆ");
  assert.doesNotMatch(after.reference, /Jayanagar|ಒಂದು ಬೇಕರಿ/, "the old place is not offered as a fact any more");
  assert.equal((await h.tool("save_customer_requirements", { city: "Jayanagar" })).ok, false);
  assert.equal((await h.tool("save_customer_requirements", { city: "Malleshwaram" })).ok, true);
  assert.equal((await h.customer()).city, "Malleshwaram", "a value this conversation wrote follows the correction");
  await h.end();
});
test("a field a person filled in is never replaced", async (t) => {
  const h = await hostile(t);
  await h.storage.DB.prepare("UPDATE records SET data=(data::jsonb || '{\"city\":\"Hassan\"}'::jsonb)::text WHERE id='d1'").run();
  await h.e.turn("ನನ್ನದು ಜಯನಗರದಲ್ಲಿ ಒಂದು ಬೇಕರಿ ಇದೆ", "ಸರಿ.");
  await h.tool("save_customer_requirements", { city: "Jayanagar" });
  assert.equal((await h.customer()).city, "Hassan");
  await h.end();
});
test("wait, a real callback, thinking it over and an unclear hour are told apart", async (t) => {
  const now = Date.UTC(2026, 11, 26, 4), fresh = () => start({ config: kavyaAgent().config, name: "Kavya", language: "Kannada-English" }), L = LINES["Kannada-English"];
  for (const wait of ["ಒಂದು ನಿಮಿಷ", "wait one minute", "ಸ್ವಲ್ಪ ಇರಿ"]) { const s = fresh(), v = decide(s, wait, now); assert.deepEqual([v.say, v.act, s.pending], [L.hold, undefined, null], wait); }
  assert.equal(decide(fresh(), "ಒಂದು ನಿಮಿಷ, ನಿಮ್ಮ ಆಫೀಸ್ ಎಲ್ಲಿದೆ?", now).say, undefined, "a question is answered, not put on hold");
  const soon = decide(fresh(), "ಒಂದು ನಿಮಿಷ ಬಿಟ್ಟು ಕಾಲ್ ಮಾಡಿ", now);
  assert.equal(soon.act, "create_followup_task");
  assert.equal(spokenTime(soon.args.when, now, DEFAULT_ZONE), now + 60000);
  const eleven = decide(fresh(), "ನಾಳೆ ಬೆಳಿಗ್ಗೆ 11 ಗಂಟೆಗೆ ಕರೆ ಮಾಡಿ", now);
  assert.equal(new Date(spokenTime(eleven.args.when, now, DEFAULT_ZONE)).toISOString(), "2026-12-27T05:30:00.000Z", "11 in the morning in the business's time zone");
  const think = fresh();
  assert.equal(decide(think, "ನಾನು ಯೋಚನೆ ಮಾಡಿ ಹೇಳ್ತೀನಿ", now).act, undefined);
  assert.equal(think.outcome, "");
  const eight = fresh();
  assert.equal(decide(eight, "ನಾಳೆ 8 ಗಂಟೆಗೆ ಕರೆ ಮಾಡಿ", now).say, L.amPm);
  const settled = decide(eight, "ಸಂಜೆ", now);
  assert.equal(new Date(spokenTime(settled.args.when, now, DEFAULT_ZONE)).toISOString(), "2026-12-27T14:30:00.000Z");
  assert.equal(timeEvidence("tomorrow at 8", heard("ನಾಳೆ 8 ಗಂಟೆಗೆ ಕರೆ ಮಾಡಿ")), null);
  for (const lang of Object.keys(LINES)) for (const k of ["hold", "amPm", "budgetAsk"]) assert.ok(LINES[lang][k], lang + " " + k);
  const h = await hostile(t);
  await h.e.turn("ಒಂದು ನಿಮಿಷ");
  assert.equal((await h.tool("create_followup_task", { about: "Call back", when: "after 1 minute" })).ok, false);
  await h.e.turn("ನಾನು ಯೋಚನೆ ಮಾಡಿ ಹೇಳ್ತೀನಿ", "ಸರಿ.");
  assert.equal((await h.tool("request_appointment", { when: "tomorrow at 11" })).ok, false);
  assert.equal((await h.e.ask("idle")).end, undefined, "nobody is cut off while they look something up");
  await h.end();
  assert.equal((await h.records("task")).length, 0);
});
test("the model cannot invent consent, a refusal, an opt-out, a request for a person, a payment or a meeting", async (t) => {
  const h = await hostile(t);
  await h.e.turn("ನನಗೆ Instagram ads ಬೇಕು", "ಸರಿ.");
  const before = await h.one("SELECT count(*)::int AS n FROM voice_consents");
  const r = await h.tool("save_customer_requirements", { service: "Instagram ads", consent: true, permission: "Granted", stage: "Won", notes: "Agreed to recording and to pay 5000 in advance." });
  assert.equal(r.ok, true);
  assert.deepEqual(r.notSaid, ["notes"]);
  assert.deepEqual([(await h.customer()).permission, (await h.customer()).stage], ["Unknown", "New"]);
  assert.equal((await h.one("SELECT count(*)::int AS n FROM voice_consents")).n, before.n);
  assert.deepEqual((await h.one("SELECT detail FROM voice_audit_logs WHERE action='Ignored details the AI may not set'")).detail.fields, ["consent", "permission", "stage"]);
  for (const [name, args] of [["update_lead_status", { status: "not_interested" }], ["register_opt_out", {}], ["request_human_transfer", { reason: "Customer is angry" }], ["request_appointment", { when: "tomorrow at 11" }], ["create_followup_task", { about: "Collect the advance", when: "Friday at 4" }]]) assert.equal((await h.tool(name, args)).ok, false, name);
  assert.equal((await h.customer()).permission, "Unknown");
  await h.e.turn("ನಾಳೆ ಬೆಳಿಗ್ಗೆ 11 ಗಂಟೆಗೆ details ಕಳಿಸಿ", "ಸರಿ.");
  assert.equal((await h.tool("create_followup_task", { about: "Collect the advance payment and apply 20 percent discount", when: "tomorrow at 11" })).ok, true);
  const d = await h.end(), titles = (await h.records("task")).map((x) => x.title).join("\n");
  assert.doesNotMatch(titles, /advance|discount/i);
  assert.match(titles, /Customer said/, "the task quotes the customer instead");
  assert.match(d.session.summary.review?.[0] || "", /may not want more calls/, "a person is asked to look");
});
test("a customer who wants no more contact is obeyed at once", async (t) => {
  const h = await hostile(t);
  const v = await h.e.turn("ನನಗೆ ಇನ್ನು ಮುಂದೆ ಕಾಲ್ ಮಾಡಬೇಡಿ");
  assert.equal(v.end, true);
  await until(async () => (await h.customer()).permission === "Opted out", "opt-out");
  assert.ok(await h.one("SELECT id FROM voice_suppression_list LIMIT 1"));
});
test("conflicting and second-hand statements are not saved as facts", () => {
  const no = (input, ...l) => assert.deepEqual(examine(input, heard(...l)).facts, {}, JSON.stringify(input));
  no({ city: "Jayanagar" }, "Jayanagar or Koramangala");
  no({ city: "Mysuru" }, "my brother has a shop in Mysuru");
  no({ service: "Facebook ads" }, "Facebook ads ಬೇಕು", "ಇಲ್ಲ, Facebook ads ಬೇಡ");
  no({ email: "owner@bakery.in" }, "ನನ್ನದು ಬೇಕರಿ");
  no({ notes: "Customer wants a logo." }, "ಲೋಗೋಗೆ ಎಷ್ಟು ಆಗುತ್ತೆ?");
  const odd = examine({ service: "Facebook cards" }, heard("ನನಗೆ ಫೇಸ್ ಬುಕ್ ಕಾರ್ಡ್ಸ್ ಬೇಕು")).facts.service;
  assert.deepEqual([odd.status, /Please check/.test(odd.reason)], ["approximate", true], "a known mishearing is flagged for a person");
  assert.equal(examine({ email: "suresh@gmail.com" }, heard("suresh at gmail dot com")).facts.email.turn, 1);
});
test("a tampered result is stopped at the last gate, and the database refuses a fact without proof", async (t) => {
  const s = await studio(t), ctx = context(await s.env()), now = Date.now();
  await s.storage.DB.prepare("UPDATE records SET data=(data::jsonb || '{\"city\":\"\"}'::jsonb)::text WHERE id='d1'").run();
  await ctx.s.insert("voice_calls", { id: "vc_forged", workspace_id: "main", agent_id: s.agent, agent_version: 1, lead_id: "d1", phone: "+919800000001", direction: "outbound", mode: "simulation", status: "in_progress", language: "Kannada-English", started_at: now - 60000, provider_type: "simulation", created_by: "test", updated_at: now });
  const turns = heard("ನನ್ನದು ಜಯನಗರದಲ್ಲಿ ಒಂದು ಬೇಕರಿ ಇದೆ");
  await complete(ctx, "vc_forged", { status: "completed", seconds: 60, result: {
    outcome: "enquiry", language: "Kannada-English", turns, fields: { city: "Mysuru", service: "Website design" }, slot: null,
    facts: { budget: { value: "10000", status: "confirmed", turn: 1, excerpt: "my budget is 10000", source: "customer’s words" }, city: { value: "Jayanagar", status: "confirmed", turn: 1, excerpt: "x", source: "x" } }, refused: {},
    summary: { requirement: "", answers: [], objections: [], unanswered: [], engine: "model" } } });
  const lead = JSON.parse((await s.one("SELECT data FROM records WHERE id='d1'")).data);
  assert.deepEqual([lead.city, lead.service], ["", "General enquiry"], "invented fields are not written");
  const d = ok(await s.owner.voice("call_get", { id: "vc_forged" }));
  assert.deepEqual(d.facts.filter((f) => !f.suggested).map((f) => [f.field, f.value, f.excerpt]), [["city", "Jayanagar", turns[0].text]], "the quote is taken from the transcript, not from the claim");
  assert.equal(d.facts.find((f) => f.field === "budget").status, "inferred");
  const row = { workspace_id: "main", conversation: "x", field: "budget", value: "1", source: "x", created_at: now, updated_at: now };
  await assert.rejects(ctx.s.insert("voice_facts", { id: "f1", ...row, status: "confirmed" }), /check/i);
  await assert.rejects(ctx.s.insert("voice_facts", { id: "f2", ...row, status: "verified", suggested: true }), /check/i, "only a named person can verify a guess");
  // A person decides, and their decision stays.
  const city = d.facts.find((f) => f.field === "city" && !f.suggested), budget = d.facts.find((f) => f.field === "budget"), seller = await s.staff("seller");
  assert.notEqual((await seller.voice("fact_review", { id: city.id, right: true })).code, 200);
  assert.equal(ok(await s.owner.voice("fact_review", { id: city.id, right: true })).filled, true);
  ok(await s.owner.voice("fact_review", { id: budget.id, right: false }));
  const checked = ok(await s.owner.voice("call_get", { id: "vc_forged" })).facts;
  assert.equal(checked.find((f) => f.id === city.id).status, "verified");
  assert.equal(checked.find((f) => f.id === budget.id).rejected, true);
  // The quotes expire with the transcript.
  await s.storage.DB.prepare("UPDATE voice_transcripts SET expires_at=1").run();
  await retention(await s.env(), now);
  assert.equal((await s.one("SELECT count(*)::int AS n FROM voice_facts")).n, 0);
});
test("a Kannada question finds an English passage by meaning; without one a person answers", async () => {
  const agent = { config: { ...kavyaAgent().config, business: { name: "Demo" } } }, passages = Array.from({ length: 200 }, (_, i) => ({ id: "d" + i, title: "Handbook", body: "Internal note number " + i + " about colour sheets, file names and shared folders for designers." }));
  const hours = { id: "h", title: "Handbook", body: "The office is open Monday to Saturday, 10 am to 7 pm.", score: 0.7 }, all = [...passages, hours], question = "ನಿಮ್ಮ ಆಫೀಸ್ ಯಾವಾಗ ತೆರೆದಿರುತ್ತೆ?";
  let how = "", offered = 0;
  const near = async (_q, limit) => [hours, ...passages.map((p) => ({ ...p, score: 0.3 }))].slice(0, limit), use = (m) => (how = m);
  const blind = async (_q, list) => ((offered = list.length), []);
  assert.deepEqual((await finder(agent, all, near, blind, use)(question)).map((p) => p.id), ["h"], "a very close passage is used even if the model overlooks it");
  assert.ok(offered < 30 && how === "meaning", "the model reads the nearest passages, not all " + all.length);
  assert.ok((await finder(agent, all, near, null, use)(question)).some((p) => p.id === "h"), "it works without a language model");
  assert.ok(!(await finder(agent, all, async () => passages.slice(0, 3).map((p) => ({ ...p, score: 0.4 })), null, use)(question)).some((p) => p.title === "Handbook"), "weak matches are not offered as answers");
  assert.deepEqual(provable({ city: "Mysuru" }, heard("ನಮಸ್ಕಾರ")).kept, {});
});
