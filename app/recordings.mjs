// Recordings of calls made with an employee's own phone: the words both the server and the web app use.

/** Where a recording comes from. Only what works today is `ready`; the others state what is missing. */
export const RECORDING_SOURCES = {
  native_dialer: { label: "Phone dialer recording", ready: true },
  manual: { label: "Attached by hand", ready: true },
  voip: { label: "In-app internet call", ready: false, needs: "The app has no internet calling yet." },
  provider: { label: "Telephone provider recording", ready: false, needs: "Needs an approved telephone provider that carries the employee's calls." },
};
/** States only the phone can know. The server believes them until it holds the recording itself. */
export const PHONE_STATES = ["unavailable", "awaiting_authorization", "awaiting_import", "pending_confirmation", "pending_upload"];
export const RECORDING_STATES = {
  unavailable: "Recording unavailable",
  awaiting_authorization: "Awaiting authorization",
  awaiting_import: "Awaiting import",
  pending_confirmation: "Pending confirmation",
  pending_upload: "Pending upload",
  uploaded: "Uploaded",
  transcription_pending: "Transcription pending",
  transcribed: "Transcript ready",
  analysed: "Analysis completed",
  failed: "Failed",
};
export const SESSION_STATES = ["dialling", "ended", "not_placed"];
export const DISCLOSURE = "This call is being recorded so that we can serve you better. Is that all right?";

/** What a business allows. Recording itself always needs the customer's agreement; that cannot be switched off. */
export function normalizeRecording(raw, retentionDays = 365) {
  const r = raw && typeof raw === "object" ? raw : {};
  return {
    enabled: r.enabled !== false,
    nativeImport: r.nativeImport !== false,
    manual: r.manual !== false,
    analysis: ["off", "manual", "auto"].includes(r.analysis) ? r.analysis : "manual",
    language: ["auto", "kn", "en"].includes(r.language) ? r.language : "auto",
    // Sound may be deleted earlier than the written record, never later.
    audioDays: Math.max(1, Math.min(retentionDays, Math.round(Number(r.audioDays)) || retentionDays)),
    disclosure: (typeof r.disclosure === "string" ? r.disclosure.trim().slice(0, 300) : "") || DISCLOSURE,
  };
}
export const ITEM_TYPES = { requirement: "Customer need", objection: "Concern", followup: "Next step", quality: "Call quality" };
