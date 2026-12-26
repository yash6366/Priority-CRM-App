# API

## Actions

All screens use one endpoint with the normal CRM session.

```
POST /api/crm
Content-Type: application/json
X-Priority: 1
Origin: <the CRM address>

{ "op": "aivoice", "action": "calls", "filter": { "mode": "simulation" } }
```

- Errors return status 400 to 403 with `{ "error": "..." }`.
- `workspace` is read only when the sender is the Super Admin.
- Edits carry the `rev` last read. An older `rev` is refused, so two people cannot overwrite each other.
- Money is in paise (`...Minor`). Times are milliseconds since 1970.

| Area | Actions | Permission |
|---|---|---|
| Overview | `options`, `overview`, `mobile`, `live`, `calls`, `call_get`, `agents`, `agent_get`, `campaigns`, `campaign_get`, `appointments`, `appointment_decide`, `handoff` | `view` |
| Playground | `playground`, `session_start`, `session_get`, `session_save`, `session_delete` | `agentsTest` |
| Agents | `agent_versions` | `view` |
| | `agent_save`, `agent_duplicate`, `agent_routing` | `agentsEdit` |
| | `agent_test`, `agent_simulate` | `agentsTest` |
| | `agent_publish`, `agent_restore`, `agent_archive` | `agentsPublish` |
| Knowledge | `knowledge`, `knowledge_get`, `knowledge_save`, `knowledge_website`, `knowledge_file`, `knowledge_delete`, `knowledge_search` | `knowledge` |
| Calls | `call_place`, `queue_cancel`, `call_hangup` | `callsPlace` |
| Campaigns | `campaign_save`, `campaign_leads`, `campaign_add`, `campaign_demo`, `campaign_check`, `campaign_action`, `campaign_run`, `campaigns_stop`, `queue_resume`, `queue_resolve` | `campaigns` |
| Consent | `consents`, `consent_grant`, `consent_withdraw`, `suppression`, `suppression_add`, `suppression_remove` | `consent` |
| Recordings | `recordings`, `recording_audio` | `recordings` |
| | `recording_upload`, `recording_download`, `recording_delete`, `recording_transcribe` | `recordingsManage` |
| Text | `summary_review`, `transcripts`, `transcript_translate`, `intelligence` | `transcripts` |
| Reports | `analytics` | `reports` |
| Billing | `ai_usage`, `billing` / `invoice_save`, `payment_add` | `billing` / `billingManage` |
| Settings | `numbers`, `number_*`, `inbound_test`, `integrations`, `provider_*`, `source_save`, `workspace_get`, `workspace_settings`, `language_check`, `live_approve`, `live_stop`, `auto_get`, `auto_save`, `auto_cancel`, `audit`, `import_priority_voice` | `settings` |
| Super Admin | `workspaces`, `workspace_create`, `workspace_limits`, `workspace_status`, `provider_policy` | owner |

The exact map is `actions` at the top of `server/aivoice/index.mjs`. Input checks sit next to each handler.

Actions that can place real calls also need typed words: `call_place` → `PLACE REAL CALL`, `campaign_action` → `START REAL CALLS`, `live_approve` → `APPROVE REAL CALLS`, `auto_save` that adds real automatic calls → `CALL AUTOMATICALLY`.

Files go to `POST /api/aivoice?action=knowledge_file&name=prices.pdf` as `application/octet-stream`, up to 4 MB. Recordings use the same path with `action=recording_upload&id=<call>`.

## Sending leads in

Create a source under **AI Voice → Provider Management → Lead sources**. You get an address and a signing key once. Keep the key on your server, never in a web page.

```js
import { createHmac } from "node:crypto";
const body = JSON.stringify({
  id: "enquiry-1042",                 // your reference; a repeat is ignored
  name: "Fictional Person",
  phone: "+919800000001",
  service: "Modular kitchen",         // optional, like email, city, company, language
  callConsent: { text: "I agree to an automated AI call about my enquiry", at: Date.now() }, // only if they agreed
});
const at = String(Date.now());
await fetch(ADDRESS, {
  method: "POST",
  headers: {
    "content-type": "application/json",
    "x-priority-timestamp": at,
    "x-priority-signature": createHmac("sha256", KEY).update(at + "." + body).digest("hex"),
  },
  body,
});
```

Requests older than five minutes are refused. Without `callConsent` the lead is created but cannot be called by an agent. Consent counts from the time you send, so an old form cannot undo a later withdrawal.

Meta lead forms use their own source type ([how](../VOICE-AUTOMATIC-CALLING.md#meta-lead-forms)). Google lead forms cannot sign like this, so they need a small connector of yours in between.

## Provider webhooks

| Address | Used for |
|---|---|
| `/api/hooks/voice/<provider>/<key>` | Call status |
| `/api/hooks/voice/<provider>/<key>/answer` | Incoming calls, and Plivo's answer step |
| `/api/hooks/voice/<provider>/<key>/transfer` | Plivo transfer step |
| `/api/media/voice/<call>/<token>` or `?call=&token=` | Live audio, one use |
| `/api/media/session` | Playground audio. Needs the session cookie, the CRM origin and a one-use token |
| `/api/media/hook/<provider>/<key>` | Exotel Voicebot applet |

## Scheduler

The dedicated server runs its own timer. On serverless hosting call this every minute:

```
POST /api/hooks/run
Authorization: Bearer <CRM_JOB_SECRET>
```

It runs simulations and retention there. Real calls are left for a dedicated server.
