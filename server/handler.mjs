import {
  isBusinessAdmin,
  normalizeStudioConfig,
  pipelineOf,
  validateCustomFields,
} from "../app/config-studio.mjs";
import { studio } from "./studio.mjs";
import { voice } from "./voice.mjs";
import { checkRules, runAutomations } from "./automations.mjs";
import { handleAi } from "./ai-features.mjs";
import { aivoice } from "./aivoice/index.mjs";
import { isMissed } from "./aivoice/auto.mjs";
import { recordingSchema, sessionSchema, updateCall } from "./recordings.mjs";
import { exportVoice } from "./aivoice/export.mjs";
import { vault } from "./vault.mjs";
import { MAIN_WORKSPACE, workspaceOf } from "../app/voice-config.mjs";
import { accessSchema, describe, load as accessFor, moduleOf, deny } from "./access.mjs";
import { z } from "zod";
import { networks, check, Problem, phone } from "./meta.mjs";
import { businesses, businessConfig, configId, isConfigId, profileId, resolveBusiness } from "./businesses.mjs";
import { androidSync } from "./sync.mjs";
import { channels } from "./channels.mjs";
import { callReviewRetention } from "./retention.mjs";
import { jobKey, jobStatement, runJobs } from "./jobs.mjs";
import { leads } from "./leads/index.mjs";
import { contactedStatement } from "./leads/handover.mjs";
import "./work.mjs";
const str = z.string().trim().max(220),
  required = str.min(1),
  id = z.string().regex(/^[a-zA-Z0-9_-]{1,100}$/),
  time = z.number().int().min(1).max(9000000000000);
const body = z.string().trim().min(1).max(5000);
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
    at: z.number().int().positive().optional(), // When the call was, if it is added later. It becomes `created`.
    session: sessionSchema.optional(), // A call from the app is saved before the dialer opens and completed afterwards.
    recording: recordingSchema.optional(),
  }),
  note: z.object({ lead: id, body }),
  member: z.object({
    name: required,
    email: z.union([z.literal(""), str.email()]),
    role: required.max(40),
    enabled: z.boolean(),
    // null returns the member to the defaults of their role.
    access: accessSchema.nullable().optional(),
    // Which qualified customers this person can take over. Empty lists mean "any".
    work: z.object({
      available: z.boolean().default(true),
      languages: z.array(str.max(40)).max(12).default([]),
      services: z.array(str.max(120)).max(30).default([]),
      maxOpen: z.number().int().min(0).max(1000).default(0),
      priority: z.number().int().min(1).max(3).default(2),
    }).optional(),
  }),
  snippet: z.object({ title: required, body }),
};
const unpack = (r) =>
  r ? { ...JSON.parse(r.data), id: r.id, kind: r.kind, rev: r.rev } : null;
export async function handle(env, user, x) {
  const db = env.DB,
    now = Date.now(),
    stmt = (q, ...a) => (a.length ? db.prepare(q).bind(...a) : db.prepare(q));
  const one = (q, ...a) => stmt(q, ...a).first(),
    all = async (q, ...a) => (await stmt(q, ...a).all()).results;
  const findAny = async (k) =>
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
  // The business is decided from the memberships of this account. `x.business` only says which of them is meant.
  const { business, member, memberships } = await resolveBusiness({ all, one, owner, email, wanted: x.business });
  check(
    owner || member,
    "The owner must grant your account access to Priority CRM.",
  );
  /** Where new things go: the open business. The Super Admin's view of everything writes to the first one. */
  const home = business || MAIN_WORKSPACE;
  const admin = owner || isBusinessAdmin(member?.role);
  const { config: studioConfig, row: studioRow } = await businessConfig(findAny, home);
  const profileRow = (await findAny(profileId(home))) || (await findAny(profileId(MAIN_WORKSPACE)));
  const shared = [studioRow?.id || configId(home), profileRow?.id || profileId(home)];
  /** Limits a record query to the open business, plus the settings that apply there. */
  const within = business ? { sql: " AND (business_id=? OR id IN (?,?))", values: [business, ...shared] } : { sql: "", values: [] };
  // Whatever is looked up by id is looked up inside the open business.
  const find = async (k) => {
    const row = await one("SELECT * FROM records WHERE id=?", id.parse(k));
    return row && (!business || row.business_id === business || shared.includes(row.id) || (owner && row.kind === "blueprint")) ? unpack(row) : null;
  };
  await callReviewRetention({ env, stmt, all, findAny, now });
  // Record scope and module permissions; enforced for every read and write below.
  const gate = await accessFor({ all, owner, member, userId: user.userId, studioConfig, business, shared });
  const overdueRules = async () =>
    [studioConfig, ...(business ? [] : (await all("SELECT data FROM records WHERE kind='studio_config'")).map((r) => JSON.parse(r.data).config))].some((cfg) => cfg?.automations?.some((rule) => rule?.enabled && rule.trigger === "task_overdue"));
  if (["start", "load", "android_sync"].includes(x.op) && (await overdueRules())) {
    const overdueTasks = (await all(
      "SELECT * FROM records WHERE kind='task' AND CAST(json_extract(data,'$.done') AS TEXT) IN ('false','0') AND CAST(json_extract(data,'$.due') AS BIGINT)<=?" + (business ? " AND business_id=?" : "") + " ORDER BY id LIMIT 500",
      now,
      ...(business ? [business] : []),
    )).map(unpack);
    for (const task of overdueTasks) {
      // Everyone signs in and loads through here, so a failing rule may never stop it.
      await runAutomations({ trigger: "task_overdue", record: task, previous: null, actorEmail: "system", now, find: findAny, insert, update, stmt, transaction: env.TRANSACTION }).catch((e) => console.error("Overdue rules failed", { task: task.id, message: e.message }));
    }
  }
  if (x.op === "access")
    return { memberId: gate.access.memberId, access: describe(gate.access), admin, role: owner ? "Owner" : member.role, multi: gate.multi, business };
  const audit = (what, state = "saved", k = crypto.randomUUID()) =>
    stmt("INSERT INTO actions(id,actor,what,at,state,business_id) VALUES(?,?,?,?,?,?)", k, email, what, now, state, home);
  if (x.op === "businesses") return businesses({ x, owner, stmt, one, all, find: findAny, transaction: env.TRANSACTION, email, now });
  if (x.op === "notifications") {
    if (x.action === "markRead" && x.id) {
      const n = await find(x.id);
      check(n?.kind === "notification" && gate.inScope(n), "Notification not found.");
      const updated = { ...n, read: true };
      await update(updated).run();
      return { saved: [{ ...updated, rev: (n.rev || 1) + 1 }] };
    }
    if (x.action === "markAllRead") {
      const rows = (await all("SELECT * FROM records WHERE kind='notification' AND json_extract(data,'$.recipient')=?" + within.sql + " ORDER BY updated DESC LIMIT 100", gate.access.memberId, ...within.values))
        .map(unpack)
        .filter((n) => gate.inScope(n) && !n.read);
      for (const n of rows) await update({ ...n, read: true }).run();
      return { count: rows.length };
    }
    const list = (await all("SELECT * FROM records WHERE kind='notification' AND json_extract(data,'$.recipient')=?" + within.sql + " ORDER BY updated DESC LIMIT 100", gate.access.memberId, ...within.values))
      .map(unpack)
      .filter(gate.inScope);
    return { notifications: list };
  }
  if (x.op === "config_export") {
    check(admin, "Only the owner can export installation configuration.");
    const profile = profileRow;
    const workflows = (await all("SELECT * FROM records WHERE kind IN ('workflow','blueprint')" + within.sql, ...within.values)).map(unpack);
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
    check(admin, "Only the owner can import installation configuration.");
    check(x.bundle && x.bundle.format === "priority-crm-install-v1", "Invalid configuration bundle.");
    const nextCfg = normalizeStudioConfig(x.bundle.studioConfig);
    // Rules from another installation may name people and stages that do not exist here. Those arrive switched off.
    for (const [i, rule] of nextCfg.automations.entries()) {
      const { problem, automations } = await checkRules({ ...nextCfg, automations: [rule] }, null, { find, stmt }, home);
      nextCfg.automations[i] = problem ? { ...rule, enabled: false } : automations[0];
    }
    const oldCfg = await find(configId(home));
    const cfgRec = {
      id: configId(home),
      kind: "studio_config",
      created: oldCfg?.created || now,
      updated: now,
      ...(oldCfg ? { rev: oldCfg.rev } : {}),
      config: nextCfg,
      ...(home === MAIN_WORKSPACE ? {} : { workspace: home }),
    };
    await db.batch([oldCfg ? update(cfgRec) : insert(cfgRec), audit("Imported installation configuration")]);
    return { ok: true, studioConfig: nextCfg };
  }
  if (x.op === "import_history") {
    check(admin, "Only the owner can view import history.");
    return {
      jobs: await all("SELECT * FROM import_jobs" + (business ? " WHERE business_id=?" : "") + " ORDER BY created_at DESC LIMIT 50", ...(business ? [business] : [])),
    };
  }
  if (x.op === "automation_history") {
    check(admin, "Only the owner can view automation history.");
    return {
      runs: await all("SELECT * FROM automation_runs" + (business ? " WHERE business_id=?" : "") + " ORDER BY executed_at DESC LIMIT 50", ...(business ? [business] : [])),
    };
  }
  if (x.op === "backup") {
    check(owner, "Only the owner can create a workspace backup.");
    // One file in memory. A larger CRM is saved with the complete backup on the server, never cut short without a word.
    const most = 20000, records = (await all("SELECT * FROM records ORDER BY id LIMIT ?", most + 1)).map(unpack);
    check(records.length <= most, "This CRM is too large for one download. Use the complete backup on the server: npm run backup.");
    const aiVoice = await exportVoice(all, most);
    await audit("Created workspace backup").run();
    return { format: "priority-crm-backup-v1", exportedAt: now, records, aiVoice, reviews: (await all("SELECT call_id,data,updated FROM call_reviews ORDER BY call_id LIMIT 20000")).map((r) => ({ call: r.call_id, updated: r.updated, ...JSON.parse(r.data) })) };
  }
  const linkedChannels = () => all("SELECT name,account,label,verified FROM channels WHERE business_id=? ORDER BY name", home);
  if (x.op === "aivoice")
    return aivoice({ x: owner && !x.workspace && business ? { ...x, workspace: business } : x, env, user, gate, email, now, find, insert, update, studioConfig, role: owner ? "Owner" : member.role });
  if (x.op === "studio")
    return studio({ x, db, owner, admin, home, find, insert, update, audit, now, gate, stmt });
  if (x.op === "ai")
    return handleAi({ x, env, all, find, gate, audit, now, owner, studioConfig, within });
  const ownerName = async () => {
    const p = await findAny(profileId(MAIN_WORKSPACE));
    return p?.kind === "profile" ? p.config.owner : "Owner";
  };
  const userSummary = async () => ({
    userId: user.userId,
    owner,
    email,
    realtimeAvailable: Boolean(env.REALTIME_AVAILABLE),
    aiAvailable: !!((env.NEON_AI_GATEWAY_BASE_URL && env.NEON_AI_GATEWAY_TOKEN) || env.OPENAI_API_KEY),
    aiGateway: !!(env.NEON_AI_GATEWAY_BASE_URL && env.NEON_AI_GATEWAY_TOKEN),
    aiTranscribeAvailable: !!env.OPENAI_API_KEY,
    localAI: !!env.LOCAL_AI,
    name: owner ? await ownerName() : member.name,
    role: owner ? "Owner" : member.role,
    memberId: gate.access.memberId,
    // Set while the password is the one an admin gave. The account locks then.
    temporaryUntil: user.temporaryUntil ?? null,
    access: describe(gate.access),
    admin,
    business,
    // Every business this account may open. The Super Admin may open all of them.
    businesses: owner
      ? (await all("SELECT id,name,status FROM voice_workspaces ORDER BY id<>'main',lower(name)")).map((b) => ({ ...b, role: "Owner" }))
      : memberships.filter((m) => m.active).map((m) => ({ id: m.business, name: m.name, status: "active", role: m.member.role })),
  });
  const c = { x, env, db, user, email, owner, admin, member, business, home, gate, studioConfig, now, stmt, one, all, find, insert, update, audit, within, linkedChannels, userSummary };
  if (x.op === "leads") return leads({ ...c, name: owner ? await ownerName() : member.name });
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
      authorName: async () => (owner ? ownerName() : member.name),
      gate,
      within,
      unpack,
      admin,
      business,
      policy: studioConfig.recording,
    });
  if (x.op === "call") {
    // The phone completes a call it began: it ended, how long it took, how far its recording is.
    const jobs = [], done = await updateCall({
      x, find, gate, user, update, db, now,
      event: (call) => {
        const place = workspaceOf(call) === MAIN_WORKSPACE ? home : workspaceOf(call), add = (kind, key, payload) => { const k = jobKey(kind, key); if (!jobs.includes(k)) jobs.push(k); return { ...jobStatement(stmt, { business: place, kind, key: k, payload, now }), optional: true }; };
        return [
          add("record_event", call.id + ":ended", { trigger: "call_logged", id: call.id, rev: call.rev + 1, by: email, actor: gate.access.memberId }),
          contactedStatement(stmt, call.lead, now),
          ...(studioConfig.modules?.aivoice?.enabled === true && isMissed(call) ? [add("missed_call", call.id, { lead: call.lead, ref: call.id, by: email })] : []),
        ];
      },
    });
    await runJobs(env, { keys: jobs, now });
    return { saved: done.saved };
  }
  if (x.op === "android_sync") return androidSync(c);
  if (x.op === "start" || x.op === "load") {
    const rows = await all(
      "SELECT * FROM records WHERE " + (owner ? "" : "kind<>'blueprint' AND ") + "id>?" + within.sql + " ORDER BY id LIMIT 401",
      x.after ? id.parse(x.after) : "",
      ...within.values,
    );
    const more = rows.length > 400;
    return {
      records: rows.slice(0, 400).map(unpack).filter(gate.visible),
      next: more ? rows[399].id : null,
      channels: await linkedChannels(),
      user: await userSummary(),
      actions: admin
        ? await all(
            "SELECT actor,what,at,state FROM actions" + (business ? " WHERE business_id=?" : "") + " ORDER BY at DESC LIMIT 40",
            ...(business ? [business] : []),
          )
        : [],
    };
  }
  if (x.op === "export") {
    check(x.kind === "leads", "Choose what to export.");
    deny(gate.can("leads", "export"), "Your access does not include exporting leads.");
    const rows = (await all("SELECT * FROM records WHERE kind='lead'" + within.sql + " ORDER BY id LIMIT 20000", ...within.values))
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
    check(!business || !r.workspace || r.workspace === business, "This record belongs to another business.");
    if (business) return business;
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
    const seen = new Set();
    // What follows from a save is written down with it, so it still happens when the server stops right after.
    const jobs = [], importId = crypto.randomUUID(), aivoiceOn = studioConfig.modules?.aivoice?.enabled === true;
    const work = (kind, key, payload, place) => {
      jobs.push(jobKey(kind, key));
      changes.push(jobStatement(stmt, { business: place, kind, key: jobKey(kind, key), payload, now }));
    };
    const enquiry = (lead, source) =>
      stmt("INSERT INTO lead_enquiries(id,business_id,lead_id,source,source_id,external_id,status,service,received_at,updated_at) VALUES(?,?,?,?,?,?,'created',?,?,?)",
        "le_" + crypto.randomUUID().replaceAll("-", ""), workspaceOf(lead), lead.id, source, source === "import" ? importId : "", lead.id, lead.service, lead.created || now, now);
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
        !isConfigId(r.id) && r.id !== "setup" && r.id !== host.identity,
        "Reserved id.",
      );
      check(
        Object.hasOwn(schemas, kind) &&
          (x.op !== "batch" || (kind === "lead" && !r.rev)),
        "Unsupported record.",
      );
      check(kind !== "member" || admin, "Only the owner can edit the team.");
      const old = x.op === "batch" ? null : await find(r.id);
      if (kind === "member" && !owner) check(!isBusinessAdmin(r.role) && !isBusinessAdmin(old?.role), "Only the Super Admin can appoint or change a Business Admin.");
      const module = moduleOf(kind);
      if (module) {
        deny(gate.can(module, old ? "edit" : "create"));
        if (old) deny(gate.inScope(old), "This record is outside your access.");
      }
      check(
        !old ? !r.rev : old.kind === kind && old.rev === r.rev,
        "This record changed. Refresh before editing.",
      );
      // An employee's list belongs to that employee unless it names somebody else.
      const data = schemas[kind].parse(x.op === "batch" && !owner && (!r.owner || r.owner === "me") ? { ...r, owner: gate.access.memberId } : r);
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
              "SELECT id FROM records WHERE kind='member' AND lower(json_extract(data,'$.email'))=? AND id<>? AND business_id=?",
              data.email.toLowerCase(),
              r.id,
              workspace,
            )),
            "That team email is already listed.",
          );
        // One person in two businesses is the Super Admin's decision. A Business Admin never reaches into another business.
        if (data.email && !owner && data.email.toLowerCase() !== old?.email?.toLowerCase())
          check(
            !(await one("SELECT id FROM records WHERE kind='member' AND lower(json_extract(data,'$.email'))=? AND business_id<>?", data.email.toLowerCase(), workspace)),
            "This email cannot be used here. Use another one, or ask the Super Admin.",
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
            // A field that became required later does not lock the leads that came before it, and a list cannot carry it.
            const fields = studioConfig.leadFields.map((f) => (f.required && (x.op === "batch" || (old && !String(old.custom?.[f.key] ?? "").trim() && !String(r.custom?.[f.key] ?? "").trim())) ? { ...f, required: false } : f));
            // Values of fields that are no longer in the settings are kept.
            data.custom = { ...old?.custom, ...validateCustomFields(r.custom ?? old?.custom ?? {}, fields) };
          } catch (e) {
            throw new Problem(e.message);
          }
        } else if (r.custom) {
          data.custom = r.custom;
        }
        const names = pipelineOf(studioConfig).names;
        if (x.op === "batch" && !names.includes(data.stage)) data.stage = names[0];
        check(names.includes(data.stage) || data.stage === old?.stage, "Choose a stage of this business: " + names.join(", ") + ".");
        const activeStages = studioConfig.pipelines?.[0]?.stages || [];
        const targetStage = activeStages.find((s) => s.name === data.stage);
        // Only entering a stage asks for its fields. Tagging or reading an older lead does not.
        if (targetStage?.requiredFields?.length && data.stage !== old?.stage) {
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
          linked?.kind === "lead" && workspaceOf(linked) === workspace,
          "Choose an existing lead.",
        );
      }
      if (module && (["note", "call"].includes(kind) || (kind === "task" && data.lead && data.lead !== old?.lead)))
        deny(gate.leadInScope(data.lead), "This customer is outside your access.");
      // A task marked for the AI telephones the customer, so it needs the right to start calls.
      if (kind === "task" && data.aiCall && !old?.aiCall) deny(gate.voice("callsPlace"), "Your access does not include AI calls.");
      const row = {
        ...old,
        ...data,
        id: id.parse(r.id),
        kind,
        created:
          old?.created ||
          (kind === "lead" && r.created
            ? Math.min(now, time.parse(r.created))
            : kind === "call" && data.at
              ? Math.max(now - 366 * 86400000, Math.min(now, data.at))
              : now),
      };
      delete row.at;
      if (workspace !== MAIN_WORKSPACE) row.workspace = workspace;
      // New records must land inside the creator's scope; reassigning an existing record is an edit.
      if (module && !old) deny(gate.inScope({ ...row, loggedBy: user.userId, author: user.userId }), "Assign new records to yourself or your team.");
      changes.push(old ? update(row) : insert(row));
      if (kind === "member" && old &&
          (!data.enabled || data.email.toLowerCase() !== String(old.email || "").toLowerCase())) {
        const account = await one("SELECT id FROM accounts WHERE lower(email)=?", String(old.email || "").toLowerCase());
        // Somebody who still works in another business stays signed in there.
        if (account && !(await one("SELECT 1 AS x FROM records WHERE kind='member' AND id<>? AND lower(json_extract(data,'$.email'))=? AND json_extract(data,'$.enabled')=1", old.id, String(old.email || "").toLowerCase()))) changes.push({ ...stmt("DELETE FROM sessions WHERE who=?", account.id), optional: true });
      }
      const rev = (old?.rev || 0) + 1;
      saved.push({ ...row, rev });
      const event = (trigger, extra = {}) => work("record_event", row.id + ":" + rev + (trigger.endsWith("assigned") ? ":" + trigger : ""), { trigger, id: row.id, rev, by: email, actor: gate.access.memberId, ...extra }, workspace);
      if (x.op === "save" && kind === "lead") {
        // Any other edit of a lead is not a stage change.
        if (!old) event("lead_created");
        else if (old.stage !== row.stage) event("stage_changed", { previous: { stage: old.stage } });
        if (old && old.owner !== row.owner) event("lead_assigned");
      }
      // A call that is only being dialled is no contact yet. Its rules run when it is completed.
      if (kind === "call" && row.session?.state !== "dialling") {
        event("call_logged");
        changes.push({ ...contactedStatement(stmt, data.lead, now), optional: true });
      }
      if (kind === "task" && !row.done && row.owner !== old?.owner) event("task_assigned");
      if (kind === "lead" && !old) changes.push(enquiry(row, x.op === "batch" ? "import" : "manual"));
      if (aivoiceOn && x.op === "save") {
        if (kind === "lead" && !old) work("lead_arrived", "record:" + row.id, { ids: [row.id], by: email }, workspace);
        if (kind === "call" && isMissed(row)) work("missed_call", row.id, { lead: row.lead, ref: row.id, by: email }, workspace);
      }
    }
    // An imported list can join a campaign, but never sets off a call for every row.
    if (x.op === "batch" && aivoiceOn && saved.length) work("lead_arrived", "import:" + importId, { ids: saved.map((r) => r.id), by: email, imported: true }, await workspaceFor(rows[0] || {}));
    if (x.op === "batch") {
      changes.push(
        stmt(
          "INSERT INTO import_jobs(id,actor,kind,filename,total_rows,imported_rows,skipped_rows,status,created_at,business_id) VALUES(?,?,?,?,?,?,?,?,?,?)",
          "imp_" + importId,
          email,
          "leads",
          String(x.filename || "csv-import").slice(0, 120),
          rows.length,
          saved.length,
          rows.length - saved.length,
          "completed",
          now,
          home,
        ),
      );
    }
    changes.push(
      audit(
        x.op === "batch"
          ? "Imported " + saved.length + " leads"
          : (rows[0].rev ? "Updated " : "Created ") + rows[0].kind + (rows[0].kind === "member" ? " " + rows[0].name + " (" + rows[0].role + (rows[0].enabled ? "" : ", switched off") + ")" : ""),
      ),
    );
    const results = await db.batch(changes);
    check(
      results.every((r, i) => r.meta.changes || changes[i].optional),
      "The record changed. Refresh and retry.",
    );
    const done = await runJobs(env, { keys: jobs, limit: 100, now });
    for (const r of done) if (r.result?.createdRecords?.length) saved.push(...r.result.createdRecords);
    // A rule may have moved or reassigned the lead: answer with what is stored now.
    if (x.op === "save" && saved[0]?.kind === "lead" && done.some((r) => r.result?.executed?.length)) saved[0] = (await find(saved[0].id)) || saved[0];
    return { saved };
  }
  if (x.op === "remove") {
    const row = await find(x.id);
    check(
      row &&
        row.rev === x.rev &&
        ["snippet", "task", "member"].includes(row.kind),
      "Cannot remove this record. Refresh to check its status.",
    );
    check(row.kind !== "member" || (admin && (owner || !isBusinessAdmin(row.role))), "Owner access required.");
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
  return channels(c);
}
