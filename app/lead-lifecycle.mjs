// How far the AI is with a lead. Shared by the web app and the server; Android has the same list in LeadStates.kt.
// These states are worked out from what really happened (waiting calls, calls, consents, handovers). Nobody sets them by hand.
export const AI_STATES = {
  new: { label: "New lead", group: "waiting" },
  eligibility: { label: "Eligibility check", group: "waiting" },
  pending: { label: "Pending AI assignment", group: "waiting" },
  assigned: { label: "AI assigned", group: "ai" },
  scheduled: { label: "Scheduled", group: "ai" },
  calling: { label: "Calling", group: "ai" },
  completed: { label: "Call completed", group: "done" },
  qualified: { label: "Qualified", group: "people" },
  callback: { label: "Callback requested", group: "people" },
  no_answer: { label: "No answer", group: "done" },
  not_interested: { label: "Not interested", group: "closed" },
  invalid_number: { label: "Invalid number", group: "closed" },
  opted_out: { label: "Opted out", group: "closed" },
  human_review: { label: "Human review", group: "people" },
  handed_over: { label: "Handed over to sales", group: "people" },
};
/** The views of the lead queue. Every state is in exactly one, so no lead can be missing from all of them. */
export const AI_GROUPS = [
  ["waiting", "Not called yet"],
  ["ai", "With the AI"],
  ["people", "Needs a person"],
  ["done", "Called"],
  ["closed", "Do not call"],
];
export const HANDOVER_STATUS = { unassigned: "Waiting for a person", assigned: "Assigned", accepted: "Accepted", contacted: "Contacted", closed: "Closed" };
export const HANDOVER_REASONS = { qualified: "Qualified", appointment: "Wants an appointment", handoff: "Asked for a person" };
export const ENQUIRY_SOURCES = { manual: "Added by hand", import: "Imported list", meta: "Meta lead form", whatsapp: "WhatsApp", instagram: "Instagram", facebook: "Facebook", website: "Website", call: "Phone call", other: "Other source" };

/** How qualified customers find their person. */
export const ASSIGN_MODES = {
  auto: "The customer’s own salesperson, otherwise the person named below",
  round_robin: "Take turns",
  least_busy: "Whoever has the fewest open customers",
  manual: "I assign everybody myself",
};

const RESULT = { qualified: "qualified", appointment: "qualified", handoff: "qualified", callback: "callback", no_answer: "no_answer", not_interested: "not_interested", opted_out: "opted_out" };
/**
 * The state that follows from the facts. `open` is the waiting call, `last` the newest finished call that counts for
 * this lead, `refused` the newest call that was not allowed, `auto` whether a rule would call new leads here.
 */
export function deriveState({ lead, suppressed, handover, active, open, last, refused, consent, auto, now }) {
  const at = (state, reason = "", next = null) => ({ state, reason: String(reason || "").slice(0, 300), next });
  if (lead.permission === "Opted out") return at("opted_out", "Customer opted out.");
  if (suppressed) return at("opted_out", "Number is on the do-not-call list.");
  if (active) return at("calling", active.status === "unknown" ? "The provider has not confirmed this call." : "");
  if (open?.state === "check") return at("human_review", open.reason);
  // A newer qualification that still waits for a person comes before an older one that is finished.
  if (handover && handover.status !== "closed") return handover.status === "unassigned" ? at("qualified", "Waiting for a person.") : at("handed_over");
  if (open?.state === "suspended") return at("human_review", open.reason);
  if (open) return open.run_at > now ? at("scheduled", open.reason, open.run_at) : at("assigned", open.reason, open.run_at);
  if (handover && (!last || last.at <= handover.created_at)) return at("handed_over");
  // Until the number is corrected.
  if (last?.outcome === "invalid_number" && last.phone === lead.normalized) return at("invalid_number", last.error);
  if (last && !(refused && refused.at > last.at)) return last.status === "failed" ? at("human_review", last.error || "The call failed.") : at(RESULT[last.outcome] || "completed");
  if (!lead.demo && !/^\d{8,15}$/.test(lead.normalized || "")) return at("invalid_number", "No valid phone number.");
  if (refused) return /consent/i.test(refused.reason) ? at("eligibility", refused.reason) : at("human_review", refused.reason);
  if (auto) return consent ? at("pending", "A rule may call this lead.") : at("eligibility", "No recorded consent to call.");
  return at("new");
}
