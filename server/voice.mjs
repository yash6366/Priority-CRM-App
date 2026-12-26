import { localAnalyse, localTranscribe } from "./local-ai.mjs";
import { check } from "./meta.mjs";
import { MAX, analyse, transcribe } from "./agent.mjs";
import { allowedSource, callHistory, checkedAudio, dropParts, joinParts, overview, partsOf, recordingState, savePart, shaOf } from "./recordings.mjs";
import { ownModel, recordingJob } from "./call-analysis.mjs";
import { context } from "./aivoice/calls.mjs";
import { MAIN_WORKSPACE, workspaceOf } from "../app/voice-config.mjs";
const visible = (d, version, access) => ({
  version,
  permissions: { listen: !!access.listen, transcript: !!access.transcript, aiReview: !!access.aiReview, download: !!access.download, edit: !!access.edit, delete: !!access.delete },
  audio: access.listen || access.download ? (d.audio ? { type: d.audio.type, size: d.audio.size, sha256: d.audio.sha256 || null, by: d.audio.source || null, match: d.audio.match || null } : null) : null,
  // Whoever may not listen still learns that there is a recording.
  stored: !!d.audio,
  transcript: access.transcript ? d.transcript || "" : "",
  original: access.transcript ? d.original || null : null,
  insights: access.aiReview ? d.insights || null : null,
  brief: access.aiReview ? d.brief || null : null,
  source: d.source || "",
  confirmed: d.confirmed || null,
  reviewed: d.reviewed || false,
});
export async function voice({
  x,
  user,
  env,
  owner,
  email,
  now,
  stmt,
  one,
  all,
  find,
  update,
  insert,
  audit,
  vault,
  authorName,
  gate,
  within,
  unpack,
  admin,
  business,
  policy,
}) {
  const { action } = x,
    db = env.DB;
  const reserve = async (what) => {
    check(
      /^[a-zA-Z0-9_-]{10,80}$/.test(x.nonce || ""),
      "Refresh the page to confirm this action.",
    );
    const key = "voice_" + x.nonce;
    const booked = await stmt(
      "INSERT OR IGNORE INTO actions VALUES(?,?,?,?,?)",
      key,
      email,
      what,
      now,
      "started",
    ).run();
    check(
      booked.meta.changes,
      "Request already started. Refresh before trying again.",
    );
    return stmt("UPDATE actions SET state='completed' WHERE id=?", key);
  };
  if (action === "history") return callHistory({ lead: String(x.lead || ""), all, gate, unpack, within });
  if (action === "overview") {
    check(admin, "Only an admin can see how recordings stand.");
    // The Super Admin sees every business, whichever one is open.
    return overview({ env, all, owner, business: owner ? null : business, config: policy });
  }
  const call = await find(x.id);
  check(
    call?.kind === "call" && gate.can("calls", "read") && gate.inScope(call),
    "Call not found or outside your access.",
  );
  const caps = gate.access.modules.calls || {};
  const row = await one(
    "SELECT version,data FROM call_reviews WHERE call_id=?",
    call.id,
  );
  const d = row ? JSON.parse(row.data) : {},
    version = row?.version || 0,
    home = workspaceOf(await find(call.lead)) || MAIN_WORKSPACE;
  if (action === "read") {
    check(gate.can("calls", "read"), "Your access does not allow call reviews.");
    if (caps.transcript && d.transcript) await audit("Viewed call transcript · " + call.id).run();
    if (caps.aiReview && d.brief) await audit("Viewed AI call review · " + call.id).run();
    return visible(d, version, caps);
  }
  if (action === "audio" || action === "download") {
    check(action === "audio" ? caps.listen : caps.download, action === "audio" ? "Your access does not allow listening to recordings." : "Your access does not allow downloading recordings.");
    check(d.audio, "No recording saved.");
    const obj = await env.BUCKET.get(d.audio.key);
    check(obj, "Audio unavailable.");
    // A long recording is fetched in parts. Only the first one is noted, as one act of listening.
    const from = Math.max(0, Math.floor(Number(x.from) || 0));
    if (!from) await audit((action === "audio" ? "Listened to recording · " : "Downloaded recording · ") + call.id).run();
    const stream = x.from === undefined ? obj.body : Buffer.from(await obj.arrayBuffer()).subarray(from, from + 3500000);
    return { stream, type: d.audio.type, filename: "call-recording." + d.audio.ext, size: d.audio.size };
  }
  if (["transcribe", "localTranscribe", "analyse", "localAnalyse", "approve", "process", "item", "to_lead"].includes(action))
    check(caps.aiReview, "Your access does not allow AI call review.");
  if (action === "text") check(caps.transcript && gate.can("calls", "edit"), "Your access does not allow editing call transcripts.");
  if (["upload", "part", "parts", "assemble"].includes(action)) check(gate.can("calls", "edit"), "Your access does not allow attaching recordings.");
  if (action === "erase") check(gate.can("calls", "delete"), "Your access does not allow deleting call reviews.");
  if (["upload", "part", "parts", "assemble"].includes(action)) {
    allowedSource(policy, x.source || "manual");
    // Handing in the same recording again is the answer to a lost reply, not a mistake.
    const sha = action === "upload" ? shaOf(x.bytes) : x.sha;
    if (d.audio?.sha256 && d.audio.sha256 === sha) {
      await dropParts(env, all, call.id, sha);
      return { ...visible(d, version, caps), saved: true };
    }
    check(!d.audio, "This call already has a recording.");
    check(x.consent === true, "Confirm recording and storage consent first.");
    if (action === "parts") return { parts: await partsOf(all, call.id, sha) };
    if (action === "part") return savePart({ x, env, stmt, all, call: call.id, business: home, now });
  }
  check(
    x.version === version,
    "Review changed. Reopen this call to get the newest version.",
  );
  const save = async (next, what, extra = []) => {
    const sql = row
      ? stmt(
          "UPDATE call_reviews SET version=version+1,data=?,updated=? WHERE call_id=? AND version=?",
          JSON.stringify(next),
          now,
          call.id,
          version,
        )
      : stmt(
          "INSERT OR IGNORE INTO call_reviews VALUES(?,?,?,?)",
          call.id,
          1,
          JSON.stringify(next),
          now,
        );
    const res = await db.batch([sql, audit(what + " · " + call.id), ...extra]);
    check(
      res[0].meta.changes,
      "Another edit was saved first. Reopen the call.",
    );
    return visible(next, version + 1, caps);
  };
  if (action === "erase") {
    check(x.confirm === true && row, "Confirm removal.");
    if (d.audio) await env.BUCKET.delete(d.audio.key);
    return await save({ deleted: true }, "Cleared private review", [recordingState(stmt, call.id, now, "unavailable", { reason: "Removed from the CRM." })]);
  }
  if (action === "upload" || action === "assemble") {
    const bytes = action === "assemble" ? await joinParts({ x, env, all, call: call.id }) : x.bytes;
    check(bytes instanceof Uint8Array && (action === "assemble" || bytes.length <= MAX), "Choose a recording.");
    const info = checkedAudio(x.name, bytes), source = x.source || "manual";
    info.sha256 = shaOf(bytes);
    // The same sound under two customers would mean that one of them is wrong.
    check(!(await one("SELECT call_id FROM call_reviews WHERE data::jsonb->'audio'->>'sha256'=? AND call_id<>? LIMIT 1", info.sha256, call.id)), "This recording is already attached to another call.");
    const agreedAt = Number(x.agreedAt) > 0 && Number(x.agreedAt) <= now ? Math.floor(Number(x.agreedAt)) : now;
    Object.assign(info, { source, match: ["auto", "employee"].includes(x.match) ? x.match : "employee", at: now });
    const auto = policy.analysis === "auto" && !!env.VOICE_ENGINE;
    const key = "audio/" + call.id + "/" + crypto.randomUUID() + "." + info.ext;
    check(env.BUCKET, "Private storage is unavailable.");
    await env.BUCKET.put(key, bytes, { httpMetadata: { contentType: info.type } });
    try {
      const { deleted, ...kept } = d;
      const saved = await save(
        { ...kept, confirmed: agreedAt, approvedBy: user.userId, audio: { ...info, key }, source: source === "native_dialer" ? "Recording of the phone's dialer" : "Attached recording" },
        "Stored recording with consent",
        [
          recordingState(stmt, call.id, now, auto ? "transcription_pending" : "uploaded", { source }),
          ...(auto ? [{ ...recordingJob(stmt, { business: home, call: call.id, sha: info.sha256, now, by: email }), optional: true }] : []),
        ],
      );
      if (action === "assemble") await dropParts(env, all, call.id);
      return { ...saved, saved: true };
    } catch (e) {
      // Not stored in the database, so nothing would ever delete the file.
      if (e.safe || e.code === "23505") await env.BUCKET.delete(key);
      check(e.code !== "23505", "This recording is already attached to another call.");
      throw e;
    }
  }
  if (action === "text") {
    check(
      x.consent === true &&
        typeof x.text === "string" &&
        x.text.trim().length &&
        x.text.length <= 60000,
      "Confirm permission and provide a transcript (up to 60,000 characters).",
    );
    return save(
      {
        ...d,
        transcript: x.text.trim(),
        // The first written record stays as it was; corrections are kept beside it.
        ...(d.transcript && !d.original ? { original: { text: d.transcript, model: "", language: "", at: d.confirmed || now } } : {}),
        corrected: { at: now, by: user.userId },
        brief: null,
        ...(d.insights ? { insights: { ...d.insights, outdated: true } } : {}),
        reviewed: false,
        confirmed: d.confirmed || now,
        approvedBy: user.userId,
      },
      "Saved transcript with permission",
    );
  }
  if (action === "approve") {
    check(d.brief || d.insights, "Create a review first.");
    return save({ ...d, reviewed: true }, "Reviewed AI notes");
  }
  if (action === "item") {
    // A suggestion becomes a fact only when a person says so. What the AI had written stays visible.
    const items = d.insights?.items || [], item = items.find((i) => i.id === x.item);
    check(item, "This suggestion no longer exists.");
    check(["confirm", "correct", "reject"].includes(x.decision), "Choose what to do with this suggestion.");
    const value = x.decision === "correct" ? String(x.value || "").trim().slice(0, 300) : item.value;
    check(value, "Enter the right words.");
    const next = { ...item, value, status: { confirm: "confirmed", correct: "corrected", reject: "rejected" }[x.decision], by: user.userId, at: now, ...(value !== item.value && !item.suggested ? { suggested: item.value } : {}), noted: false };
    return save({ ...d, insights: { ...d.insights, items: items.map((i) => (i.id === item.id ? next : i)) } }, next.status === "rejected" ? "Rejected an AI suggestion" : "Confirmed an AI suggestion");
  }
  if (action === "to_lead") {
    check(gate.can("leads", "create") && gate.leadInScope(call.lead), "Your access does not allow notes on this customer.");
    const fresh = (d.insights?.items || []).filter((i) => ["confirmed", "corrected"].includes(i.status) && i.type !== "quality" && !i.noted);
    check(fresh.length, "Confirm a point first.");
    const title = { requirement: "Need", objection: "Concern", followup: "Next step" };
    const body = ("Confirmed from the call of " + new Date(call.created).toISOString().slice(0, 10) + "\n" + fresh.map((i) => (title[i.type] + (i.field && i.field !== "other" ? " (" + i.field + ")" : "") + ": " + i.value)).join("\n")).slice(0, 5000);
    const note = { id: "note_" + crypto.randomUUID().replaceAll("-", ""), kind: "note", lead: call.lead, body, author: user.userId, authorName: await authorName(), created: now, ...(home === MAIN_WORKSPACE ? {} : { workspace: home }) };
    return save({ ...d, insights: { ...d.insights, items: d.insights.items.map((i) => (fresh.includes(i) ? { ...i, noted: true } : i)) } }, "Added confirmed points to the customer", [insert(note)]);
  }
  if (action === "process") {
    check(policy.analysis !== "off", "Analysis of recordings is switched off in this business.");
    check(x.consent === true && d.confirmed, "Confirm that this recording may be processed.");
    check(d.audio || d.transcript, "Attach a recording first.");
    check(d.transcript ? await ownModel(context(env), home) : env.VOICE_ENGINE, d.transcript ? "No own language model is connected in this business." : "The voice engine is not connected to this CRM, so recordings cannot be written down here.");
    check(call.recording?.state !== "transcription_pending" || x.again === true, "This recording is already waiting to be processed.");
    await db.batch([
      recordingJob(stmt, { business: home, call: call.id, sha: d.audio?.sha256 || "text", now, by: email, key: String(now) }),
      recordingState(stmt, call.id, now, "transcription_pending"),
      audit("Requested local analysis of a call · " + call.id),
    ]);
    return visible(d, version, caps);
  }
  check(
    (action === "transcribe" && env.OPENAI_API_KEY) ||
      (action === "analyse" &&
        (env.NEON_AI_GATEWAY_TOKEN || env.OPENAI_API_KEY)) ||
      (["localTranscribe", "localAnalyse"].includes(action) && env.LOCAL_AI),
    "AI is not configured. Save a transcript or use the offline outline.",
  );
    check(
      x.consent === true && d.confirmed,
    "Confirm permission to process this material with the selected AI provider.",
  );
  if (["transcribe", "localTranscribe"].includes(action)) {
    check(
      d.audio && !d.transcript,
      "Attach a recording without an existing transcript.",
    );
    const obj = await env.BUCKET.get(d.audio.key);
    check(obj, "The original recording was not found.");
    const done = await reserve("AI transcription approved");
    const audio = await obj.arrayBuffer();
    const transcript = action === "localTranscribe" ? await localTranscribe(env.LOCAL_AI, audio, d.audio) : await transcribe(env, audio, d.audio);
    return save(
      { ...d, transcript, original: { text: transcript, model: action === "localTranscribe" ? "Whisper on this server" : "OpenAI", language: "", at: now }, brief: null, insights: null, reviewed: false },
      "Transcribed call",
      [done, recordingState(stmt, call.id, now, "transcribed")],
    );
  }
  check(d.transcript, "Save a transcript before requesting the AI review.");
  const done = await reserve("AI analysis approved");
  const brief = action === "localAnalyse" ? await localAnalyse(env.LOCAL_AI, d.transcript) : await analyse(env, d.transcript);
  return save({ ...d, brief, insights: null, reviewed: false }, "Generated call brief", [done, recordingState(stmt, call.id, now, "analysed")]);
}
