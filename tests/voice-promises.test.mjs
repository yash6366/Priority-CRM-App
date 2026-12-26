// "I don't know" is said plainly, and "our team will tell you" always reaches a person. The speech worker is a stand-in.
import test from "node:test";
import assert from "node:assert/strict";
import { studio } from "./support/studio.mjs";
import { inBusiness, twoBusinesses } from "./support/businesses.mjs";
import { ok } from "./support/voice.mjs";
import { admitsUnknown, defersToTeam, unknownQuestion } from "../server/aivoice/engine.mjs";
import { complete, context } from "../server/aivoice/calls.mjs";
import { LINES } from "../app/voice-config.mjs";
process.env.CRM_VOICE_PRIVATE_HOSTS = "127.0.0.1:8080,127.0.0.1:8081";

test("only a question about the business counts as one the documents should answer", () => {
  for (const x of ["Do you have parking near the office?", "ನಿಮ್ಮಲ್ಲಿ ಪಾರ್ಕಿಂಗ್ ವ್ಯವಸ್ಥೆ ಇದೆಯಾ?", "Which bank do you accept transfers from?", "क्या आपके पास पार्किंग है?"]) assert.equal(unknownQuestion(x), true, x);
  for (const x of ["ಏನು ಬೇಡ", "How are you?", "Are you a robot?", "ನೀವು ಯಾರು?", "Can you repeat that?", "Why are you calling?", "Can you do ads for my bakery?", "ನನ್ನ ಬಜೆಟ್ ಎಷ್ಟು ಅಂದೆ?", "Yes", "ಹೌದು", "I need Instagram ads", "What?"]) assert.equal(unknownQuestion(x), false, x);
  for (const x of ["Our team will confirm that.", "I will ask the team.", "ನಮ್ಮ ತಂಡ ನಿಮಗೆ ತಿಳಿಸುತ್ತದೆ.", "ಟೀಮ್ ಜೊತೆ confirm ಮಾಡಿ ಹೇಳ್ತೀನಿ"]) assert.equal(defersToTeam(x), true, x);
  for (const x of ["We have a team of ten.", "ಸರಿ.", "What do you need?"]) assert.equal(defersToTeam(x), false, x);
});
test("in a conversation both are written down for the team", async (t) => {
  const s = await studio(t), real = globalThis.fetch;
  globalThis.fetch = async (url, o) => (String(url).includes(":8080") ? Response.json({ choices: [{ message: { content: o.body.includes("Here are numbered facts") ? "0" : "{}" } }] }) : real(url, o));
  t.after(() => { globalThis.fetch = real; });
  const { e, s: made, over } = await s.talk(), L = LINES["Kannada-English"], q = "ನಿಮ್ಮಲ್ಲಿ ಪಾರ್ಕಿಂಗ್ ವ್ಯವಸ್ಥೆ ಇದೆಯಾ?", other = "ನನ್ನ ಅಂಗಡಿಗೆ ಬಂದು ನೋಡ್ತೀರಾ?";
  assert.equal((await e.turn(q, "ಹೌದು, ಇದೆ.")).spoken, L.unsure + " " + L.more, "not left to the model");
  assert.equal((await e.turn(other, "ನಮ್ಮ ತಂಡ ನಿಮಗೆ ತಿಳಿಸುತ್ತದೆ.")).allowed, true);
  e.end();
  await over();
  assert.deepEqual(ok(await s.owner.voice("session_get", { id: made.id })).session.summary.unanswered, [q, other]);
});
test("an answer that only admits not knowing is replaced, and the question goes to the team", async (t) => {
  for (const x of ["ನಾನು ಒಂದು AI ಆಗಿರುವುದರಿಂದ ನನಗೆ ಆಫೀಸ್ ಬಗ್ಗೆ ಮಾಹಿತಿ ಇಲ್ಲ.", "I don't have that information.", "I do not know.", "ನಿಮ್ಮ ಪ್ರಶ್ನೆಗೆ ಉತ್ತರ ಕೊಡಲು ನನಗೆ ಸಾಧ್ಯವಿಲ್ಲ.", "मुझे इसकी जानकारी नहीं है।"]) assert.equal(admitsUnknown(x), true, x);
  for (const x of ["ನಿಮಗೆ ಬೇರೆ ಏನಾದರೂ ಮಾಹಿತಿ ಬೇಕಾ?", "Do you know your budget?", "ಇಲ್ಲ, ನಾವು ಭಾನುವಾರ ಕೆಲಸ ಮಾಡಲ್ಲ.", "We have no hidden charges."]) assert.equal(admitsUnknown(x), false, x);
  const s = await studio(t), real = globalThis.fetch;
  globalThis.fetch = async (url, o) => (String(url).includes(":8080") ? Response.json({ choices: [{ message: { content: o.body.includes("Here are numbered facts") ? "0" : "{}" } }] }) : real(url, o));
  t.after(() => { globalThis.fetch = real; });
  const { e, s: made, over } = await s.talk(), L = LINES["Kannada-English"], q = "ನನ್ನ ಅಂಗಡಿಗೆ ಬಂದು ನೋಡ್ತೀರಾ?";
  assert.equal((await e.turn(q, "ನನಗೆ ಅದರ ಬಗ್ಗೆ ಮಾಹಿತಿ ಇಲ್ಲ.")).spoken, L.unsure + " " + L.more);
  e.end();
  await over();
  assert.deepEqual(ok(await s.owner.voice("session_get", { id: made.id })).session.summary.unanswered, [q]);
});
test("what the customer said about themselves does not count as an answer about the business", async (t) => {
  const s = await studio(t), real = globalThis.fetch;
  // The chooser picks the passage that holds only what the customer said.
  const pick = (body) => JSON.parse(body).messages.map((m) => m.content).join("\n").match(/^\D{0,3}(\d+)[^\n]*ಬೇಕರಿ/m)?.[1] || "0";
  let picked = "";
  globalThis.fetch = async (url, o) => (String(url).includes(":8080") ? Response.json({ choices: [{ message: { content: o.body.includes("Here are numbered facts") ? (picked = pick(o.body)) : "{}" } }] }) : real(url, o));
  t.after(() => { globalThis.fetch = real; });
  const { e } = await s.talk(), L = LINES["Kannada-English"];
  t.after(() => e.end());
  await e.turn("ನಮಸ್ಕಾರ, ನನ್ನದು ಜಯನಗರದಲ್ಲಿ ಒಂದು ಬೇಕರಿ ಇದೆ.", "ಸರಿ.");
  assert.equal((await e.turn("ನಿಮ್ಮಲ್ಲಿ ಪಾರ್ಕಿಂಗ್ ವ್ಯವಸ್ಥೆ ಇದೆಯಾ?", "ಹೌದು, ಇದೆ.")).spoken, L.unsure + " " + L.more);
  assert.notEqual(picked, "0", "the stand-in really chose the customer's words");
  e.end();
});
test("after a call the open question is part of the task, except for somebody who wants no more calls", async (t) => {
  const s = await twoBusinesses(t), a = inBusiness(s.owner, s.academy);
  await s.join(s.academy, "a-one", "Sales");
  const agent = await s.agent(a, "Asha"), { id } = ok(await a.voice("campaign_save", { data: { name: "Practice", agent, mode: "simulation", config: { retries: 0 } } }));
  ok(await a.voice("campaign_demo", { id }));
  const env = await s.env(), ctx = context(env), leads = await s.sql("SELECT lead_id AS id FROM voice_campaign_leads WHERE campaign_id=? ORDER BY lead_id", id), now = Date.now();
  const titles = {};
  for (const [i, outcome] of ["qualified", "enquiry", "opted_out"].entries()) {
    const call = "vc_open_" + outcome;
    await ctx.s.insert("voice_calls", { id: call, workspace_id: s.academy, agent_id: agent, agent_version: 1, lead_id: leads[i].id, mode: "simulation", direction: "outbound", status: "in_progress", phone: "9198000000" + (20 + i), language: "English", provider_type: "simulation", created_by: "test", started_at: now, updated_at: now });
    assert.equal(await complete(ctx, call, { status: "completed", seconds: 30, result: { outcome, language: "English", turns: [{ who: "customer", text: "Is there parking near you?" }], score: 80, fields: {}, slot: null, facts: {}, refused: {}, summary: { requirement: "", answers: [], unanswered: ["Is there parking near you?"], sources: [], engine: "rules" } } }), true);
    titles[outcome] = (await s.sql("SELECT data FROM records WHERE kind='task' AND data::jsonb->>'voiceCall'=?", call)).map((r) => JSON.parse(r.data).title);
  }
  assert.match(titles.qualified[0], /^\[Simulation\] Follow up with .* and answer their question$/);
  assert.match(titles.enquiry[0], /Answer .*question$/);
  assert.deepEqual(titles.opted_out, []);
});
