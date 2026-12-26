import { businessId } from "../app/workflows.mjs";
import {
  STUDIO_CONFIG_ID,
  defaultStudioConfig,
  normalizeStudioConfig,
  pipelineOf,
  validateCustomFields,
} from "../app/config-studio.mjs";
import { studio } from "./studio.mjs";
import { voice } from "./voice.mjs";
import { checkRules, runAutomations } from "./automations.mjs";
import { handleAi } from "./ai-features.mjs";
import { aivoice, enrolNewLeads } from "./aivoice/index.mjs";
import { isMissed, leadsArrived, missedCall } from "./aivoice/auto.mjs";
import { exportVoice } from "./aivoice/export.mjs";
import { vault } from "./vault.mjs";
import { MAIN_WORKSPACE, workspaceOf } from "../app/voice-config.mjs";
import { accessSchema, describe, load as accessFor, moduleOf, deny } from "./access.mjs";
import { z } from "zod";
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import {
  networks,
  check,
  Problem,
  identify,
  phone,
  sendReply,
  publish,
  inbox,
  acknowledge,
} from "./meta.mjs";
const str = z.string().trim().max(220),
  required = str.min(1),
  id = z.string().regex(/^[a-zA-Z0-9_-]{1,100}$/),
  time = z.number().int().min(1).max(9000000000000);
const body = z.string().trim().min(1).max(5000);
const cursorLifetime = 90 * 86400000;
const signSyncCursor = (payload, secret) => {
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const sig = createHmac("sha256", secret).update(body).digest("base64url");
  return body + "." + sig;
};
const readSyncCursor = (token, secret, now) => {
  try {
    if (typeof token !== "string" || token.length > 4096) return null;
    const [body, signature, extra] = token.split(".");
    if (!body || !signature || extra) return null;
    const expected = Buffer.from(createHmac("sha256", secret).update(body).digest("base64url"));
    const actual = Buffer.from(signature);
    if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) return null;
    const value = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
    if (!Number.isSafeInteger(value.seq) || value.seq < 0 || !Number.isFinite(value.at) || now-value.at > cursorLifetime || value.at > now+60000) return null;
    return value;
  } catch { return null; }
};
const schemas = {
  lead: z.object({
    name: required,
    company: str.default(""),
    phone: str.default(""),
    email: z.union([z.literal(""), str.email()]).default(""),
    city: str.default(""),
    service: required,
    channel: z.enum([...networks, "Other"]),
    stage: required,
    value: z.number().min(0).max(1000000000),
    owner: str,
    permission: z.enum(["Unknown", "Opted in", "Opted out"]),
    archived: z.boolean().default(false),
    tags: str.default(""),
    readAt: time.optional(),
    custom: z.record(z.string(), z.any()).optional(),
  }),
  task: z.object({
    title: required,
    due: time,
    done: z.boolean(),
    lead: str,
    owner: str,
    aiCall: z.boolean().optional(),
  }),
  call: z.object({
    lead: id,
    outcome: required,
    note: z.string().trim().max(2500),
    minutes: z.number().min(0).max(1440),
    direction: z.enum(["Incoming", "Outgoing"]),
  }),
  note: z.object({ lead: id, body }),
  member: z.object({
    name: required,
    email: z.union([z.literal(""), str.email()]),
    role: required.max(40),
    enabled: z.boolean(),
    // null returns the member to the defaults of their role.
    access: accessSchema.nullable().optional(),
  }),
  snippet: z.object({ title: required, body }),
  post: z.object({
    body: body.max(2200),
    channel: z.enum(["Instagram", "Facebook"]),
    image: z
      .string()
      .trim()
      .max(2048)
      .regex(/^(https:\/\/.+)?$/),
    due: time.nullable(),
  }),
};
const credential = z.object({
  channel: z.enum(networks),
  asset: required,
  token: z.string().trim().min(15).max(4096),
  relay: z
    .string()
    .regex(/^(https:\/\/[a-z0-9-]+\.[a-z0-9-]+\.workers\.dev)?$/)
    .default(""),
  readKey: z.string().max(500).default(""),
});
const message = z.object({
  body: z.string().trim().max(2000),
  language: str.optional(),
  template: str.optional(),
  parameters: z.array(str).max(12).optional(),
});
const bytes = new TextEncoder(),
  as64 = (b) => btoa(String.fromCharCode(...new Uint8Array(b)));
const unpack = (r) =>
  r ? { ...JSON.parse(r.data), id: r.id, kind: r.kind, rev: r.rev } : null;
async function hash(s) {
  return as64(await crypto.subtle.digest("SHA-256", bytes.encode(s)))
    .replaceAll("/", "_")
    .replaceAll("+", "-")
    .slice(0, 39);
}
const socialTime = (m) =>
  Number.isFinite(m.created) && m.created > 0 && m.created < Date.now() + 60000;
export async function handle(env, user, x) {
  const db = env.DB,
    now = Date.now(),
    stmt = (q, ...a) => (a.length ? db.prepare(q).bind(...a) : db.prepare(q));
  const one = (q, ...a) => stmt(q, ...a).first(),
    all = async (q, ...a) => (await stmt(q, ...a).all()).results;
  const find = async (k) =>
    unpack(await one("SELECT * FROM records WHERE id=?", id.parse(k)));
  const insert = (r, ignore = false) =>
    stmt(
      "INSERT " +
        (ignore ? "OR IGNORE " : "") +
        "INTO records(id,kind,data,updated) VALUES(?,?,?,?)",
      r.id,
      r.kind,
      JSON.stringify(r),
      now,
    );
  const update = (r) =>
    stmt(
      "UPDATE records SET data=?,rev=rev+1,updated=? WHERE id=? AND rev=?",
      JSON.stringify(r),
      now,
      r.id,
      r.rev,
    );
  const email = user.email.toLowerCase();
  if (x.op === "start" && email === env.CRM_OWNER_EMAIL)
    await stmt(
      "INSERT OR IGNORE INTO access VALUES('owner',?,?)",
      user.userId,
      email,
    ).run();
  const host = await one("SELECT * FROM access WHERE slot='owner'");
  check(host, "Open the workspace as the owner first.");
  const owner = host.identity === user.userId;
  const member = owner
    ? null
    : unpack(
        await one(
          "SELECT * FROM records WHERE kind='member' AND lower(json_extract(data,'$.email'))=? AND json_extract(data,'$.enabled')=1",
          email,
        ),
      );
  check(
    owner || member,
    "The owner must grant your account access to Priority CRM.",
  );
  const canPublish =
    owner || ["Manager", "Social media"].includes(member?.role);
  const studioRow = await find(STUDIO_CONFIG_ID);
  const studioConfig =
    studioRow?.kind === "studio_config"
      ? normalizeStudioConfig(studioRow.config)
      : defaultStudioConfig();
  // A shared marker keeps the retention sweep once per day across serverless
  // instances and dedicated-host processes. Call reviews include transcripts,
  // AI output and recording metadata, so the complete review is removed.
  const retentionDays = Math.max(30, Math.min(3650, Number(studioConfig.security?.retentionDays) || 365));
  const claimed = await stmt(
    "INSERT INTO maintenance(job,updated) VALUES('recording-retention',?) ON CONFLICT(job) DO UPDATE SET updated=excluded.updated WHERE maintenance.updated < ? RETURNING job",
    now,
    now - 86400000,
  ).first();
  if (claimed) {
    const cutoff = now - retentionDays * 86400000;
    let deletedCount = 0;
    const expired = await all("SELECT call_id FROM call_reviews WHERE updated < ?", cutoff);
    for (const review of expired) {
      const removed = (await stmt("DELETE FROM call_reviews WHERE call_id=? AND updated < ? RETURNING data", review.call_id, cutoff).all()).results[0];
      if (!removed) continue;
      deletedCount++;
      const detail = JSON.parse(removed.data);
      if (detail.audio?.key) await env.BUCKET?.delete(detail.audio.key);
    }
    if (deletedCount)
      await stmt("INSERT INTO actions VALUES(?,?,?,?,?)", "retention_" + now, "system", "Applied call-review retention to " + deletedCount + " item(s)", now, "saved").run();
  }
  // Record scope and module permissions; enforced for every read and write below.
  const gate = await accessFor({ all, owner, member, userId: user.userId, studioConfig });
  if (["start", "load", "android_sync"].includes(x.op) && studioConfig.automations?.some((rule) => rule?.enabled && rule.trigger === "task_overdue")) {
    const overdueTasks = (await all(
      "SELECT * FROM records WHERE kind='task' AND CAST(json_extract(data,'$.done') AS TEXT) IN ('false','0') AND CAST(json_extract(data,'$.due') AS BIGINT)<=? ORDER BY id LIMIT 500",
      now,
    )).map(unpack);
    for (const task of overdueTasks) {
      // Everyone signs in and loads through here, so a failing rule may never stop it.
      await runAutomations({ trigger: "task_overdue", record: task, previous: null, actorEmail: "system", now, find, insert, update, stmt }).catch((e) => console.error("Overdue rules failed", { task: task.id, message: e.message }));
    }
  }
  if (x.op === "access")
    return { memberId: gate.access.memberId, access: describe(gate.access), multi: gate.multi };
  const audit = (what, state = "saved", k = crypto.randomUUID()) =>
    stmt("INSERT INTO actions VALUES(?,?,?,?,?)", k, email, what, now, state);
  if (x.op === "notifications") {
    if (x.action === "markRead" && x.id) {
      const n = await find(x.id);
      check(n?.kind === "notification" && gate.inScope(n), "Notification not found.");
      const updated = { ...n, read: true };
      await update(updated).run();
      return { saved: [{ ...updated, rev: (n.rev || 1) + 1 }] };
    }
    if (x.action === "markAllRead") {
      const rows = (await all("SELECT * FROM records WHERE kind='notification' ORDER BY updated DESC LIMIT 100"))
        .map(unpack)
        .filter((n) => gate.inScope(n) && !n.read);
      for (const n of rows) await update({ ...n, read: true }).run();
      return { count: rows.length };
    }
    const list = (await all("SELECT * FROM records WHERE kind='notification' ORDER BY updated DESC LIMIT 100"))
      .map(unpack)
      .filter(gate.inScope);
    return { notifications: list };
  }
  if (x.op === "config_export") {
    check(owner, "Only the owner can export installation configuration.");
    const profile = await find(businessId);
    const workflows = (await all("SELECT * FROM records WHERE kind IN ('workflow','blueprint')")).map(unpack);
    await audit("Exported installation configuration").run();
    return {
      format: "priority-crm-install-v1",
      exportedAt: now,
      profile: profile?.config || null,
      studioConfig,
      workflows: workflows.map((w) => ({ id: w.id, kind: w.kind, config: w.config })),
    };
  }
  if (x.op === "config_import") {
    check(owner, "Only the owner can import installation configuration.");
    check(x.bundle && x.bundle.format === "priority-crm-install-v1", "Invalid configuration bundle.");
    const nextCfg = normalizeStudioConfig(x.bundle.studioConfig);
    // Rules from another installation may name people and stages that do not exist here. Those arrive switched off.
    for (const [i, rule] of nextCfg.automations.entries()) {
      const { problem, automations } = await checkRules({ ...nextCfg, automations: [rule] }, null, { find, stmt });
      nextCfg.automations[i] = problem ? { ...rule, enabled: false } : automations[0];
    }
    const oldCfg = await find(STUDIO_CONFIG_ID);
    const cfgRec = {
      id: STUDIO_CONFIG_ID,
      kind: "studio_config",
      created: oldCfg?.created || now,
      updated: now,
      ...(oldCfg ? { rev: oldCfg.rev } : {}),
      config: nextCfg,
    };
    await db.batch([oldCfg ? update(cfgRec) : insert(cfgRec), audit("Imported installation configuration")]);
    return { ok: true, studioConfig: nextCfg };
  }
  if (x.op === "import_history") {
    check(owner, "Only the owner can view import history.");
    return {
      jobs: await all("SELECT * FROM import_jobs ORDER BY created_at DESC LIMIT 50"),
    };
  }
  if (x.op === "automation_history") {
    check(owner, "Only the owner can view automation history.");
    return {
      runs: await all("SELECT * FROM automation_runs ORDER BY executed_at DESC LIMIT 50"),
    };
  }
  if (x.op === "backup") {
    check(owner, "Only the owner can create a workspace backup.");
    const records = (await all("SELECT * FROM records ORDER BY id LIMIT 20000")).map(unpack);
    const aiVoice = await exportVoice(all);
    await audit("Created workspace backup").run();
    return { format: "priority-crm-backup-v1", exportedAt: now, records, aiVoice };
  }
  // Linked social accounts belong to the installation's own workspace.
  const linkedHere = owner || gate.access.workspace === MAIN_WORKSPACE;
  if (x.op === "aivoice")
    return aivoice({ x, env, user, gate, email, now, find, insert, update, studioConfig, role: owner ? "Owner" : member.role });
  if (x.op === "studio")
    return studio({ x, db, owner, find, insert, update, audit, now, gate, stmt });
  if (x.op === "ai")
    return handleAi({ x, env, all, find, gate, audit, now, owner, studioConfig });
  const ownerName = async () => {
    const p = await find(businessId);
    return p?.kind === "profile" ? p.config.owner : "Owner";
  };
  const userSummary = async () => ({
    userId: user.userId,
    owner,
    email,
    canPublish,
    realtimeAvailable: Boolean(env.REALTIME_AVAILABLE),
    aiAvailable: !!((env.NEON_AI_GATEWAY_BASE_URL && env.NEON_AI_GATEWAY_TOKEN) || env.OPENAI_API_KEY),
    aiGateway: !!(env.NEON_AI_GATEWAY_BASE_URL && env.NEON_AI_GATEWAY_TOKEN),
    aiTranscribeAvailable: !!env.OPENAI_API_KEY,
    localAI: !!env.LOCAL_AI,
    name: owner ? await ownerName() : member.name,
    role: owner ? "Owner" : member.role,
    memberId: gate.access.memberId,
    access: describe(gate.access),
  });
  if (x.op === "voice")
    return voice({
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
    });
  if (x.op === "android_sync") {
    const secretValue = randomBytes(32).toString("base64url");
    await stmt("INSERT INTO sync_metadata(id,value) VALUES('cursor-secret',?) ON CONFLICT(id) DO NOTHING", secretValue).run();
    const secret = (await one("SELECT value FROM sync_metadata WHERE id='cursor-secret'"))?.value;
    check(secret, "Incremental sync is not initialized.");
    const visibleLeadIds = gate.access.scope === "all" && !gate.multi
      ? []
      : (await all("SELECT id,data FROM records WHERE kind='lead'")).map((row) => unpack(row)).filter(gate.visible).map((lead) => lead.id).sort();
    const policy = createHash("sha256").update(JSON.stringify({
      userId: user.userId,
      multi: gate.multi,
      access: { ...gate.access, teamIds: [...(gate.access.teamIds || [])].sort() },
      modules: studioConfig.modules,
      // Related calls, messages, notes, tasks and work items inherit lead scope.
      // Reset a scoped client when reassignment changes the set of leads it can see.
      visibleLeadIds,
    })).digest("hex");
    const maximum = Number((await one("SELECT COALESCE(MAX(seq),0) AS seq FROM sync_changes"))?.seq || 0);
    const parsed = readSyncCursor(x.cursor, secret, now);
    const valid = parsed && parsed.userId === user.userId && parsed.policy === policy && parsed.seq <= maximum;
    const cursorFor = (seq) => signSyncCursor({ seq, userId: user.userId, policy, at: now }, secret);
    const channels = linkedHere ? await all("SELECT name,account,label,verified FROM channels") : [];
    const summary = await userSummary();
    if (!valid || x.snapshot === true) {
      const rows = await all(
        owner
          ? "SELECT * FROM records WHERE id>? ORDER BY id LIMIT 401"
          : "SELECT * FROM records WHERE kind<>'blueprint' AND id>? ORDER BY id LIMIT 401",
        x.after ? id.parse(x.after) : "",
      );
      const more = rows.length > 400;
      return {
        reset: !valid,
        snapshot: true,
        records: rows.slice(0, 400).map(unpack).filter(gate.visible),
        removed: [],
        next: more ? rows[399].id : null,
        more: false,
        cursor: valid ? x.cursor : cursorFor(maximum),
        channels,
        user: summary,
      };
    }
    const changes = await all("SELECT seq,record_id,kind,before_scope,deleted FROM sync_changes WHERE seq>? ORDER BY seq LIMIT 401", parsed.seq);
    const more = changes.length > 400;
    const page = changes.slice(0, 400);
    const ids = [...new Set(page.map((change) => change.record_id))];
    const currentRows = ids.length
      ? await all(`SELECT * FROM records WHERE id IN (${ids.map(() => "?").join(",")})`, ...ids)
      : [];
    const current = new Map(currentRows.map((row) => [row.id, unpack(row)]));
    const records = new Map();
    const removed = new Set();
    const revoked = new Set();
    for (const change of page) {
      const row = current.get(change.record_id);
      if (row && gate.visible(row)) {
        records.set(row.id, row);
        removed.delete(row.id);
          revoked.delete(row.id);
      } else {
        let before = change.before_scope;
        if (typeof before === "string") { try { before = JSON.parse(before); } catch { before = null; } }
        if (before && gate.visible({ id: change.record_id, kind: change.kind, ...before })) {
          records.delete(change.record_id);
          if (row) revoked.add(change.record_id);
          else removed.add(change.record_id);
        }
      }
    }
    const nextSeq = more ? Number(page.at(-1)?.seq || parsed.seq) : maximum;
    const prune = await stmt(
      "INSERT INTO sync_metadata(id,value) VALUES('sync-pruned',?) ON CONFLICT(id) DO UPDATE SET value=excluded.value WHERE sync_metadata.value::bigint < ? RETURNING id",
      String(now), String(now - 86400000),
    ).first();
    if (prune) await stmt("DELETE FROM sync_changes WHERE changed<?", now - cursorLifetime).run();
    return {
      reset: false,
      snapshot: false,
      records: [...records.values()],
      removed: [...removed],
      revoked: [...revoked],
      next: null,
      more,
      cursor: cursorFor(nextSeq),
      channels,
      user: summary,
    };
  }
  if (x.op === "start" || x.op === "load") {
    const rows = await all(
      owner
        ? "SELECT * FROM records WHERE id>? ORDER BY id LIMIT 401"
        : "SELECT * FROM records WHERE kind<>'blueprint' AND id>? ORDER BY id LIMIT 401",
      x.after ? id.parse(x.after) : "",
    );
    const more = rows.length > 400;
    const channels = linkedHere
      ? await all("SELECT name,account,label,verified FROM channels")
      : [];
    return {
      records: rows.slice(0, 400).map(unpack).filter(gate.visible),
      next: more ? rows[399].id : null,
      channels,
      user: {
        userId: user.userId,
        owner,
        email,
        canPublish,
        realtimeAvailable: Boolean(env.REALTIME_AVAILABLE),
        aiAvailable: !!(
          (env.NEON_AI_GATEWAY_BASE_URL && env.NEON_AI_GATEWAY_TOKEN) ||
          env.OPENAI_API_KEY
        ),
        aiGateway: !!(
          env.NEON_AI_GATEWAY_BASE_URL && env.NEON_AI_GATEWAY_TOKEN
        ),
        aiTranscribeAvailable: !!env.OPENAI_API_KEY,
        localAI: !!env.LOCAL_AI,
        name: owner ? await ownerName() : member.name,
        role: owner ? "Owner" : member.role,
        memberId: gate.access.memberId,
        access: describe(gate.access),
      },
      actions: owner
        ? await all(
            "SELECT actor,what,at,state FROM actions ORDER BY at DESC LIMIT 40",
          )
        : [],
    };
  }
  if (x.op === "export") {
    check(x.kind === "leads", "Choose what to export.");
    deny(gate.can("leads", "export"), "Your access does not include exporting leads.");
    const rows = (await all("SELECT * FROM records WHERE kind='lead' ORDER BY id LIMIT 20000"))
      .map(unpack)
      .filter(gate.visible);
    await audit("Exported " + rows.length + " leads").run();
    return { records: rows };
  }
  const validOwner = async (o, workspace) => {
    if (o === "me") return true;
    const m = await find(o);
    return m?.kind === "member" && workspaceOf(m) === workspace;
  };
  // The workspace always comes from the signed-in account. Only the installation owner may name one,
  // and it must exist; a record never moves between workspaces.
  const workspaceFor = async (r, old) => {
    if (old) return workspaceOf(old);
    if (!owner) return gate.access.workspace;
    if (!r.workspace || r.workspace === MAIN_WORKSPACE) return MAIN_WORKSPACE;
    check(await one("SELECT id FROM voice_workspaces WHERE id=?", id.parse(r.workspace)), "Choose an existing workspace.");
    return r.workspace;
  };
  if (x.op === "save" || x.op === "batch") {
    const rows = x.op === "save" ? [x.data] : x.rows;
    check(
      Array.isArray(rows) && rows.length > 0 && rows.length <= 200,
      "Import 1–200 contacts per batch.",
    );
    const changes = [],
      saved = [];
    let before = null;
    const seen = new Set();
    if (x.op === "batch") {
      for (const r of await all(
        "SELECT json_extract(data,'$.phone') AS p FROM records WHERE kind='lead' AND coalesce(json_extract(data,'$.workspace'),'main')=?",
        await workspaceFor(rows[0] || {}),
      ))
        if (r.p) seen.add(phone(r.p));
    }
    for (const r of rows) {
      const kind = r.kind;
      check(
        r.id !== businessId && r.id !== "setup" && r.id !== host.identity,
        "Reserved id.",
      );
      check(
        Object.hasOwn(schemas, kind) &&
          (x.op !== "batch" || (kind === "lead" && !r.rev)),
        "Unsupported record.",
      );
      check(kind !== "member" || owner, "Only the owner can edit the team.");
      const old = x.op === "batch" ? null : await find(r.id);
      before = old;
      const module = moduleOf(kind);
      if (module) {
        deny(gate.can(module, old ? "edit" : "create"));
        if (old) deny(gate.inScope(old), "This record is outside your access.");
      }
      check(
        !old ? !r.rev : old.kind === kind && old.rev === r.rev,
        "This record changed. Refresh before editing.",
      );
      check(!old?.published, "Published posts are read-only.");
      const data = schemas[kind].parse(r);
      // Records about a customer live in the customer's workspace.
      const workspace = owner && !old && data.lead ? workspaceOf(await find(data.lead)) : await workspaceFor(r, old);
      if (kind === "note") {
        data.author = old?.author || user.userId;
        data.authorName = old?.authorName || (owner ? await ownerName() : member.name);
      }
      if (["lead", "task"].includes(kind) && data.owner !== old?.owner)
        check(await validOwner(data.owner, workspace), "Choose a team member to assign.");
      if (kind === "lead" && !!data.archived !== !!old?.archived)
        deny(gate.can("leads", "delete"), "Your access does not allow archiving leads.");
      if (kind === "call") {
        check(!old, "Log a new call instead of replacing an existing call.");
        data.loggedBy = user.userId;
        data.agent = owner ? await ownerName() : member.name;
      }
      if (kind === "member") {
        const validRoles = (studioConfig.roles || []).map((ro) => ro.name).filter((n) => n !== "Owner");
        check(
          validRoles.includes(data.role) || ["Sales", "Manager", "Social media"].includes(data.role),
          "Choose a valid team role.",
        );
        check(
          !data.enabled || data.email,
          "Enter a team email to grant access.",
        );
        check(
          !data.email || data.email.toLowerCase() !== host.email,
          "The owner already has access.",
        );
        if (data.email)
          check(
            !(await one(
              "SELECT id FROM records WHERE kind='member' AND lower(json_extract(data,'$.email'))=? AND id<>?",
              data.email.toLowerCase(),
              r.id,
            )),
            "That team email is already listed.",
          );
      }
      if (kind === "lead") {
        if (data.phone)
          check(
            /^[0-9 +().-]{7,30}$/.test(data.phone) &&
              /^\d{8,15}$/.test(phone(data.phone)),
            "Enter a valid phone number.",
          );
        if (data.phone && x.op === "batch") {
          if (seen.has(phone(data.phone))) continue;
          seen.add(phone(data.phone));
        }
        if (data.phone && x.op === "save")
          check(
            !(await one(
              "SELECT id FROM records WHERE kind='lead' AND json_extract(data,'$.normalized')=? AND id<>? AND coalesce(json_extract(data,'$.workspace'),'main')=?",
              phone(data.phone),
              r.id,
              workspace,
            )),
            "This number is already in Leads. Search for it before adding another.",
          );
        data.normalized = phone(data.phone);
        if (old?.remote)
          check(
            old.channel === data.channel &&
              (old.channel !== "WhatsApp" ||
                data.normalized === old.normalized),
            "Synced accounts and WhatsApp numbers cannot be reassigned.",
          );
        if (pipelineOf(studioConfig).isWon(data.stage)) data.wonAt = old?.wonAt || now;
        else data.wonAt = null;
        if (studioConfig.leadFields?.length) {
          try {
            data.custom = validateCustomFields(r.custom ?? old?.custom ?? {}, studioConfig.leadFields);
          } catch (e) {
            throw new Problem(e.message);
          }
        } else if (r.custom) {
          data.custom = r.custom;
        }
        const activeStages = studioConfig.pipelines?.[0]?.stages || [];
        const targetStage = activeStages.find((s) => s.name === data.stage);
        if (targetStage?.requiredFields?.length) {
          for (const fk of targetStage.requiredFields) {
            const val = data.custom?.[fk] ?? data[fk];
            check(val !== undefined && val !== null && String(val).trim() !== "", `Field "${fk}" is required for stage ${data.stage}.`);
          }
        }
        const prevHistory = Array.isArray(old?.stageHistory) ? old.stageHistory : [];
        if (!old || old.stage !== data.stage) {
          data.stageHistory = [
            ...prevHistory.slice(-49),
            {
              from: old?.stage || null,
              to: data.stage,
              at: now,
              by: user.userId,
              byName: owner ? await ownerName() : member.name,
            },
          ];
        } else {
          data.stageHistory = prevHistory;
        }
      }
      if (data.lead) {
        const linked = await find(data.lead);
        check(
          linked?.kind === "lead" && (owner || workspaceOf(linked) === workspace),
          "Choose an existing lead.",
        );
      }
      if (module && ["note", "call"].includes(kind))
        deny(gate.leadInScope(data.lead), "This customer is outside your access.");
      const row = {
        ...old,
        ...data,
        id: id.parse(r.id),
        kind,
        created:
          old?.created ||
          (kind === "lead" && r.created
            ? Math.min(now, time.parse(r.created))
            : now),
      };
      if (workspace !== MAIN_WORKSPACE) row.workspace = workspace;
      // New records must land inside the creator's scope; reassigning an existing record is an edit.
      if (module && !old) deny(gate.inScope({ ...row, loggedBy: user.userId, author: user.userId }), "Assign new records to yourself or your team.");
      changes.push(old ? update(row) : insert(row));
      if (kind === "member" && old &&
          (!data.enabled || data.email.toLowerCase() !== String(old.email || "").toLowerCase())) {
        const account = await one("SELECT id FROM accounts WHERE lower(email)=?", String(old.email || "").toLowerCase());
        if (account) changes.push(stmt("DELETE FROM sessions WHERE who=?", account.id));
      }
      saved.push({ ...row, rev: (old?.rev || 0) + 1 });
    }
    if (x.op === "batch") {
      changes.push(
        stmt(
          "INSERT INTO import_jobs(id,actor,kind,filename,total_rows,imported_rows,skipped_rows,status,created_at) VALUES(?,?,?,?,?,?,?,?,?)",
          "imp_" + crypto.randomUUID(),
          email,
          "leads",
          String(x.filename || "csv-import").slice(0, 120),
          rows.length,
          saved.length,
          rows.length - saved.length,
          "completed",
          now,
        ),
      );
    }
    changes.push(
      audit(
        x.op === "batch"
          ? "Imported " + saved.length + " leads"
          : (rows[0].rev ? "Updated " : "Created ") + rows[0].kind,
      ),
    );
    const results = await db.batch(changes);
    check(
      results.every((r) => r.meta.changes),
      "The record changed. Refresh and retry.",
    );
    if (x.op === "save" && saved.length === 1) {
      const rec = saved[0];
      if (rec.kind === "lead") {
        // Any other edit of a lead is not a stage change.
        const trigger = !before ? "lead_created" : before.stage !== rec.stage ? "stage_changed" : null;
        const autoRes = trigger && await runAutomations({ trigger, record: rec, previous: before, actorEmail: email, now, find, insert, update, stmt });
        if (autoRes?.createdRecords?.length) saved.push(...autoRes.createdRecords);
      } else if (rec.kind === "call") {
        const autoRes = await runAutomations({ trigger: "call_logged", record: rec, previous: null, actorEmail: email, now, find, insert, update, stmt });
        if (autoRes?.createdRecords?.length) saved.push(...autoRes.createdRecords);
      }
    }
    const newLeads = saved.filter((r) => r.kind === "lead" && r.rev === 1);
    if (studioConfig.modules?.aivoice?.enabled === true) {
      // An imported list can join a campaign, but never sets off a call for every row.
      if (newLeads.length) await (x.op === "save" ? leadsArrived : enrolNewLeads)(env, newLeads, email);
      if (x.op === "save") for (const r of saved) if (r.rev === 1 && isMissed(r)) await missedCall(env, r.lead, r.id, email);
    }
    return { saved };
  }
  if (x.op === "remove") {
    const row = await find(x.id);
    check(
      row &&
        row.rev === x.rev &&
        ["snippet", "post", "task", "member"].includes(row.kind) &&
        !row.published,
      "Cannot remove this record. Refresh to check its status.",
    );
    check(row.kind !== "member" || owner, "Owner access required.");
    if (row.kind !== "member") {
      deny(gate.can(moduleOf(row.kind), "delete"));
      deny(gate.inScope(row), "This record is outside your access.");
    }
    if (row.kind === "member")
      check(
        !(await one(
          "SELECT id FROM records WHERE json_extract(data,'$.owner')=?",
          row.id,
        )),
        "Reassign this person’s leads, tasks and workflow records first.",
      );
    await db.batch([
      stmt("DELETE FROM records WHERE id=? AND rev=?", row.id, row.rev),
      audit("Removed " + row.kind),
    ]);
    return { ok: true };
  }
  if (x.op === "connect") {
    check(owner, "Owner access required.");
    const c = credential.parse(x.data);
    check(
      !c.relay || c.readKey.length >= 32,
      "Provide the WhatsApp receiver’s read key.",
    );
    const channel = await identify(c);
    const cipher = await vault(env, c.channel, channel);
    await db.batch([
      stmt(
        "INSERT INTO channels VALUES(?,?,?,?,?) ON CONFLICT(name) DO UPDATE SET account=excluded.account,label=excluded.label,secret=excluded.secret,verified=excluded.verified",
        c.channel,
        channel.account,
        channel.label,
        cipher,
        now,
      ),
      audit("Linked " + c.channel),
    ]);
    return { ok: true };
  }
  deny(linkedHere, "Linked accounts are managed by the agency workspace.");
  const channel = z.enum(networks).parse(x.channel);
  if (x.op === "disconnect") {
    check(owner, "Owner access required.");
    await db.batch([
      stmt("DELETE FROM channels WHERE name=?", channel),
      audit("Disconnected " + channel),
    ]);
    return { ok: true };
  }
  const row = await one("SELECT * FROM channels WHERE name=?", channel);
  check(row, "Connect " + channel + " first.");
  const c = await vault(env, channel, row.secret, true);
  check(x.account === c.account, "The account changed. Refresh to continue.");
  if (x.op === "sync") {
    deny(gate.can("inbox", "edit"), "Your access does not include syncing the inbox.");
    const events = (await inbox(c, !!x.comments)).filter(socialTime);
    const queries = [],
      links = new Map();
    for (const e of events.sort((a, b) => a.created - b.created)) {
      const remote = String(e.remote),
        wa = channel === "WhatsApp";
      if (!links.has(remote)) {
        let lead = unpack(
          await one(
            "SELECT * FROM records WHERE kind='lead' AND json_extract(data,'$.account')=? AND json_extract(data,'$.remote')=? AND json_extract(data,'$.channel')=?",
            c.account,
            remote,
            channel,
          ),
        );
        if (!lead && wa) {
          lead = unpack(
            await one(
              "SELECT * FROM records WHERE kind='lead' AND json_extract(data,'$.normalized')=? AND json_extract(data,'$.channel')='WhatsApp' AND json_extract(data,'$.account') IS NULL",
              remote,
            ),
          );
          if (lead)
            queries.push(update({ ...lead, remote, account: c.account }));
        }
        if (!lead) {
          lead = {
            id: "l_" + (await hash(channel + c.account + ":" + remote)),
            kind: "lead",
            remote,
            account: c.account,
            channel,
            phone: wa ? "+" + remote : "",
            normalized: wa ? remote : "",
            name: e.name.slice(0, 150),
            created: e.created,
            company: "",
            city: "",
            email: "",
            service: "General enquiry",
            stage: pipelineOf(studioConfig).first,
            owner: "me",
            value: 0,
            permission: "Unknown",
          };
          queries.push(insert(lead, true));
        }
        links.set(remote, lead.id);
      }
      queries.push(
        insert(
          {
            id: "m_" + (await hash(channel + c.account + ":" + e.mid)),
            kind: "msg",
            lead: links.get(remote),
            body: e.body.slice(0, 6000),
            dir: e.dir,
            mid: e.mid,
            comment: e.comment,
            post: e.post,
            created: e.created,
          },
          true,
        ),
      );
    }
    let added = 0;
    for (let n = 0; n < queries.length; n += 60) {
      const result = await db.batch(queries.slice(n, n + 60));
      added += result.reduce((s, r) => s + r.meta.changes, 0);
    }
    await acknowledge(c, events);
    await audit(
      "Synced " + channel + " " + (x.comments ? "comments" : "messages"),
    ).run();
    return { added };
  }
  check(["send", "publish"].includes(x.op), "Unknown operation.");
  const item = await find(x.id);
  check(item && item.channel === channel, "Open the correct channel first.");
  deny(gate.visible(item), "This record is outside your access.");
  deny(x.op === "publish" ? gate.can("social", "edit") : gate.can("inbox", "create"));
  const posting = x.op === "publish";
  const action = posting
    ? "post_" + item.id + "_" + item.rev
    : "send_" + id.parse(x.nonce);
  if (posting)
    check(
      canPublish &&
        item.kind === "post" &&
        !item.published &&
        item.rev === x.rev,
      "Post changed or insufficient permission. Refresh before publishing.",
    );
  else
    check(
      item.kind === "lead" && item.rev === x.rev,
      "The lead changed. Refresh before replying.",
    );
  const reserved = await stmt(
    "INSERT OR IGNORE INTO actions VALUES(?,?,?,?,?)",
    action,
    email,
    (posting ? "Publish to " : "Reply on ") + channel,
    now,
    "pending",
  ).run();
  check(
    reserved.meta.changes,
    "Request already handled or pending. Check the account before retrying.",
  );
  try {
    if (posting) {
      const postId = await publish(c, item);
      const result = await update({
        ...item,
        published: Date.now(),
        postId,
      }).run();
      check(
        result.meta.changes,
        "Published, but the draft changed. Check Meta before publishing again.",
      );
    } else {
      const m = message.parse(x.data);
      const thread = await one(
        "SELECT MAX(json_extract(data,'$.created')) AS t FROM records WHERE kind='msg' AND json_extract(data,'$.lead')=? AND json_extract(data,'$.dir')='in' AND coalesce(json_extract(data,'$.comment'),0)=0",
        item.id,
      );
      const comment = x.comment ? await find(x.comment) : null;
      if (x.comment)
        check(
          comment?.lead === item.id && comment.comment && comment.dir === "in",
          "Invalid comment.",
        );
      const mid = await sendReply(c, item, m, thread?.t, comment?.mid);
      const msg = {
        id: "m_" + (await hash(channel + c.account + ":" + mid)),
        kind: "msg",
        lead: item.id,
        dir: "out",
        mid,
        body: m.template
          ? "Template · " +
            m.template +
            (m.parameters?.length ? " — " + m.parameters.join(" · ") : "")
          : m.body,
        created: Date.now(),
        comment: Boolean(comment),
        replyTo: comment?.id,
      };
      await insert(msg, true).run();
    }
    await stmt("UPDATE actions SET state='accepted' WHERE id=?", action).run();
    return { ok: true };
  } catch (error) {
    await stmt("UPDATE actions SET state='check' WHERE id=?", action).run();
    throw error;
  }
}
