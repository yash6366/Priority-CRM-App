# System architecture

26 December 2026. Describes the code on `main`. Internal software of one owner with several businesses of their own. There is no customer onboarding, subscription, resale or billing of clients.

```mermaid
flowchart LR
  subgraph People
    WEB[Web app<br/>app/]
    AND[Android app<br/>android/]
  end
  subgraph Sources
    META[Meta lead forms]
    WA[WhatsApp, Instagram, Facebook]
    FORM[Website forms]
  end
  subgraph CRM["CRM, one Node program (server/)"]
    HTTP[http.mjs<br/>sign-in, limits, business check]
    CORE[handler.mjs, leads/, access.mjs]
    VOICE[aivoice/<br/>rules, facts, queue, telephony]
    JOBS[jobs.mjs, work.mjs]
  end
  WORKER[Worker<br/>server.mjs work]
  DB[(PostgreSQL)]
  FILES[(Private file storage<br/>recordings)]
  ENGINE[Speech engine<br/>voice-engine/, Python]
  LLM[Language model and<br/>meaning search, local]
  TEL[Phone provider<br/>optional, off]
  WEB & AND --> HTTP
  META & WA & FORM -->|signed| HTTP
  HTTP --> CORE & VOICE
  CORE & VOICE & JOBS --> DB
  WORKER --> DB
  CORE & VOICE --> FILES
  VOICE <-->|sound, private link| ENGINE
  ENGINE --> LLM
  VOICE <--> TEL
```

## The parts

| Part | Where it runs | Holds | Never holds |
|---|---|---|---|
| CRM | Vercel, or an always-on server | Rules, permissions, data access | Models |
| Worker | Always-on computer, same program with `work` | Retries, reminders, practice calls, deletion dates | Live phone calls |
| Speech engine | Always-on computer with the models | One conversation at a time in memory | Database access, customer lists, stored passwords |
| Local model manager | Same computer, `tools/voice-service.mjs` | Starts, watches and restarts the models | CRM passwords |
| Android app | Phones | An encrypted copy of one business at a time | Provider passwords |

Vercel runs the web app and the CRM's requests. It cannot keep a conversation open. Live conversations and real calls therefore need the always-on server. The CRM says so instead of pretending.

## Way of a request

1. `server/http.mjs` checks the address, size, rate and sign-in.
2. `resolveBusiness` in `server/businesses.mjs` decides the business. What the app sends is only a wish. It is checked against the person's memberships.
3. `server/access.mjs` builds the person's rights for that business.
4. The operation runs. The database checks once more that nothing crosses two businesses.

## API contract

All requests are `POST` with JSON to `/api/crm` (sign-in: `/api/auth`). `business` is optional. Answers are JSON; a refusal is `400` with `{ "error": "…", "code"?: "…" }`. The code `business_unavailable` tells an app that this person may no longer open the business.

| `op` | `action` or use | Who |
|---|---|---|
| `start`, `load` | Opens the CRM; records in pages | Everyone, filtered |
| `android_sync` | Changes since `cursor`. The cursor belongs to one business | Everyone, filtered |
| `save`, `batch`, `remove` | Records. `rev` protects against overwriting | By module right and scope |
| `studio` | Settings of the business | Super Admin, Business Admin |
| `businesses` | `list`, `create`, `update` | Super Admin |
| `leads` | `queue`, `lead`, `handovers`, `handover`, `assign`, `move`, `intake`, `jobs`, `job_retry`, `job_cancel`, `report` | See [permissions](MULTI-BUSINESS-SECURITY.md) |
| `aivoice` | Agents, knowledge, campaigns, calls, providers | 15 voice permissions |
| `backup`, `export` | Readable downloads | Super Admin; export right |
| `live` | Sealed query for live updates, one business | People who may read everything there |

Public, without a person's sign-in: signed webhooks, `GET /api/health/live`, `GET /api/health/ready`. The shape of every input is checked with zod on the server. The Android copy of the lead states is compared with the server's list by a test.

## Decisions

Each was made in this restructuring unless a date is given.

| # | Decision | Why | What it costs |
|---|---|---|---|
| 1 | One Node program, plus a speech engine and a worker | One team, one database. More services would add failures, not value | A very busy business shares the program with the others |
| 2 | A business is a row of `voice_workspaces`; `businesses` is a view on it | AI Voice was already separated this way. A second table could disagree with it | The old table name stays |
| 3 | Account and membership are separate | One person may be admin in one business and telecaller in another | Two records per person |
| 4 | The database computes `business_id` and refuses mixtures | A mistake in the code cannot link two businesses | Triggers must be kept in every future change |
| 5 | Database row-level security is not switched on yet | See [security](MULTI-BUSINESS-SECURITY.md#row-level-security) | Reading is guarded by the server alone |
| 6 | AI states are worked out from facts | Nobody can set a false state, and a crash cannot lose one | A state may be a moment late |
| 7 | Follow-up work is written in the same transaction as its cause | Nothing is lost in a crash, no extra queue program | Every job must be safe to run twice |
| 8 | One handover per call, enforced by a unique key | Repeated provider messages must not create two tasks | A second call makes a second handover |
| 9 | Phone providers and AI services are adapters | No provider is required. Exotel is one of several | Each new one needs its own acceptance test |
| 10 | [Pipecat for conversations](../VOICE-ENGINE-ADR.md), 25 December | Only candidate without a second database or user system | A Python program beside Node |
| 11 | Folders were not renamed | See [structure](REPOSITORY-STRUCTURE.md) | The tree does not match the suggested one |
| 12 | A backup is one encrypted file and is restored only into an empty database | Nobody can overwrite live data by mistake | Restoring needs a new database |

Related: [database](DATABASE-DESIGN.md) · [security](MULTI-BUSINESS-SECURITY.md) · [leads](LEAD-LIFECYCLE.md) · [handover](AI-TO-HUMAN-HANDOVER.md) · [voice](VOICE-ENGINE.md) · [deployment](DEPLOYMENT.md) · [report](REFACTORING-REPORT.md)
