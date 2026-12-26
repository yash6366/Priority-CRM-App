// Meaning-based knowledge search with a connection the owner chose. Word search is always available and is
// used whenever vectors are missing, were made by another model, or the service does not answer.
import { check } from "../meta.mjs";
import { aiProvider } from "./calls.mjs";
import { recordOne } from "./usage.mjs";
import { uid } from "./store.mjs";

const BATCH = 32;
/** Below MIN_SCORE a passage is about something else; from CLOSE it is almost certainly the answer. Measured with bge-m3; see docs/voice/AI-ACCURACY-REPORT.md. */
export const MIN_SCORE = 0.55, CLOSE = 0.6;
const modelOf = (p) => p.row.type + ":" + p.config.model;
export const embedder = (ctx, w) => aiProvider(ctx, "embedding", w.settings.providers.embedding, w);

async function embed(ctx, w, p, input) {
  const now = Date.now(), list = await p.adapter.embed(p, input);
  check(Array.isArray(list) && list.length === input.length && list.every((v) => Array.isArray(v) && v.length >= 64 && v.length <= 4096 && v.every(Number.isFinite)), "The embedding service returned an unexpected answer.");
  // Roughly four characters a token; the services do not report it in one common way.
  await recordOne(ctx, { w, conversation: uid("vx"), mode: "service", kind: "embedding", p, amount: { tokensIn: Math.ceil(input.join("").length / 4) }, now });
  return list.map((v) => {
    const size = Math.hypot(...v) || 1;
    return v.map((x) => x / size);
  });
}
/** Adds missing vectors. Returns how many passages were indexed. */
export async function index(ctx, w, document) {
  const p = await embedder(ctx, w);
  if (!p) return 0;
  const model = modelOf(p), rows = await ctx.s.all("SELECT document_id,position,body FROM voice_knowledge_chunks WHERE workspace_id=? AND (embedding_model IS DISTINCT FROM ?) " + (document ? "AND document_id=? " : "") + "ORDER BY document_id,position LIMIT 3000", w.id, model, ...(document ? [document] : []));
  for (let i = 0; i < rows.length; i += BATCH) {
    const part = rows.slice(i, i + BATCH), vectors = await embed(ctx, w, p, part.map((r) => r.body));
    // The body is compared too: an edit during indexing must not keep the old passage's vector.
    for (const [n, r] of part.entries()) await ctx.s.run("UPDATE voice_knowledge_chunks SET embedding=?::real[],embedding_model=? WHERE document_id=? AND position=? AND body=?", "{" + vectors[n].join(",") + "}", model, r.document_id, r.position, r.body);
  }
  return rows.length;
}
/** Passages closest in meaning, or null when meaning-based search is not possible. `min` 0 returns the nearest even if weak. */
export async function embedQuery(ctx, w, agentId, query, limit = 3, min = MIN_SCORE) {
  const p = await embedder(ctx, w);
  if (!p) return null;
  const rows = await ctx.s.all("SELECT c.document_id,c.body,c.embedding,d.title FROM voice_agent_knowledge k JOIN voice_knowledge_documents d ON d.id=k.document_id AND d.workspace_id=k.workspace_id JOIN voice_knowledge_chunks c ON c.document_id=d.id WHERE k.agent_id=? AND k.workspace_id=? AND c.embedding_model=? LIMIT 3000", agentId, w.id, modelOf(p));
  if (!rows.length) return null;
  const [q] = await embed(ctx, w, p, [query]);
  return rows.map((r) => ({ id: r.document_id, title: r.title, body: r.body, score: r.embedding.length === q.length ? r.embedding.reduce((t, x, i) => t + x * q[i], 0) : 0 })).filter((r) => r.score >= min).sort((a, b) => b.score - a.score).slice(0, limit);
}
