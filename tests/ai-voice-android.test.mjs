// What the Android app relies on: the compact `mobile` answer and the access flags sent with sync.
import test from "node:test";
import assert from "node:assert/strict";
import { backend } from "./support/fixture.mjs";
import { consent, enableVoice, lead, ok, publishedAgent } from "./support/voice.mjs";
import { runQueue } from "../server/aivoice/calls.mjs";

test("the Android overview is refused without the module or the permission", async (t) => {
  const { owner, staff } = await backend(t);
  const off = await owner.voice("mobile");
  assert.equal(off.code, 400);
  assert.match(off.body.error, /not switched on/);
  await enableVoice(owner);
  const synced = ok(await owner.crm({ op: "android_sync" }));
  assert.equal(synced.user.access.voice.view, true, "the app learns its permissions from sync");
  const tele = await staff("tele", { role: "Telecaller" });
  const seen = ok(await tele.voice("mobile"));
  assert.equal(typeof seen.permissions.transcripts, "boolean");
  assert.equal(seen.calls.length, 0);
});

test("the Android overview has the fields the app reads, with simulation kept apart from real calls", async (t) => {
  const { owner, env } = await backend(t);
  await enableVoice(owner);
  const agent = await publishedAgent(owner);
  for (const n of [1, 2, 3, 4, 5, 6]) {
    ok(await owner.crm({ op: "save", data: lead("l" + n, "+91980000000" + n) }));
    ok(await consent(owner, "l" + n));
  }
  const { id } = ok(await owner.voice("campaign_save", { data: { name: "Spring", agent, mode: "simulation", config: { retries: 1 } } }));
  ok(await owner.voice("campaign_add", { id, leads: ["l1", "l2", "l3", "l4", "l5", "l6"] }));
  const { campaign } = ok(await owner.voice("campaign_get", { id }));
  ok(await owner.voice("campaign_action", { id, do: "start", rev: campaign.rev }));
  for (let i = 0; i < 3; i++) await runQueue(await env());
  const m = ok(await owner.voice("mobile"));
  for (const k of ["workspace", "permissions", "simulation", "live", "attention", "campaigns", "calls", "appointments", "followUps", "voice"]) assert.ok(k in m, k);
  assert.equal(typeof m.voice.engine.state, "string");
  for (const p of m.voice.providers) assert.deepEqual(Object.keys(p).sort(), ["enabled", "health", "kind", "name"], "names and states only");
  assert.ok(!/secret|key|token|url/i.test(Object.keys(m.voice).join()));
  assert.equal(m.live.calls, 0);
  assert.ok(m.simulation.calls > 0);
  assert.equal(m.campaigns[0].mode, "simulation");
  const call = m.calls[0];
  for (const k of ["id", "lead", "leadName", "agentName", "campaignName", "mode", "direction", "status", "outcome", "startedAt", "seconds", "handoff", "recorded", "summary", "reviewed"]) assert.ok(k in call, k);
  assert.equal(call.mode, "simulation");
  assert.ok(!JSON.stringify(m).includes("+9198000000"), "full phone numbers stay on the server");
  assert.ok(!("transcript" in call), "transcripts are only read online");
  // Simulated customers vary, and an unanswered call has no transcript.
  const talked = m.calls.find((c) => c.status === "completed");
  const detail = ok(await owner.voice("call_get", { id: talked.id }));
  assert.equal(detail.transcriptAllowed, true);
  assert.ok(["agent", "customer"].includes(detail.transcript.turns[0].who));
});
