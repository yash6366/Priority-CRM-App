// What has to be proved by people before a real call: conversations by microphone first, then one authorised
// telephone call. Asked again right before every real call. No switch or approval replaces it.
import { CALL_CHECKS, KANNADA, judge } from "../../app/voice-acceptance.mjs";

const view = (t) => ({
  id: t.id, conversation: t.conversation, way: t.way, speaker: t.speaker, native: t.native, tester: t.tester, region: t.region, scenario: t.scenario, language: t.language, words: t.words, wordErrors: t.word_errors, letters: t.letters, letterErrors: t.letter_errors, unheard: t.unheard,
  fields: t.fields, invented: t.invented, ratings: t.ratings, checks: t.checks, replyMs: t.reply_ms, lines: t.lines, setup: t.setup, note: t.note, by: t.created_by, at: t.created_at,
});
export const testView = view;
export const testsOf = async (s, ws) => (await s.all("SELECT * FROM voice_tests WHERE workspace_id=? ORDER BY created_at DESC,id", ws)).map(view);

/** Kannada needs native speakers' results. Any other language needs a person's own conversation without anything invented. */
export function humanBlock(tests, language) {
  if (KANNADA.includes(language)) {
    const open = judge(tests).list.filter((x) => !x.ok);
    return open.length ? "Native Kannada speakers have not accepted the agent yet. Still open: " + open.map((x) => x.text.toLowerCase() + " (" + x.now + ")").join("; ") + "." : "";
  }
  const mine = tests.filter((t) => t.way === "microphone" && t.speaker === "human" && t.language === language);
  if (!mine.length) return "No person has tested a conversation in " + language + " by microphone yet.";
  return mine[0].invented ? "In the latest test in " + language + " the agent invented something. Correct it and test again." : "";
}
export const phonePassed = (tests) => tests.some((t) => t.way === "telephone" && Object.keys(CALL_CHECKS).every((k) => t.checks[k] === "yes"));
export const PHONE_BLOCK = "One authorised test call has to pass first. Until then only the approved test telephone can be called.";

/** Why this real call may not happen, or "". `single` is a call that one person started, or one that came in. */
export async function callBlock(s, w, { language, phone, single = false }) {
  const tests = await testsOf(s, w.id), human = humanBlock(tests, language);
  if (human) return human;
  if (phonePassed(tests) || (single && w.settings.live.testPhone && phone === w.settings.live.testPhone)) return "";
  return PHONE_BLOCK;
}
/** The same for everything that calls without a person starting each call. */
export const phoneBlock = async (s, ws) => (phonePassed(await testsOf(s, ws)) ? "" : PHONE_BLOCK);
