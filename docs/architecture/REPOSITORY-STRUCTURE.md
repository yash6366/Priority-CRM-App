# Repository structure

The suggested tree (`apps/`, `services/`, `packages/`) was compared with what exists. The parts were already separate. Moving them would have changed every import, the Vercel function, the Android build and the start-up task on the owner's computer, without changing what depends on what. So the folders stay, and the mixed code was split where it mattered.

| Suggested | Here | Contents |
|---|---|---|
| `apps/web` | `app/` | React web app. Also the shared rules listed below |
| `apps/android` | `android/` | Kotlin app, versions `standard` and `internal` |
| `services/api` | `server/`, `api/` | The CRM. `api/` is the thin entry for Vercel |
| `services/voice` | `voice-engine/` | Python speech engine |
| `services/worker` | `server/jobs.mjs`, `server/work.mjs`, started with `dist/server.mjs work` | Same code as the CRM, so rules cannot differ |
| `packages/contracts` | `app/voice-config.mjs`, `app/config-studio.mjs`, `app/lead-lifecycle.mjs`, `app/workflows.mjs` | Lists and rules used by server and web |
| `database/` | `drizzle/` | Numbered SQL steps |
| `infrastructure/` | `ops/`, `vercel.json` | Service files, container examples |
| `tests/`, `tools/`, `docs/` | same | |

## Inside `server/`

| Module | Responsibility |
|---|---|
| `http.mjs` | Requests, sign-in cookie, limits, headers, health |
| `handler.mjs` | Records, settings, export |
| `businesses.mjs` | Businesses, memberships, settings per business |
| `access.mjs` | Rights |
| `leads/` | Intake, states, assignment, handover, reports |
| `jobs.mjs`, `work.mjs` | Durable background work |
| `automations.mjs` | The rules an admin sets up |
| `aivoice/` | Agents, knowledge, conversation rules, calls, providers |
| `storage.mjs`, `backup.mjs`, `retention.mjs`, `vault.mjs` | Database, backup, deletion dates, encryption |
| `sync.mjs` | Android synchronisation |

## Rules

- `app/*.mjs` files used by the server contain no browser code.
- `voice-engine/` never imports the CRM or reads its database. They speak over one versioned connection.
- `dist/` is built by `npm run build` and is committed, because Vercel and the start-up task use it.
- Not in Git: models, `.venv`, recordings, logs, `.env*`, backups, `.dev-data/`.

## Removed

- 26 December 2026: tools and settings for delivering copies to clients, invoices and licences, the old `Priority-Voice` app and its import, a sample function, the social planner, invitation codes, and dated reports about problems that are solved. All of it is still in the Git history.
- `/api/voice` and `/api/aivoice` stay because installed Android versions call them. `server/voice.mjs` (employee phone calls) and `server/aivoice/` (AI calls) look alike but do different jobs.
- The table `voice_billing` stays, unused, because deleting a table deletes data.
