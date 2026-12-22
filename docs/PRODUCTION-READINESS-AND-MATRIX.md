# Priority CRM — Production Readiness & Verification Matrix

**Baseline:** `main` @ `2580760` + Phase 1–3 implementation  
**Date:** 22 Dec 2026

## 1. Feature-to-API Verification Matrix

| Feature Area | Frontend / Client | Backend Endpoint / Module | Storage / Table | Verification Type |
|---|---|---|---|---|
| Authentication & Sessions | `app/auth.jsx`, Android `Api.kt` | `/api/auth` (`server/accounts.mjs`) | `accounts`, `sessions`, `passes`, `access` | Automated Node integration tests |
| Access Control (RBAC & Scopes) | `app/components/forms.jsx`, Android `Access.kt` | `server/access.mjs`, `server/handler.mjs` | `records` (`member`), `access` | Automated Node tests (`tests/access.test.mjs`) + Android unit tests |
| Web Realtime Sync | `app/crm-app.jsx` (`@neon/realtime/client`) | `/api/crm` `op: "start"`, `op: "live"` (`server/http.mjs`) | `records` | Automated Node test (sealed query) |
| Configuration Studio & Presets | `app/components/config-studio-panel.jsx`, `studio.jsx` | `/api/crm` `op: "studio"` (`server/studio.mjs`, `app/config-studio.mjs`) | `records` (`studio_config`, `profile`, `workflow`) | Automated Node tests (`tests/studio-ai.test.mjs`) |
| Custom Lead Fields & Stage History | `app/components/forms.jsx`, Android `CrmState.kt` | `/api/crm` `op: "save"` (`server/handler.mjs`) | `records` (`lead`) | Automated Node tests (`tests/studio-ai.test.mjs`) |
| Workflow Automation Engine | `app/components/config-studio-panel.jsx` | `server/automations.mjs`, `op: "automation_history"` | `automation_runs`, `records` (`task`, `notification`) | Automated Node tests (`tests/studio-ai.test.mjs`) |
| Data Import/Export & Portability | `app/components/config-studio-panel.jsx`, `forms.jsx` | `op: "batch"`, `export`, `config_export`, `config_import`, `backup` | `import_jobs`, `records` | Automated Node tests (`tests/studio-ai.test.mjs`, `tests/access.test.mjs`) |
| AI Summaries, Follow-ups, Translation, Insights | `app/components/forms.jsx`, `voice.jsx`, `dashboard.jsx` | `/api/crm` `op: "ai"` (`server/ai-features.mjs`) | `records`, `actions` | Automated Node tests (`tests/studio-ai.test.mjs`, `tests/main-android.test.mjs`) |
| Call Recording & Analysis | `app/components/voice.jsx`, Android `Phone.kt` | `/api/voice` (`server/voice.mjs`, `server/agent.mjs`, `server/local-ai.mjs`) | `call_reviews`, `media` / S3 | Automated Node tests (mocked/local) + Emulator QA (`ANDROID-QA.md`) |

## 2. Verification Distinguishment
- **Real Automated Verification (Executed):**
  - `npm run build`: Web bundle (`dist/static/ui.js`, `dist/static/ui.css`) and server bundle (`dist/server.mjs`) built cleanly.
  - `npm test`: Node.js integration & unit test suite against real PGlite/PostgreSQL schema and HTTP handler.
- **Mocked Verification:**
  - Meta (WhatsApp/Instagram/Facebook), Exotel calling, and cloud AI Responses API calls are verified using mocked HTTP handlers in `tests/main-android.test.mjs` and `tests/studio-ai.test.mjs`.
- **Emulator Verification (Recorded in `ANDROID-QA.md` prior to Phase 2/3):**
  - Android API 36 emulator tests (`NavigationUiTest`, `StorageMigrationTest`, `SyncQueueTest`, and 21 unit tests per flavor) were verified on `2580760`.
- **Untested / Pending Manual Actions:**
  1. **Android Gradle Build & Unit Tests in this session:** Sandboxed Gradle wrapper hit `C:\Users\Yashwanth M\.gradle` permission denial; re-run `gradlew.bat testStandardDebugUnitTest testInternalDebugUnitTest` outside sandbox or with `GRADLE_USER_HOME` inside workspace.
  2. **Android Release Keystore:** Generate a production `.jks` keystore and set `CRM_KEYSTORE_PATH` / passwords before Play Store or internal APK distribution.
  3. **Production Deployment:** Deploy updated backend + `drizzle/0003_config_studio.sql` to `https://prioritycrm.vercel.app` (or target host) with owner authorization.
  4. **Live Provider Verification:** Test live WhatsApp/Meta, Exotel calling, Neon AI Gateway credits, S3 bucket uploads, and physical-device dialer recording import with authorized credentials.
