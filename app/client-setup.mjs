import { template } from "./workflows.mjs";
export function starterSettings(raw) {
  if (
    !raw ||
    typeof raw.business !== "string" ||
    raw.business.length > 72 ||
    !Array.isArray(raw.workflows) ||
    raw.workflows.length > 40
  )
    throw Error(
      "Check client.json. Use a business name up to 72 characters and up to 40 workflows.",
    );
  const workflows = raw.workflows.map((x) => ({
    ...template(x),
    business: "",
  }));
  if (
    new Set(workflows.map((x) => x.name.toLowerCase())).size !==
    workflows.length
  )
    throw Error("Use unique workflow names.");
  return { business: raw.business.trim(), workflows };
}
