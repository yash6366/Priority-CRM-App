// Server-side workflow automation engine with idempotency, loop prevention, and execution history.
import { STUDIO_CONFIG_ID, defaultStudioConfig } from "../app/config-studio.mjs";
import { workspaceOf } from "../app/voice-config.mjs";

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
  const executed = [];
  const queries = [];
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
    queries.push(insert(nRec));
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
    queries.push(insert(nRec));
    createdRecords.push({ ...nRec, rev: 1 });
  }

  for (const rule of rules) {
    if (!rule?.enabled || rule.trigger !== trigger) continue;
    if (rule.conditionStage && record.stage !== rule.conditionStage) continue;
    if (rule.conditionService && record.service !== rule.conditionService) continue;

    // A rule aimed at one workspace's employee must not touch another workspace's records.
    if (rule.actionTarget && rule.actionTarget !== "me" && rule.action !== "set_stage") {
      const target = await find(rule.actionTarget);
      if (target?.kind === "member" && workspaceOf(target) !== workspaceOf(record)) continue;
    }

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

      // "ai_call" only makes a follow-up marked for the AI. Consent, hours, limits and the owner's switches decide about the call.
      if (["create_task", "ai_call"].includes(rule.action) && (record.kind === "lead" || record.lead)) {
        const leadId = record.kind === "lead" ? record.id : record.lead;
        const ownerId = rule.actionTarget || record.owner || "me";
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
        queries.push(insert(tRec));
        createdRecords.push({ ...tRec, rev: 1 });
        detail = `Created task for ${ownerId}`;
      } else if (rule.action === "assign_owner" && record.kind === "lead" && rule.actionTarget) {
        if (record.owner !== rule.actionTarget) {
          queries.push(
            update({
              ...record,
              owner: rule.actionTarget,
              updated: now,
            }),
          );
          detail = `Assigned owner to ${rule.actionTarget}`;
        } else {
          detail = "Owner already matched";
        }
      } else if (rule.action === "set_stage" && record.kind === "lead" && rule.actionTarget) {
        if (record.stage !== rule.actionTarget) {
          queries.push(
            update({
              ...record,
              stage: rule.actionTarget,
              updated: now,
            }),
          );
          detail = `Updated stage to ${rule.actionTarget}`;
        } else {
          detail = "Stage already matched";
        }
      } else if (rule.action === "send_notification") {
        const recipient = rule.actionTarget || record.owner || "me";
        queries.push(
          insert({
            id: "notif_" + crypto.randomUUID(),
            kind: "notification",
            recipient,
            title: rule.name || "Automation alert",
            body: rule.actionText || `Rule triggered for ${record.name || record.id} by ${actorEmail}.`,
            linkKind: record.kind,
            linkId: record.id,
            read: false,
            created: now,
          }),
        );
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

  for (const q of queries) {
    await q.run();
  }
  return { executed, createdRecords };
}
