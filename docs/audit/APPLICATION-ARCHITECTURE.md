# Application architecture, as found in the code

26 December 2026, commit `db5e653` on `main`. Fictional data only.

```mermaid
flowchart LR
  W[Web app, React] -->|/api/crm, /api/auth, /api/voice| S[CRM server, Node]
  A[Android app, Kotlin] -->|same addresses| S
  A --- Q[(Encrypted phone database and waiting list)]
  S --> P[(PostgreSQL, 45 tables)]
  S <-->|one private WebSocket| E[Voice engine, Python, Pipecat]
  E --> K[Kannada listening]
  E --> T[Kannada speaking]
  E --> L[Language model, llama.cpp]
  S --> M[Search by meaning, bge-m3]
  S -.optional, off.-> C[Telephone provider]
  S -.optional, off.-> O[Outside AI]
  S -.optional.-> F[Meta: WhatsApp, Instagram, Facebook]
```

| Part | Where | Notes |
|---|---|---|
| Web | `app/`, built to `dist/` | Loads all records the person may see, then works in the browser |
| Server | `server/handler.mjs` and others | One entry checks the person's rights, then reads or writes |
| Rights | `server/access.mjs` | Used by web, Android and voice |
| Voice part of the CRM | `server/aivoice/`, 25 files | Decides turns, checks sentences and facts, holds the queue |
| Voice engine | `voice-engine/` | No database access; answers only a 32-character key |
| Local AI manager | `tools/voice-service.mjs` | Starts, watches and restarts the programs |
| Database changes | `drizzle/` 0000 to 0013 | All 14 applied to an empty test database in every test |

**Two ways to run it**

| | Always-on server (`server/start.mjs`) | Present website (Vercel) |
|---|---|---|
| CRM screens | Yes | Yes |
| Timer every 5 s for calls and reminders | Yes | **No** |
| Live voice | Yes | **No** |
| Protective page headers | Yes, except HSTS | **Only HSTS** |

**How a change travels:** the form sends the record with its version number; the server checks the rights and the version, writes the record and a history line, then runs rules and notices. An old version number is refused, so two people cannot silently overwrite each other.

**Weak points in the structure:** rules run inside saving and loading, so a bad rule can block both (D4); reading documents happens on the main thread (S-05); stage names are fixed in several places (D3, A12).

One business is supported by design. Missing features for selling to other businesses are not counted as defects.
