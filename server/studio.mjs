import { check, Problem } from "./meta.mjs";
import {
  template,
  validEntry,
  businessProfile,
  businessId,
} from "../app/workflows.mjs";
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
  find,
  insert,
  update,
  audit,
  now,
}) {
  const r = x.data;
  check(
    r && ["blueprint", "workflow", "workitem", "profile"].includes(r.kind),
    "Choose a workflow or record.",
  );
  const design = r.kind !== "workitem";
  check(!design || owner, "Only the owner can edit workflow designs.");
  check(
    (r.kind === "profile") === (r.id === businessId),
    "Invalid workspace profile.",
  );
  const old = await find(r.id);
  check(
    old ? old.kind === r.kind && r.rev === old.rev : !r.rev,
    "Record changed. Refresh before editing again.",
  );
  let row = {
    id: r.id,
    kind: r.kind,
    created: old?.created || now,
    updated: now,
  };
  if (old) row.rev = old.rev;
  if (r.kind === "profile") {
    row.config = valid(businessProfile, r.config);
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
    if (data.lead)
      check(
        (await find(data.lead))?.kind === "lead",
        "Choose an existing contact.",
      );
    if (data.owner !== "me")
      check(
        (await find(data.owner))?.kind === "member",
        "Choose a team member.",
      );
    row = { ...row, board: b.id, ...data };
  }
  const result = await db.batch([
    old ? update(row) : insert(row),
    audit((old ? "Edited " : "Created ") + row.kind),
  ]);
  check(result[0].meta.changes, "Record changed. Reload before retrying.");
  return { saved: [{ ...row, rev: (old?.rev || 0) + 1 }] };
}
