import { check, Problem } from "./meta.mjs";
import {
  template,
  validEntry,
  businessProfile,
} from "../app/workflows.mjs";
import { normalizeStudioConfig } from "../app/config-studio.mjs";
import { checkRules } from "./automations.mjs";
import { configId, profileId } from "./businesses.mjs";
import { MAIN_WORKSPACE, workspaceOf } from "../app/voice-config.mjs";
const valid = (fn, ...args) => {
  try {
    return fn(...args);
  } catch (e) {
    throw new Problem(e.message);
  }
};
export async function studio({
  x,
  db,
  owner,
  admin,
  home,
  find,
  insert,
  update,
  audit,
  now,
  gate,
  stmt,
}) {
  const r = x.data;
  check(
    r && ["blueprint", "workflow", "workitem", "profile", "studio_config"].includes(r.kind),
    "Choose a workflow or record.",
  );
  const design = r.kind !== "workitem";
  check(!design || (r.kind === "blueprint" ? owner : admin), "Only the owner can edit workflow designs.");
  check(
    (r.kind === "profile") === (r.id === profileId(home)),
    "Invalid workspace profile.",
  );
  check(
    (r.kind === "studio_config") === (r.id === configId(home)),
    "Invalid configuration studio record.",
  );
  const old = await find(r.id);
  check(
    old ? old.kind === r.kind && r.rev === old.rev : !r.rev,
    "Record changed. Refresh before editing again.",
  );
  if (!design && gate) {
    check(gate.can("workflows", old ? "edit" : "create"), "Your access does not allow this. Ask the owner to update your permissions.");
    if (old) check(gate.inScope(old), "This record is outside your access.");
    if (old && !!old.archived !== (r.archived === true))
      check(gate.can("workflows", "delete"), "Your access does not allow archiving workflow records.");
  }
  let row = {
    id: r.id,
    kind: r.kind,
    created: old?.created || now,
    updated: now,
  };
  if (old) row.rev = old.rev;
  if (design && r.kind !== "blueprint" && home !== MAIN_WORKSPACE) row.workspace = home;
  if (r.kind === "profile") {
    row.config = valid(businessProfile, r.config);
  } else if (r.kind === "studio_config") {
    row.config = normalizeStudioConfig(r.config);
    const { problem, automations } = await checkRules(row.config, old?.config, { find, stmt }, home);
    check(!problem, problem);
    row.config.automations = automations;
  } else if (design) {
    check(
      !old || r.kind === "blueprint",
      "Installed workflows are snapshots. Create a revised copy instead.",
    );
    row.config = valid(template, r.config);
  } else {
    const b = await find(r.board);
    check(
      b?.kind === "workflow" && (!old || old.board === r.board),
      "Choose the original workflow.",
    );
    const data = valid(validEntry, r, b.config);
    const linked = data.lead ? await find(data.lead) : null;
    const workspace = old ? workspaceOf(old) : gate?.access.workspace || workspaceOf(linked);
    if (data.lead)
      check(
        linked?.kind === "lead" && workspaceOf(linked) === workspace,
        "Choose an existing contact.",
      );
    if (data.owner !== "me") {
      const person = await find(data.owner);
      check(
        person?.kind === "member" && workspaceOf(person) === workspace,
        "Choose a team member.",
      );
    }
    row = { ...row, board: b.id, ...data };
    if (workspace !== MAIN_WORKSPACE) row.workspace = workspace;
    if (!old && gate)
      check(gate.inScope(row), "Assign new records to yourself or your team.");
  }
  const result = await db.batch([
    old ? update(row) : insert(row),
    audit((old ? "Edited " : "Created ") + row.kind),
  ]);
  check(result[0].meta.changes, "Record changed. Reload before retrying.");
  return { saved: [{ ...row, rev: (old?.rev || 0) + 1 }] };
}
