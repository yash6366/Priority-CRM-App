# Architecture

```mermaid
flowchart TB
  subgraph Clients
    W[Web app - AI Voice section]
    A[Android app]
  end
  subgraph CRM[Priority CRM server]
    H[HTTP, sessions, origin check] --> G[Access layer: role, scope, workspace]
    G --> V[AI Voice actions]
    G --> R[Leads, tasks, pipeline, notifications]
    V --> Q[Durable call queue]
    Q --> E[Dialogue engine]
    Q --> T[Telephony gateway]
    M[Audio bridge] --> E
    L[Playground sessions] --> E
    E --> K[Knowledge search]
    E --> P[STT, LLM, TTS adapters]
    V --> R
  end
  W --> H
  A --> H
  T --> X[Exotel, Twilio, Plivo, Asterisk, FreeSWITCH, SIP]
  X -->|status webhooks| HK[Webhook checks] --> Q
  X <-->|live audio| M
  W <-->|microphone| L
  L <-->|private connection| VE[Voice engine worker: Pipecat]
  M <--> VE
  VE <-->|speech and language| SV[Local models or approved services]
  S[Website, ads connector] -->|signed lead| HK
  CRM --> D[(PostgreSQL)]
  CRM --> B[(Private file storage)]
```

## Parts

| Part | File |
|---|---|
| Permissions, languages, dialogue lines, defaults | `app/voice-config.mjs` |
| Web screens | `app/components/ai-voice.jsx`, `app/components/aivoice/` |
| Actions and permission map | `server/aivoice/index.mjs` |
| Queue, limits, completion, reconciliation, retention | `server/aivoice/calls.mjs` |
| Dialogue rules, source checks | `server/aivoice/engine.mjs` |
| Documents and search | `server/aivoice/knowledge.mjs` |
| Calling providers | `server/aivoice/telephony.mjs` |
| Speech and language services | `server/aivoice/ai.mjs` |
| Webhooks and lead sources | `server/aivoice/hooks.mjs` |
| Phone audio | `server/aivoice/media.mjs`, `websocket.mjs` |
| Playground conversations | `server/aivoice/sessions.mjs`, `app/microphone.mjs`, `public/microphone.js` |
| Conversation with the voice engine | `server/aivoice/live.mjs` |
| Actions an agent may take | `server/aivoice/tools.mjs` |
| Usage and cost | `server/aivoice/usage.mjs` |
| Search by meaning | `server/aivoice/vectors.mjs` |
| Voice engine | `voice-engine/` (Python, separate process) |
| Encrypted credentials | `server/vault.mjs` |

## Path of a spoken sentence

1. The microphone or phone sends 16-bit audio to the CRM, which passes it to the voice engine.
2. The engine recognises speech and decides that the caller has finished.
3. It asks the CRM what to do (`turn`). Opt-outs, requests for a person, callbacks and appointments are decided there, by fixed rules. Otherwise the CRM returns matching knowledge passages.
4. The language model writes a reply. Any action it wants goes to the CRM (`tool`).
5. Each sentence goes to the CRM (`check`) before it is spoken. Unknown amounts and promises that nothing was recorded for are replaced.
6. Speech is sent back. If the caller speaks, playback stops and the unspoken rest is dropped from the record.

If the engine cannot be reached, a phone call falls back to the simpler built-in dialogue when batch speech services are configured; the Playground says it is not set up.

## Path of a call

1. A call is queued by a person, a campaign or an [event](VOICE-AUTOMATIC-CALLING.md) (`auto.mjs`). Each event has a key, so it counts once. The database allows only one waiting or active queue item per phone number in a workspace.
2. The worker leases the item and rechecks everything at that moment: switches and rules of automatic calling, consent, do-not-call list, hours, daily and concurrent limits, spending, provider approval.
3. The call and its possible cost are reserved in one transaction before the provider is contacted.
4. A definite refusal may move on to a fallback that the owner approved. An unclear answer stops for a person to check. It is never redialled automatically.
5. The conversation is saved after every turn.
6. Completion, usage, lead changes, tasks and appointments are written in one transaction.

Simulations use the same queue and dialogue, but can only use the `simulation` provider. The database enforces that. For real leads a simulation stores suggested changes and applies none.

## Database

Migrations `0008_ai_voice.sql`, `0009_voice_engine.sql` and `0010_automatic_calling.sql` only add tables, columns, functions and triggers. They change no existing record. `0009` adds `voice_sessions` (Playground), `voice_tool_calls` (every action asked for, allowed or not), `voice_ai_usage`, `voice_knowledge_versions`, and columns for prices, vectors and translations. `0010` adds what started a queued call, its own retry gap and expiry, and the type of a lead source.

```mermaid
erDiagram
  voice_workspaces ||--o{ voice_agents : has
  voice_workspaces ||--o{ voice_providers : has
  voice_workspaces ||--o{ voice_campaigns : has
  voice_workspaces ||--o{ voice_knowledge_documents : has
  voice_workspaces ||--o{ voice_suppression_list : has
  voice_workspaces ||--o{ voice_billing : has
  voice_workspaces ||--o{ voice_lead_sources : has
  voice_workspaces ||--o{ voice_audit_logs : has
  voice_agents ||--o{ voice_agent_versions : keeps
  voice_agents ||--o| voice_agent_settings : routes
  voice_agents }o--o{ voice_knowledge_documents : "voice_agent_knowledge"
  voice_knowledge_documents ||--o{ voice_knowledge_chunks : "split into"
  voice_providers ||--o{ voice_phone_numbers : owns
  voice_campaigns ||--o{ voice_campaign_leads : contains
  voice_campaigns ||--o{ voice_call_queue : schedules
  records ||--o{ voice_consents : "lead gives"
  records ||--o{ voice_calls : "lead receives"
  voice_call_queue ||--o{ voice_calls : places
  voice_consents ||--o{ voice_calls : permits
  voice_calls ||--o{ voice_call_events : logs
  voice_calls ||--o| voice_transcripts : has
  voice_calls ||--o| voice_summaries : has
  voice_calls ||--o{ voice_recordings : has
  voice_calls ||--o{ voice_appointments : requests
  voice_calls ||--o| voice_usage : bills
```

- `records` is the existing CRM table for leads, tasks, members and notifications.
- Most links between voice tables use `(id, workspace_id)` together, so a row cannot point into another workspace.
- A trigger refuses a consent, queue item or call whose lead belongs to another workspace.
- Another trigger cancels waiting calls when a lead opts out, whichever screen or import made the change.
- Deleting a lead removes its queue items and consents. Finished calls stay for billing, without the link.
- `voice_provider_policies` holds the Super Admin's global block list.
