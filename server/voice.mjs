import { localAnalyse, localTranscribe } from "./local-ai.mjs";
import { check } from "./meta.mjs";
import { audioInfo, analyse, transcribe } from "./agent.mjs";
const visible = (d, version, access) => ({
  version,
  permissions: { listen: !!access.listen, transcript: !!access.transcript, aiReview: !!access.aiReview, download: !!access.download, edit: !!access.edit, delete: !!access.delete },
  audio: access.listen || access.download ? (d.audio ? { type: d.audio.type, size: d.audio.size, sha256: d.audio.sha256 || null } : null) : null,
  transcript: access.transcript ? d.transcript || "" : "",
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
  ownerName,
  gate,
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
    version = row?.version || 0;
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
    await audit((action === "audio" ? "Listened to recording · " : "Downloaded recording · ") + call.id).run();
    return { stream: obj.body, type: d.audio.type, filename: "call-recording." + d.audio.ext };
  }
  if (["transcribe", "localTranscribe", "analyse", "localAnalyse", "approve"].includes(action))
    check(caps.aiReview, "Your access does not allow AI call review.");
  if (action === "text") check(caps.transcript && gate.can("calls", "edit"), "Your access does not allow editing call transcripts.");
  if (action === "upload") check(gate.can("calls", "edit"), "Your access does not allow attaching recordings.");
  if (action === "erase") check(gate.can("calls", "delete"), "Your access does not allow deleting call reviews.");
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
    const res = await db.batch([sql, audit(what + " Â· " + call.id), ...extra]);
    check(
      res[0].meta.changes,
      "Another edit was saved first. Reopen the call.",
    );
    return visible(next, version + 1, caps);
  };
  if (action === "erase") {
    check(x.confirm === true && row, "Confirm removal.");
    if (d.audio) await env.BUCKET.delete(d.audio.key);
    return await save({ deleted: true }, "Cleared private review");
  }
  if (action === "upload") {
    check(!d.audio, "This call already has a recording.");
    check(
      x.consent === true && x.bytes instanceof Uint8Array,
      "Confirm recording and storage consent first.",
    );
    const info = audioInfo(x.name, x.bytes);
    info.sha256 = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", x.bytes)), b => b.toString(16).padStart(2,"0")).join("");
    const key = "audio/" + call.id + "/" + crypto.randomUUID() + "." + info.ext;
    check(env.BUCKET, "Private storage is unavailable.");
    await env.BUCKET.put(key, x.bytes, { httpMetadata: { contentType: info.type } });
    try {
      return await save(
        { ...d, confirmed: now, approvedBy: user.userId, audio: { ...info, key }, source: "Attached recording" },
        "Stored recording with consent",
      );
    } catch (e) {
      if (e.safe) await env.BUCKET.delete(key);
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
        brief: null,
        reviewed: false,
        confirmed: d.confirmed || now,
        approvedBy: user.userId,
      },
      "Saved transcript with permission",
    );
  }
  if (action === "approve") {
    check(d.brief, "Create a review first.");
    return save({ ...d, reviewed: true }, "Reviewed AI notes");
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
      { ...d, transcript, brief: null, reviewed: false },
      "Transcribed call",
      [done],
    );
  }
  check(d.transcript, "Save a transcript before requesting the AI review.");
  const done = await reserve("AI analysis approved");
  const brief = action === "localAnalyse" ? await localAnalyse(env.LOCAL_AI, d.transcript) : await analyse(env, d.transcript);
  return save({ ...d, brief, reviewed: false }, "Generated call brief", [done]);
}
