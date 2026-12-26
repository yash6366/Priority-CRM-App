// A CRM with the Kavya agent, a stand-in speech worker and one fictional lead, for tests of live conversations.
import { backend } from "./fixture.mjs";
import { fakeEngine } from "./engine.mjs";
import { connect, until } from "./stream.mjs";
import { enableVoice, lead, ok } from "./voice.mjs";

export async function studio(t, options = {}) {
  const engine = await fakeEngine(t, options), b = await backend(t, { external: true, dedicated: true, voiceEngine: engine.config }), { owner } = b;
  await enableVoice(owner);
  const agent = ok(await owner.voice("agent_template", { template: "kavya" })).id;
  const add = async (kind, type, settings = {}, name = type) => { const id = ok(await owner.voice("provider_save", { data: { kind, type, name, settings } })).id; ok(await owner.voice("provider_enable", { id })); return id; };
  const ids = { stt: await add("stt", "engine_kannada", {}, "Kannada ears"), llm: await add("llm", "own_model", { url: "http://127.0.0.1:8080/v1", model: "local" }, "Own model"), tts: await add("tts", "engine_kannada", { voice: "male" }, "Kannada voice") };
  const settings = async (data) => ok(await owner.voice("workspace_settings", { rev: ok(await owner.voice("workspace_get")).rev, data }));
  await settings({ providers: { telephony: "", embedding: "", ...ids } });
  ok(await owner.crm({ op: "save", data: lead("d1", "+919800000001", { demo: true, name: "Fictional Meera", service: "General enquiry", permission: "Unknown" }) }));
  ok(await owner.crm({ op: "save", data: lead("r1", "+919800000002", { name: "Real person" }) }));
  // The interface marks demo leads; the fixture sets the flag the same way the campaign demo does.
  await b.storage.DB.prepare("UPDATE records SET data=(data::jsonb || '{\"demo\":true}'::jsonb)::text WHERE id='d1'").run();
  const begin = (data = {}, c = owner) => c.voice("session_start", { data: { agent, language: "Kannada-English", lead: "d1", ...data } });
  const open = async (s, c = owner, headers = {}) => { const ws = await connect(b.port, "/api/media/session", { origin: "https://crm.test", cookie: c.cookie, ...headers }); if (ws.code === 101) ws.send({ type: "start", id: s.id, token: s.token }); return ws; };
  const talk = async (data) => { const n = engine.talks.length, s = ok(await begin(data)), ws = await open(s), e = await engine.next(n + 1); return { s, ws, e, over: () => until(() => ws.isClosed(), "conversation end") }; };
  const one = async (sql, ...a) => b.storage.DB.prepare(sql).bind(...a).first();
  return { ...b, engine, agent, ids, add, settings, begin, open, talk, one };
}
