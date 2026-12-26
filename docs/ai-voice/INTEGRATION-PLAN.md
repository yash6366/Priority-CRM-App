# AI Voice integration plan and compatibility matrix

Checkpoint before this work: commit `a6c28c3` (tag `ai-voice-checkpoint`) on branch `feature/ai-voice-integration`.
Baseline at the checkpoint: 42/42 Node tests, web build successful.

## What the two codebases are

| | Priority CRM | Priority Voice |
|---|---|---|
| Runtime | Node 24, custom HTTP server; dedicated host or Vercel function | Cloudflare Worker behind ChatGPT Sites |
| Sign-in | Own accounts (scrypt, HttpOnly cookie sessions, temporary passwords) | ChatGPT identity header |
| Data | PostgreSQL: generic `records` JSON table plus a few relational tables | D1: one JSON document per workspace, max 900 KB |
| Files | Private S3-compatible bucket (or `media` table) | R2 |
| Tenancy | One business per installation | Workspaces owned by one ChatGPT user; no team access |
| Calls | Manual logs, consented uploads, review, SIM call log import | Scripted simulation; one Twilio connectivity test |
| Clients | React web, Kotlin/Compose Android | Single vanilla JS page |

## Decisions

1. **Port, do not embed.** Priority Voice behaviour is re-implemented inside the CRM backend and React app. The Worker, D1, R2 and ChatGPT sign-in are not used. `Priority-Voice/` stays only as the reference source.
2. **Tenant = workspace, enforced everywhere.** `voice_workspaces` holds the agency's own workspace (`main`) and any client workspaces. Members belong to exactly one workspace. The existing CRM access layer (`server/access.mjs`) enforces it for leads, tasks, calls, messages and members too, because AI Voice reuses those records. Installations with only `main` behave exactly as before.
3. **Database-level tenant enforcement.** Voice tables use composite foreign keys `(id, workspace_id)`, so a row cannot reference another workspace's agent, campaign or call even if application code is wrong.
4. **Reuse CRM records** for leads, tasks (follow-ups, callbacks, handoffs, appointments) and notifications. They reach the Android app through the existing sync.
5. **Simulation by default.** Mode is stored on every campaign, queue item, call and usage row. Simulated calls use only the `simulation` provider (database constraint). Simulated outcomes change CRM records only for leads marked as demo leads; for real leads they are shown as proposals.
6. **Live calls need every gate open:** installation switch `CRM_EXTERNAL`, workspace switch, owner approval, provider type allowed by the Super Admin, provider enabled and approved with a spending limit, authorised number, published agent, verified language, recorded call consent, no suppression, permitted hours, and free capacity.
7. **Providers are data, not code paths.** Exotel, Twilio, Plivo, Asterisk, FreeSWITCH, SIP trunk, Android SIM and Simulation implement one adapter interface with declared capabilities. Removing or disabling any one leaves the rest working.
8. **Never redial on doubt.** If a provider's answer is unknown (timeout), the call is parked for a person to check. Fallback only happens after a definite rejection, and only to providers the owner listed and approved.
9. **Durable queue in PostgreSQL** with leases and idempotency keys, run by a timer on a dedicated host or a scheduled authenticated request on serverless. Live audio streaming needs a dedicated host.

## Compatibility matrix

| Priority Voice feature | Existing CRM equivalent | Integration |
|---|---|---|
| ChatGPT sign-in | CRM accounts | Replaced |
| Workspaces | none | New `voice_workspaces` + member binding |
| Contacts, stages, bulk import | Leads, pipeline, CSV import | Reuse CRM leads |
| Consent and recording consent fields | Lead `permission` (messaging) | New `voice_consents` with evidence; never inferred from messaging permission |
| Do-not-call by name | none | `voice_suppression_list` by phone number |
| Agents (greeting, FAQ, question, transfer) | none | `voice_agents` + versions, extended |
| Campaign simulation, retries, windows | none | Durable queue, simulated clock retained |
| Outcomes and transcripts | Call reviews (human calls) | `voice_calls`, `voice_transcripts`, `voice_summaries` |
| Booking confirm/decline with slot conflicts | Tasks | `voice_appointments` + CRM task |
| Inbound routing test | none | Routing by number, last campaign, default agent |
| Recording upload/download/delete | Private bucket, 4 MB limit | Same bucket; 4 MB limit applies (was 20 MB) |
| Usage and price estimate | none | `voice_usage`, billing plan |
| Invoice ledger | none | `voice_billing` + payments (manual) |
| Audit | `actions` | `voice_audit_logs` |
| Twilio single test call | none | Twilio adapter with owner approval |
| Workspace backup | Owner backup | Importer accepts the Priority Voice backup file |
| Offline device speech preview | none | Not carried over. The test conversation is text only |
| — | `server/telephony.mjs` (Exotel, unwired, always records) | Reused as the Exotel adapter; recording becomes consent-based |
