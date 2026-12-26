// AI Voice data for the owner's backup. Credentials, private address hashes and one-time tokens stay behind,
// and audio stays in private storage. Knowledge search entries are rebuilt from the documents.
import { check } from "../meta.mjs";

const TABLES = [
  "voice_workspaces", "voice_provider_policies", "voice_providers", "voice_agents", "voice_agent_versions", "voice_agent_settings",
  "voice_knowledge_documents", "voice_agent_knowledge", "voice_phone_numbers", "voice_campaigns", "voice_campaign_leads", "voice_call_queue",
  "voice_consents", "voice_suppression_list", "voice_calls", "voice_transcripts", "voice_summaries", "voice_recordings", "voice_appointments",
  "voice_usage", "voice_billing", "voice_lead_sources", "voice_audit_logs", "voice_sessions", "voice_tool_calls", "voice_ai_usage", "voice_knowledge_versions", "voice_facts", "voice_tests",
  "voice_call_events", "lead_enquiries", "lead_lifecycle", "lead_state_history", "handovers",
];
const PRIVATE = /secret|hash|token/;
export async function exportVoice(all, most = 20000) {
  const out = {};
  for (const table of TABLES) {
    const rows = await all(`SELECT * FROM ${table} LIMIT ${Number(most) + 1}`);
    check(rows.length <= most, "This CRM is too large for one download. Use the complete backup on the server: npm run backup.");
    out[table] = rows.map((row) => Object.fromEntries(Object.entries(row).filter(([key]) => !PRIVATE.test(key))));
  }
  return out;
}
