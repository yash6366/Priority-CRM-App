import { localAnalyse, localTranscribe } from "./local-ai.mjs";
import { check, phone } from "./meta.mjs";
import { validateLine, verifyLine, dial, retrieve } from "./telephony.mjs";
import { audioInfo, analyse, transcribe } from "./agent.mjs";
const visible = (d, version) => ({
  version,
  audio: d.audio ? { type: d.audio.type, size: d.audio.size, sha256: d.audio.sha256 || null } : null,
  transcript: d.transcript || "",
  brief: d.brief || null,
  provider: Boolean(d.sid),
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
}) {
  const { action } = x,
    db = env.DB;
  const line = async () => {
    const row = await one("SELECT secret FROM channels WHERE name='Exotel'");
    check(row, "Connect an Exotel business account first.");
    return vault(env, "Exotel", row.secret, true);
  };
  if (action === "connect") {
    check(owner, "Only the owner can connect Exotel.");
    const c = validateLine(x.config);
    await verifyLine(c);
    const secret = await vault(env, "Exotel", c);
    await db.batch([
      stmt(
        "INSERT INTO channels VALUES(?,?,?,?,?) ON CONFLICT(name) DO UPDATE SET account=excluded.account,label=excluded.label,secret=excluded.secret,verified=excluded.verified",
        "Exotel",
        "line",
        "Business line ••" + c.caller.slice(-4),
        secret,
        now,
      ),
      audit("Connected Exotel"),
    ]);
    return { ok: true };
  }
  if (action === "disconnect") {
    check(owner, "Owner access required.");
    await db.batch([
      stmt("DELETE FROM channels WHERE name='Exotel'"),
      audit("Disconnected Exotel"),
    ]);
    return { ok: true };
  }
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
  if (action === "dial") {
    const l = await find(x.lead);
    check(
      l?.kind === "lead" &&
        l.rev === x.rev &&
        !l.archived &&
        l.permission !== "Opted out",
      "This lead changed, was archived, or opted out. Refresh first.",
    );
    check(
      x.consent === true && x.authorized === true,
      "Confirm permission to call and prior recording consent.",
    );
    const c = await line(),
      agent = owner ? c.agent : c.staff[email],
      to = phone(l.phone);
    check(agent, "Ask your owner to register your callback number.");
    const prior = await one(
      "SELECT COUNT(*) AS n FROM actions WHERE actor=? AND what='Recorded business call' AND at>?",
      email,
      now - 60000,
    );
    check(prior.n < 2, "Check your recent calls before placing another.");
    const done = await reserve("Recorded business call");
    const sid = await dial(c, agent, to, x.nonce);
    const call = {
      id: crypto.randomUUID(),
      kind: "call",
      lead: l.id,
      created: now,
      direction: "Outgoing",
      loggedBy: user.userId,
      agent: owner ? await ownerName() : email,
      outcome: "Connecting",
      minutes: 0,
      note: "",
      businessLine: true,
    };
    const data = {
      sid,
      providerAccount: c.sid,
      confirmed: now,
      source: "Exotel",
      approvedBy: user.userId,
    };
    await db.batch([
      insert(call),
      stmt(
        "INSERT INTO call_reviews VALUES(?,?,?,?)",
        call.id,
        1,
        JSON.stringify(data),
        now,
      ),
      done,
    ]);
    return { id: call.id };
  }
  const call = await find(x.id);
  check(
    call?.kind === "call" && (owner || call.loggedBy === user.userId),
    "Only the owner or the caller can open this review.",
  );
  const row = await one(
    "SELECT version,data FROM call_reviews WHERE call_id=?",
    call.id,
  );
  const d = row ? JSON.parse(row.data) : {},
    version = row?.version || 0;
  if (action === "read") return visible(d, version);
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
    return visible(next, version + 1);
  };
  if (action === "erase") {
    check(x.confirm === true && row, "Confirm removal.");
    if (d.audio) await env.BUCKET.delete(d.audio.key);
    return await save({ deleted: true }, "Cleared private review");
  }
  if (action === "audio") {
    check(d.audio, "No recording saved.");
    const obj = await env.BUCKET.get(d.audio.key);
    check(obj, "Audio unavailable.");
    await audit("Opened recording · " + call.id).run();
    return { stream: obj.body, type: d.audio.type };
  }
  if (action === "upload" || action === "sync") {
    check(!d.audio, "This call already has a recording.");
    let bytes = x.bytes,
      name = x.name,
      extra = [],
      provider = action === "sync";
    if (provider) {
      check(d.sid && d.confirmed, "No Exotel call is linked.");
      const c = await line();
      check(
        c.sid === d.providerAccount,
        "Reconnect the original Exotel account.",
      );
      const result = await retrieve(c, d.sid);
      extra.push(
        update({ ...call, minutes: result.minutes, outcome: result.status }),
      );
      if (!result.bytes)
        return {
          ...(await save(d, "Checked phone status", extra)),
          waiting: true,
        };
      bytes = result.bytes;
      name = "recording.mp3";
    } else
      check(
        x.consent === true && bytes instanceof Uint8Array,
        "Confirm recording and storage consent first.",
      );
    const info = audioInfo(name, bytes);
    info.sha256 = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)), b => b.toString(16).padStart(2,"0")).join("");
    const key = "audio/" + call.id + "/" + crypto.randomUUID() + "." + info.ext;
    check(env.BUCKET, "Private storage is unavailable.");
    await env.BUCKET.put(key, bytes, {
      httpMetadata: { contentType: info.type },
    });
    try {
      return await save(
        {
          ...d,
          confirmed: d.confirmed || now,
          approvedBy: user.userId,
          audio: { ...info, key },
          source: provider ? "Exotel" : "Uploaded audio",
        },
        "Stored recording with consent",
        extra,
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
