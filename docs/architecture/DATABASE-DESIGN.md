# Database design

PostgreSQL. 16 numbered steps in `drizzle/`, applied once each and never edited afterwards. Steps 14 and 15 are this restructuring.

## Core

```mermaid
erDiagram
  businesses ||--o{ records : owns
  businesses ||--o{ channels : links
  businesses ||--o{ lead_enquiries : receives
  businesses ||--o{ handovers : has
  businesses ||--o{ jobs : has
  businesses ||--o{ voice_agents : has
  records ||--o| lead_lifecycle : "lead has one"
  records ||--o{ lead_enquiries : "lead has"
  records ||--o{ lead_state_history : "lead has"
  records ||--o{ handovers : "lead has"
  voice_calls ||--o| handovers : causes
  accounts ||--o{ sessions : "signs in"
  accounts }o--o{ records : "e-mail = member record"
  records {
    text id PK
    text kind "lead, task, note, call, msg, member, …"
    text data "JSON"
    int rev
    text business_id FK "computed by the database"
  }
  lead_enquiries {
    text source
    text source_id
    text external_id
    text status "pending, created, repeat, failed"
    jsonb attribution "campaign, ad, form"
  }
  lead_lifecycle {
    text lead_id PK
    text ai_state "15 states"
    text call_state
    text assignment
    boolean dirty "work out again"
  }
  handovers {
    text event_key "unique per business"
    text reason
    text status
    text assigned_to
    text assigned_why
    boolean simulation
  }
  jobs {
    text kind
    text dedupe_key "unique"
    text state
    int attempts
    bigint lease_until_at
  }
```

`businesses` is a view on `voice_workspaces`.

## AI Voice

```mermaid
erDiagram
  voice_workspaces ||--o{ voice_agents : has
  voice_workspaces ||--o{ voice_providers : has
  voice_workspaces ||--o{ voice_phone_numbers : has
  voice_workspaces ||--o{ voice_consents : records
  voice_workspaces ||--o{ voice_suppression_list : "do not call"
  voice_agents ||--o{ voice_agent_versions : "never changed"
  voice_agents ||--o{ voice_agent_knowledge : uses
  voice_knowledge_documents ||--o{ voice_agent_knowledge : ""
  voice_knowledge_documents ||--o{ voice_knowledge_chunks : "split into"
  voice_campaigns ||--o{ voice_campaign_leads : includes
  voice_campaigns ||--o{ voice_call_queue : fills
  voice_call_queue ||--o| voice_calls : becomes
  voice_calls ||--o{ voice_call_events : ""
  voice_calls ||--o| voice_transcripts : ""
  voice_calls ||--o| voice_summaries : ""
  voice_calls ||--o{ voice_recordings : ""
  voice_calls ||--o{ voice_facts : "each with the customer's sentence"
```

## What the database itself guarantees

| Rule | How |
|---|---|
| Every record has exactly one existing business | `NOT NULL`, foreign key |
| A record never moves to another business | Trigger `records_business_check` |
| A task, note, call or message belongs to its customer's business | Same trigger |
| Nobody owns a customer of a business they do not belong to | Same trigger |
| One membership per e-mail and business | Unique index `records_member_email` |
| One social account reports to one business | Unique index `channels_account` |
| The same enquiry counts once | Unique on business, source, connection, outside id |
| One handover per call | Unique on business and `event_key` |
| One job per cause | Unique `dedupe_key` |

The same phone number may exist in two businesses. These are two customers and are never merged.

**Why customer records stay JSON.** `records` holds fields that every business can define for itself. What must be guaranteed or searched (business, owner, phone, states, handovers, enquiries) has its own column, index or table. Splitting the rest into tables would have required moving all live data at once, for no new guarantee. It remains possible later, kind by kind.

## Recordings of employee calls

A call is a record of kind `call`; its session and the state of its recording are part of it. Sound, transcript and AI suggestions are private and live in `call_reviews`. `recording_parts` (step `0016`) holds the parts of a large upload until they are joined. One sound file can belong to one call only.

## Moving the live data

Never done yet. It needs the owner's separate approval. Rehearsed in `tests/business-upgrade.test.mjs`: a database as the live version has it (steps 0 to 13) with customers, tasks, calls and members is upgraded. Every row, link and id is compared afterwards, and the way back is tried.

1. Choose a quiet hour. Tell the team.
2. `npm run backup -- before-update.pcrm`. The password `BACKUP_PASSWORD` has at least 12 characters and is kept somewhere else.
3. Restore that file into an empty test database and open it. A backup nobody restored is not a backup.
4. Release the new version. It applies steps 14 and 15 at the first start, all or nothing.
5. Check: the number of leads, one login per role, one new lead, one phone sync.

**Way back.** The old version cannot link a social account after step 14. So going back means: old version plus the backup, restored into an empty database. Entries made in between are lost, which is why step 5 comes at once.

**After the update** everything that existed belongs to "Priority Ads Agency". Nothing is moved to the Academy by guessing.
