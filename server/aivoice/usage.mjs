// What speech and language services were used, what that probably cost, and when to stop.
//
// Prices are the ones the owner entered, so every figure is an estimate until the provider's own invoice
// is entered. Amounts are thousandths of a paisa because one reply can cost less than a paisa.
import { local, period, startOfLocalDay } from "./time.mjs";
import { uid } from "./store.mjs";

export const RATES = { stt: ["perMinute"], llm: ["perMillionIn", "perMillionOut"], tts: ["perThousandCharacters"], embedding: ["perMillionIn"] };
export function cost(rates = {}, { seconds = 0, characters = 0, tokensIn = 0, tokensOut = 0 }) {
  const n = (k) => Number(rates[k]) || 0;
  return Math.ceil(((seconds / 60) * n("perMinute") + (characters / 1000) * n("perThousandCharacters") + (tokensIn / 1e6) * n("perMillionIn") + (tokensOut / 1e6) * n("perMillionOut")) * 1000);
}
/** The most one conversation of this length is likely to use. Deliberately generous. */
const expected = (kind, minutes) => ({ stt: { seconds: minutes * 60 }, tts: { characters: minutes * 900 }, llm: { tokensIn: minutes * 8 * 4000, tokensOut: minutes * 8 * 220 } })[kind];

const sum = async (s, where, ...args) => Number((await s.one("SELECT coalesce(sum(cost_milli_n),0) AS t_n FROM voice_ai_usage WHERE " + where, ...args)).t_n);
export async function aiSpent(s, workspace, now) {
  const day = startOfLocalDay(now);
  return { today: Math.ceil((await sum(s, "workspace_id=? AND at>=?", workspace, day)) / 1000), month: Math.ceil((await sum(s, "workspace_id=? AND period=?", workspace, period(now))) / 1000) };
}
/** Why this conversation may not start, or "". `ready` holds approved connections by kind. */
export async function aiBlock(ctx, w, agent, ready, minutes, now) {
  const { s } = ctx, limits = w.settings.limits, paid = Object.entries(ready).filter(([, p]) => p.adapter.paid);
  if (!paid.length) return "";
  if (w.settings.ai?.external === false) return "Outside AI services are switched off for this workspace.";
  let total = 0;
  for (const [kind, p] of paid) {
    if (!p.row.spend_limit_minor || !RATES[kind].some((k) => p.row.rates?.[k] > 0)) return p.row.name + ": enter its price and a monthly spending limit first.";
    const next = cost(p.row.rates, expected(kind, minutes));
    total += next;
    if ((await sum(s, "provider_id=? AND period=?", p.row.id, period(now))) + next > p.row.spend_limit_minor * 1000) return p.row.name + ": monthly spending limit reached.";
  }
  const spent = await aiSpent(s, w.id, now), day = startOfLocalDay(now);
  if (limits.aiDailyMinor && spent.today * 1000 + total > limits.aiDailyMinor * 1000) return "The daily limit for AI services is reached.";
  if (limits.aiMonthlyMinor && spent.month * 1000 + total > limits.aiMonthlyMinor * 1000) return "The monthly limit for AI services is reached.";
  const own = (await s.one("SELECT daily_spend_minor FROM voice_agent_settings WHERE agent_id=?", agent.id))?.daily_spend_minor;
  if (own && (await sum(s, "agent_id=? AND at>=?", agent.id, day)) + total > own * 1000) return "This agent’s daily limit for AI services is reached.";
  return "";
}
/** Stores the usage of one conversation once. `usage` is what the voice engine measured. */
export async function recordAi(ctx, { w, agent, conversation, mode, ready, usage, now }) {
  const amounts = { stt: { seconds: usage.sttSeconds || 0 }, llm: { tokensIn: usage.llmIn || 0, tokensOut: usage.llmOut || 0 }, tts: { characters: usage.ttsCharacters || 0 } };
  for (const [kind, p] of Object.entries(ready)) await recordOne(ctx, { w, agent, conversation, mode, kind, p, amount: amounts[kind], now });
  await alert(ctx, w, now);
}
export async function recordOne(ctx, { w, agent, conversation, mode, kind, p, amount, now }) {
  if (!amount || !Object.values(amount).some(Boolean)) return;
  await ctx.s.run("INSERT INTO voice_ai_usage(id,workspace_id,provider_id,agent_id,conversation,mode,kind,seconds_n,characters_n,tokens_in_n,tokens_out_n,cost_milli_n,cost_source,period,at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT (conversation,provider_id,kind) DO NOTHING",
    uid("vu"), w.id, p.row.id, agent?.id || null, conversation, mode, kind, amount.seconds || 0, amount.characters || 0, amount.tokensIn || 0, amount.tokensOut || 0, p.adapter.paid ? cost(p.row.rates, amount) : 0, p.adapter.paid ? "estimate" : "none", period(now), now);
}
/** One notice a day when most of a limit is used. */
async function alert(ctx, w, now) {
  const { aiDailyMinor, aiMonthlyMinor } = w.settings.limits;
  if (!aiDailyMinor && !aiMonthlyMinor) return;
  const spent = await aiSpent(ctx.s, w.id, now), near = (aiDailyMinor && spent.today >= aiDailyMinor * 0.8) || (aiMonthlyMinor && spent.month >= aiMonthlyMinor * 0.8);
  if (near && (await ctx.s.one("INSERT INTO maintenance(job,updated) VALUES(?,?) ON CONFLICT(job) DO NOTHING RETURNING job", "voice-spend:" + w.id + ":" + local(now).date, now)))
    await ctx.notify("me", "AI spending is near its limit", "Estimated spending: " + (spent.today / 100).toFixed(2) + " rupees today, " + (spent.month / 100).toFixed(2) + " this month.", "", "", now);
}
