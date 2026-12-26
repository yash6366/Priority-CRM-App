// Server-side workflow automation engine with idempotency, loop prevention, and execution history.
import { STUDIO_CONFIG_ID, defaultStudioConfig, pipelineOf } from "../app/config-studio.mjs";
import { workspaceOf } from "../app/voice-config.mjs";

/** The person a rule names: "me" for the owner, or a member found by id or sign-in e-mail. null when nobody matches. */
export async function rulePerson(target, { find, stmt }) {
  if (target === "me") return { id: "me" };
  if (target.includes("@")) {
    const mail = target.toLowerCase();
    if (await stmt("SELECT 1 AS x FROM access WHERE slot='owner' AND lower(email)=?", mail).first()) return { id: "me" };
    const row = await stmt("SELECT id,data FROM records WHERE kind='member' AND lower(json_extract(data,'$.email'))=?", mail).first();
    return row ? { id: row.id, member: { ...JSON.parse(row.data), id: row.id, kind: "member" } } : null;
  }
  // Anything can have been typed here. What is not an id names nobody.
  const member = /^[\w-]{1,120}$/.test(target) ? await find(target) : null;
  return member?.kind === "member" ? { id: member.id, member } : null;
}
/** Checks rules when the owner saves them. A person given by e-mail is stored by id. `before` holds the rules saved so far. */
export async function checkRules(config, before, db) {
  const names = pipelineOf(config).names, out = [];
  for (const rule of config.automations) {
    const known = (before?.automations || []).some((r) => r.id === rule.id && r.enabled === rule.enabled && r.action === rule.action && r.actionTarget === rule.actionTarget);
    // A rule that lost its person or stage later must not stop the owner from saving other settings. It logs an error when it runs.
    if (!rule.enabled || !rule.actionTarget || known) { out.push(rule); continue; }
    if (rule.action === "set_stage") {
      if (!names.includes(rule.actionTarget)) return { problem: `Rule “${rule.name}”: there is no stage called “${rule.actionTarget}”. Use one of: ${names.join(", ")}.` };
      out.push(rule);
      continue;
    }
    const person = await rulePerson(rule.actionTarget, db);
    if (!person) return { problem: `Rule “${rule.name}”: nobody in the team matches “${rule.actionTarget}”. Use the sign-in e-mail of a team member.` };
    out.push({ ...rule, actionTarget: person.id });
  }
  return { automations: out };
}

/**
 * Evaluates and executes matching automation rules for a saved record.
 * Uses `automation_runs.dedupe_key` to prevent duplicate runs and automation loops.
 */
export async function runAutomations({
  trigger,
  record,
  previous,
  actorEmail,
  now,
  find,
  insert,
  update,
  stmt,
}) {
  if (!record || !trigger) return [];
  const cfgRow = await find(STUDIO_CONFIG_ID);
  const cfg = cfgRow?.kind === "studio_config" ? cfgRow.config : defaultStudioConfig();
  const rules = Array.isArray(cfg.automations) ? cfg.automations : [];
  const notifPrefs = cfg.notifications || {};
  const pipeline = pipelineOf(cfg);
  const executed = [];
  const createdRecords = [];

  // Built-in notification delivery for assignment and stage transitions
  if (trigger === "lead_created" && notifPrefs.leadAssigned && record.owner && record.owner !== "me") {
    const nRec = {
      id: "notif_" + crypto.randomUUID(),
      kind: "notification",
      recipient: record.owner,
      title: "New lead assigned",
      body: `${record.name} (${record.service}) was assigned to you.`,
      linkKind: "lead",
      linkId: record.id,
      read: false,
      created: now,
    };
    await insert(nRec).run();
    createdRecords.push({ ...nRec, rev: 1 });
  } else if (
    trigger === "stage_changed" &&
    notifPrefs.stageChanged &&
    record.owner &&
    record.owner !== "me" &&
    previous?.stage !== record.stage
  ) {
    const nRec = {
      id: "notif_" + crypto.randomUUID(),
      kind: "notification",
      recipient: record.owner,
      title: "Lead stage updated",
      body: `${record.name} moved from ${previous?.stage || "New"} to ${record.stage}.`,
      linkKind: "lead",
      linkId: record.id,
      read: false,
      created: now,
    };
    await insert(nRec).run();
    createdRecords.push({ ...nRec, rev: 1 });
  }

  for (const rule of rules) {
    if (!rule?.enabled || rule.trigger !== trigger) continue;
    if (rule.conditionStage && record.stage !== rule.conditionStage) continue;
    if (rule.conditionService && record.service !== rule.conditionService) continue;

    const rev = record.rev || 1;
    // Overdue is a one-time transition per task, even when another task edit later
    // increments its record revision. Other automations remain revision-scoped.
    const dedupeKey = `${rule.id}:${record.id}:${trigger}:${trigger === "task_overdue" ? "once" : rev}`;
    const runId = "run_" + crypto.randomUUID();
    let detail = "";
    let status = "ok";

    try {
      // Reserve dedupe key first to prevent concurrent or looping executions
      const res = await stmt(
        "INSERT OR IGNORE INTO automation_runs(id,rule_id,record_id,dedupe_key,status,detail,executed_at) VALUES(?,?,?,?,?,?,?)",
        runId,
        rule.id,
        record.id,
        dedupeKey,
        "running",
        "",
        now,
      ).run();
      if (!res?.meta?.changes) continue;

      let who = "";
      if (rule.actionTarget && rule.action !== "set_stage") {
        const person = await rulePerson(rule.actionTarget, { find, stmt });
        if (!person) throw Error(`Nobody in the team matches “${rule.actionTarget}”. Edit or remove this rule.`);
        // A rule aimed at one workspace's employee must not touch another workspace's records.
        if (person.member && workspaceOf(person.member) !== workspaceOf(record)) {
          await stmt("DELETE FROM automation_runs WHERE id=?", runId).run();
          continue;
        }
        who = person.id;
      }

      // "ai_call" only makes a follow-up marked for the AI. Consent, hours, limits and the owner's switches decide about the call.
      if (["create_task", "ai_call"].includes(rule.action) && (record.kind === "lead" || record.lead)) {
        const leadId = record.kind === "lead" ? record.id : record.lead;
        const ownerId = who || record.owner || "me";
        const due = now + Math.max(1, Number(rule.delayMinutes) || 60) * 60000;
        const tRec = {
          id: "task_" + crypto.randomUUID(),
          kind: "task",
          title: rule.actionText || `${rule.action === "ai_call" ? "AI call" : "Follow up"}: ${record.name || "Lead"}`,
          ...(rule.action === "ai_call" ? { aiCall: true } : {}),
          due,
          done: false,
          lead: leadId,
          owner: ownerId,
          created: now,
          updated: now,
          ...(record.workspace ? { workspace: record.workspace } : {}),
        };
        await insert(tRec).run();
        createdRecords.push({ ...tRec, rev: 1 });
        detail = `Created task for ${ownerId}`;
      } else if (rule.action === "assign_owner" && record.kind === "lead" && who) {
        if (record.owner !== who) {
          await update({ ...record, owner: who, updated: now }).run();
          detail = `Assigned owner to ${who}`;
        } else {
          detail = "Owner already matched";
        }
      } else if (rule.action === "set_stage" && record.kind === "lead" && rule.actionTarget) {
        if (!pipeline.names.includes(rule.actionTarget)) throw Error(`There is no stage called “${rule.actionTarget}”. Edit or remove this rule.`);
        if (record.stage !== rule.actionTarget) {
          await update({
            ...record,
            stage: rule.actionTarget,
            wonAt: pipeline.isWon(rule.actionTarget) ? record.wonAt || now : null,
            stageHistory: [...(record.stageHistory || []).slice(-49), { from: record.stage, to: rule.actionTarget, at: now, by: "automation", byName: "Rule: " + rule.name }],
            updated: now,
          }).run();
          detail = `Updated stage to ${rule.actionTarget}`;
        } else {
          detail = "Stage already matched";
        }
      } else if (rule.action === "send_notification") {
        const recipient = who || record.owner || "me";
        await insert({
          id: "notif_" + crypto.randomUUID(),
          kind: "notification",
          recipient,
          title: rule.name || "Automation alert",
          body: rule.actionText || `Rule triggered for ${record.name || record.id} by ${actorEmail}.`,
          linkKind: record.kind,
          linkId: record.id,
          read: false,
          created: now,
        }).run();
        detail = `Notified ${recipient}`;
      }

      await stmt(
        "UPDATE automation_runs SET status=?, detail=? WHERE id=?",
        status,
        detail,
        runId,
      ).run();
      executed.push({ id: runId, ruleId: rule.id, status, detail });
    } catch (err) {
      status = "error";
      detail = String(err?.message || "Automation error").slice(0, 200);
      await stmt(
        "UPDATE automation_runs SET status=?, detail=? WHERE id=?",
        status,
        detail,
        runId,
      ).run();
      executed.push({ id: runId, ruleId: rule.id, status, detail });
    }
  }

  return { executed, createdRecords };
}
