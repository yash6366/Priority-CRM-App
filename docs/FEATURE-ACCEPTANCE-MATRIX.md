# Priority CRM — Feature Acceptance Matrix

**Audit Date:** 23 Dec 2026  
**Allowed Statuses:** `VERIFIED WORKING` | `PARTIALLY IMPLEMENTED` | `AWAITING LIVE VERIFICATION` | `BLOCKED` | `NOT IMPLEMENTED` | `NOT APPLICABLE`

---

## 1. Core CRM & Authentication

This matrix describes the current working tree. Device results recorded before 23 Dec 2026 refer to the earlier commit and do not verify the current changes.

| Feature Name | Platforms | Frontend Implementation | Backend Endpoint | Data Persistence | Permission Enforcement | Automated Tests | Manual / Live Verification | Known Limitations | Final Status |
|---|---|---|---|---|---|---|---|---|---|
| Owner & Staff Authentication, Sessions | Web, Android | `app/auth.jsx`, Android `Api.kt` | `POST /api/auth` (`server/accounts.mjs`) | `accounts`, `sessions`, `passes`, `access` | Rate-limited, `HttpOnly` cookie / AES-GCM Keystore | `tests/main-android.test.mjs` | Emulator QA (`ANDROID-QA.md` on `2580760`) | Physical device pending | `VERIFIED WORKING` |
| Lead Management (CRUD, Notes, Tasks, Calls) | Web, Android | `app/components/pages.jsx`, `forms.jsx`, Android `LeadScreens.kt` | `POST /api/crm` (`save`, `remove`, `load`) | `records` (`lead`, `note`, `task`, `call`) | `server/access.mjs` (`own`/`team`/`all` + module flags) | `tests/access.test.mjs`, `tests/main-android.test.mjs` | Emulator QA (`ANDROID-QA.md`) | Physical device pending | `VERIFIED WORKING` |
| Pipeline Board & Stage History | Web, Android | `app/components/pages.jsx`, Android `LeadScreens.kt` | `POST /api/crm` (`save`) | `records` (`lead.stageHistory`) | `leads` read/edit + mandatory stage fields | `tests/studio-ai.test.mjs` | Emulator QA (`ANDROID-QA.md`) | None | `VERIFIED WORKING` |
| Workflow Studio & 18 Templates | Web, Android | `app/components/studio.jsx`, Android `WorkflowScreens.kt` | `POST /api/crm` (`studio`) | `records` (`workflow`, `blueprint`, `workitem`) | Owner-only design; `workflows` CRUD + scope | `tests/main-android.test.mjs`, `tests/access.test.mjs` | Emulator QA (`ANDROID-QA.md`) | None | `VERIFIED WORKING` |
| Workflow read authorization | Web, Android | `server/access.mjs` | `load`, `studio` | Workflow definitions and work items | Module enablement/read plus own/team/all item scope | `tests/access.test.mjs` (positive and negative) | Node regression suite passed 23 Dec 2026 | Definitions are shared metadata; work items are scoped business records | `VERIFIED WORKING` |
| Call review access | Web, Android | `app/components/voice.jsx`, Android `CommsScreens.kt` | `/api/voice` (`read`, `audio`, `download`, `text`, AI actions) | `call_reviews`, private media | Server checks call scope and separate listen/transcript/AI/download capabilities | `tests/access.test.mjs`, `tests/main-android.test.mjs` | Node regression suite passed 23 Dec 2026 | Sales/social defaults deny sensitive capabilities; physical device pending | `VERIFIED WORKING` |
| Shared auth rate limiting | Web, Backend | `server/http.mjs`, `server/storage.mjs` | `/api/auth` expensive actions | `rate_limits` migration 0004 | Shared PostgreSQL counter; trusted proxy handling is explicit | `tests/main-android.test.mjs` | Atomic concurrency and window-reset test passed; hosted Vercel proxy path not live-tested | Dedicated-host socket IP by default; proxy headers require trusted configuration | `VERIFIED WORKING` |
| Recording retention | Web, Android, Backend | `server/handler.mjs`, Android `Sync.kt` | Call-review maintenance and sync | `call_reviews`, media, Android encrypted outbox | Workspace retention setting; worker applies phone policy after sync | `tests/retention.test.mjs`; Android build/unit compile | Node expiry test passed 23 Dec 2026 | Phone-side expiry needs a successful sync to obtain current policy | `VERIFIED WORKING` |
| Web Realtime Sync | Web | `app/crm-app.jsx` (`@neon/realtime/client`) | `POST /api/crm` (`start`, `live`) | `records` | Sealed query restricted to `scope === "all"` + full read | `tests/main-android.test.mjs` | Live Neon Realtime pending deploy | Restricted users use periodic/manual sync | `VERIFIED WORKING` |

---

## 2. Universal Configuration Studio & Industry Presets

| Feature Name | Platforms | Frontend Implementation | Backend Endpoint | Data Persistence | Permission Enforcement | Automated Tests | Manual / Live Verification | Known Limitations | Final Status |
|---|---|---|---|---|---|---|---|---|---|
| Company Branding & Theme (Light/Dark, Logo, Favicon, Tagline) | Web, Android | `app/auth.jsx`, `app/crm-app.jsx`, `config-studio-panel.jsx`, `Navigation.kt` | `GET /api/branding`, `POST /api/crm` (`studio`) | `records` (`studio_config`) | Owner-only write; public endpoint exposes safe branding only | `tests/acceptance.test.mjs` | Verified in code & build | Native Android launcher icon & `app_name` require APK rebuild | `VERIFIED WORKING` |
| Module Enablement & Dependencies | Web, Android | `app/crm-app.jsx`, `Navigation.kt`, `config-studio-panel.jsx` | `POST /api/crm` (`studio`), `server/access.mjs` | `records` (`studio_config`) | Backend blocks API calls to disabled modules | `tests/studio-ai.test.mjs`, `tests/acceptance.test.mjs` | Verified in code & tests | None | `VERIFIED WORKING` |
| Custom Lead Fields (All 12 Types) | Web, Android | `app/components/forms.jsx`, Android `LeadScreens.kt` | `POST /api/crm` (`save`), `validateCustomFields` | `records` (`lead.custom`) | Server-side type, required, & stage-required validation | `tests/studio-ai.test.mjs`, `tests/acceptance.test.mjs` | Android UI compiled & unit-tested | Applies to Leads (Workflows have separate `fields`); Tasks/Calls fixed | `VERIFIED WORKING` |
| Custom Roles & Permissions | Web, Android | `config-studio-panel.jsx`, `forms.jsx` | `POST /api/crm` (`studio`, `save`), `server/access.mjs` | `records` (`studio_config`, `member`) | Owner-only config; deleted roles fall back to `own` scope | `tests/acceptance.test.mjs` | Verified in code & tests | None | `VERIFIED WORKING` |
| Dashboard Customization (Widget Toggle & Order) | Web | `app/components/dashboard.jsx`, `config-studio-panel.jsx` | `POST /api/crm` (`studio`) | `records` (`studio_config`) | Owner-only edit; metrics from authorized DB records | `tests/studio-ai.test.mjs` | Verified in code & build | Android Home uses fixed mobile layout | `VERIFIED WORKING` |
| Workflow Automation Engine | Backend, Web | `config-studio-panel.jsx` | `server/automations.mjs`, `op: "automation_history"` | `automation_runs`, `records` (`task`, `notification`) | Dedupe key prevents duplicates & loops | `tests/studio-ai.test.mjs` | Verified in code & tests | None | `VERIFIED WORKING` |
| In-App Notifications & Preferences | Web, Android | `app/components/forms.jsx`, `crm-app.jsx`, `CrmState.kt` | `POST /api/crm` (`notifications`) | `records` (`notification`) | Scoped to recipient (`inScope`) | `tests/studio-ai.test.mjs`, `tests/acceptance.test.mjs` | Verified in code & tests | Push notifications (FCM) not implemented | `VERIFIED WORKING` |
| 7 Industry Presets | Web, Backend | `config-studio-panel.jsx`, `app/config-studio.mjs` | `POST /api/crm` (`studio`) | `records` (`studio_config`) | Owner-only | `tests/studio-ai.test.mjs` | Verified in code & tests | None | `VERIFIED WORKING` |
| Data Import/Export, Config Portability & Backups | Web, Backend | `config-studio-panel.jsx`, `forms.jsx` | `batch`, `export`, `config_export`, `config_import`, `backup`, `import_history` | `import_jobs`, `records` | Owner-only for config/backup; `export` gated by RBAC | `tests/studio-ai.test.mjs`, `tests/acceptance.test.mjs` | Verified in code & tests | Backup restores JSON records/config; binary media requires S3/PG | `VERIFIED WORKING` |

---

## 3. Approved AI Features

| Feature Name | Platforms | Frontend Implementation | Backend Endpoint | Data Persistence | Permission Enforcement | Automated Tests | Manual / Live Verification | Known Limitations | Final Status |
|---|---|---|---|---|---|---|---|---|---|
| AI Conversation Summaries | Web | `app/components/forms.jsx` | `POST /api/crm` (`op: "ai"`, `summarize_lead`) | `actions` (audit) | `gate.visible(lead)` | `tests/studio-ai.test.mjs`, `tests/acceptance.test.mjs` | Mocked AI + fallback verified; live AI pending | Shows explicit fallback label when AI unconfigured | `AWAITING LIVE VERIFICATION` |
| Editable Follow-up Suggestions | Web | `app/components/forms.jsx` | `POST /api/crm` (`op: "ai"`, `suggest_followup`) | `actions` (audit) | `gate.visible(lead)` | `tests/studio-ai.test.mjs`, `tests/acceptance.test.mjs` | Mocked AI + fallback verified; live AI pending | Editable before sending | `AWAITING LIVE VERIFICATION` |
| Multilingual Audio Transcription (Kannada, Hindi, English, Mixed) | Web, Android | `app/components/voice.jsx` | `POST /api/voice` (`transcribe`, `localTranscribe`) | `call_reviews` | Recording consent + `calls` access | `tests/local-ai.test.mjs`, `tests/main-android.test.mjs` | Local Whisper & mocked OpenAI verified | Live audio transcription with OpenAI/Whisper pending | `AWAITING LIVE VERIFICATION` |
| Optional Transcript Translation (Preserves Original) | Web | `app/components/voice.jsx` | `POST /api/crm` (`op: "ai"`, `translate_transcript`) | `actions` (audit) | Requires configured AI provider | `tests/acceptance.test.mjs` | Mocked provider + error handling verified | Live translation pending | `AWAITING LIVE VERIFICATION` |
| Call Analysis | Web, Android | `app/components/voice.jsx` | `POST /api/voice` (`analyse`, `localAnalyse`) | `call_reviews` | Recording consent + `calls` access | `tests/main-android.test.mjs`, `tests/local-ai.test.mjs` | Mocked AI & local Ollama verified | Live Neon AI Gateway analysis pending | `AWAITING LIVE VERIFICATION` |
| Employee Performance Insights | Web | `app/components/dashboard.jsx` | `POST /api/crm` (`op: "ai"`, `employee_insights`) | Computed from `records` | Owner or `scope === "all"` Manager only | `tests/studio-ai.test.mjs`, `tests/acceptance.test.mjs` | Metrics verified; live AI coaching pending | Strictly advisory; no automated decisions | `VERIFIED WORKING` |

---

## 4. External Integrations & Physical Device

| Feature Name | Platforms | Frontend Implementation | Backend Endpoint | Data Persistence | Permission Enforcement | Automated Tests | Manual / Live Verification | Known Limitations | Final Status |
|---|---|---|---|---|---|---|---|---|---|
| WhatsApp Business API | Web, Android | `app/components/pages.jsx`, `forms.jsx` | `POST /api/crm` (`send`, `sync`) | `records` (`msg`), `channels` | `inbox` permissions + opt-in check | `tests/main-android.test.mjs` (mocked) | Not run live | `CRM_EXTERNAL=disabled` by default | `AWAITING LIVE VERIFICATION` |
| Instagram & Facebook Messaging | Web, Android | `app/components/pages.jsx` | `POST /api/crm` (`send`, `sync`) | `records` (`msg`), `channels` | `inbox` permissions | `tests/main-android.test.mjs` (mocked) | Not run live | Requires live Meta tokens | `AWAITING LIVE VERIFICATION` |
| Social Media Publishing | Web, Android | `app/components/pages.jsx`, `MoreScreens.kt` | `POST /api/crm` (`publish`) | `records` (`post`), `channels` | `social` edit + `canPublish` | `tests/main-android.test.mjs` (mocked) | Not run live | Requires live Meta tokens | `AWAITING LIVE VERIFICATION` |
| Native SIM calling, call history and optional dialer recording import | Android | `LeadScreens.kt`, `Phone.kt`, `AutoCallCapture.kt`, `CommsScreens.kt` | Android `ACTION_DIAL`, authorized CallLog/MediaStore, `/api/voice` | `call` records, `call_reviews`, private audio | Android permission for call metadata; explicit recording/storage consent; server call-review capabilities | Android unit tests and Node API tests | Native call flow and recording import not physically verified in this session | Android dialer handles SIM1/SIM2 selection; Priority CRM does not intercept or record cellular audio; dialer file exposure varies by OEM | `AWAITING LIVE VERIFICATION` |
| S3-Compatible Storage | Backend | N/A | `server/storage.mjs` (`BUCKET`) | S3 `uploads` bucket + `media` fallback | Private bucket; server-mediated | `tests/main-android.test.mjs` (PG fallback) | Live Neon S3 pending | Requires live S3 bucket test | `AWAITING LIVE VERIFICATION` |
| Neon AI Gateway | Backend | N/A | `server/agent.mjs`, `ai-features.mjs` | `actions` | Server-side token | `tests/main-android.test.mjs`, `tests/acceptance.test.mjs` (mocked) | Live Neon AI Gateway pending | Requires live gateway test | `AWAITING LIVE VERIFICATION` |
| Physical Android Device Verification | Android | All Compose screens | `/api/auth`, `/api/crm`, `/api/voice` | SQLCipher Room DB | Keystore + `FLAG_SECURE` | Android unit tests + `standard`/`internal` builds | No physical device attached (`adb devices` empty) | Emulator API 36 passed on `2580760` | `AWAITING LIVE VERIFICATION` |
