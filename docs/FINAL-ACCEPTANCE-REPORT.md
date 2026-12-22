# Priority CRM — Final Product Acceptance Report

**Date:** 22 Dec 2026  
**Baseline:** `main` @ `2580760` + Phase 1–3 & Acceptance Verification  
**Production Readiness Decision:** **READY FOR STAGED DEPLOYMENT PENDING OWNER AUTHORIZATION & LIVE CREDENTIAL / PHYSICAL-DEVICE SIGN-OFF** (not yet deployed to `https://prioritycrm.vercel.app`).

---

## 1. Features Verified (Automated & Build-Verified)
- **Web Production Build (`npm run build`):** Passed (`dist/static/ui.js` 525.4 kb, `dist/static/ui.css` 32.6 kb, `dist/server.mjs` 865.0 kb).
- **Backend & Integration Test Suite (`npm test`):** **32/32 passed** (0 failed, 0 skipped, ~56.7s) against real PGlite/PostgreSQL migrations (`0000`–`0003`) and HTTP handlers:
  - Configuration Studio persistence, module dependencies (`pipeline`/`inbox` gated by `leads`), and all 12 custom field types (`tests/acceptance.test.mjs`, `tests/studio-ai.test.mjs`).
  - Pipeline stage transitions, `stageHistory` tracking, and mandatory stage field enforcement.
  - Workflow automation execution, `automation_runs.dedupe_key` idempotency, and loop prevention.
  - All 7 industry presets (`digital-marketing`, `education`, `real-estate`, `healthcare`, `interior-design`, `retail`, `general-service`).
  - Least-privilege RBAC (`Owner`, `Manager` preserved; unconfigured `Sales` & `Social media` default to `own` scope), disabled-module rejection, session revocation, audit trail, and realtime query sealing (`tests/access.test.mjs`, `tests/acceptance.test.mjs`).
  - Data portability (`config_export`, `config_import`, `backup`), CSV batch import + `import_jobs` history.
  - AI conversation summaries, editable follow-up suggestions, advisory employee insights, and AI provider failure/timeout/invalid-JSON handling (`tests/studio-ai.test.mjs`, `tests/acceptance.test.mjs`).
  - Independent second-business installation isolation and backup/config restoration (`tests/acceptance.test.mjs`).
- **Android Builds & Unit Tests (Resolved):**
  - Root cause of earlier blocker: Terminal sandbox blocks writes to `C:\Users\Yashwanth M\.gradle`. Running Gradle outside the sandbox succeeded.
  - `testStandardDebugUnitTest` & `testInternalDebugUnitTest`: **Passed**.
  - `assembleStandardDebug`, `assembleInternalDebug`, `assembleStandardRelease` (with R8 + `lintVitalStandardRelease`), and `assembleInternalRelease` (with R8 + `lintVitalInternalRelease`): **BUILD SUCCESSFUL (4m 57s)**.

## 2. Bugs Discovered & Fixed During Acceptance
1. **Custom field validation HTTP status:** `validateCustomFields` threw `Error` (causing HTTP `500`) instead of `Problem` (HTTP `400`). Fixed in [`server/handler.mjs`](file:///d:/Priority/Priority-CRM/server/handler.mjs).
2. **Android `CrmState.kt` compilation error:** `studioStages` fallback referenced `Rules.STAGES` (which did not exist in `Rules.kt`). Fixed in [`CrmState.kt`](file:///d:/Priority/Priority-CRM/android/app/src/main/java/com/priority/crm/CrmState.kt) to fall back to `listOf("New", "Contacted", "Qualified", "Proposal", "Won", "Lost")`.

## 3. Features Partially Verified / Mocked
- **Meta (WhatsApp/Instagram/Facebook), Exotel, and Cloud AI Responses API:** Verified via mocked HTTP handlers in `tests/main-android.test.mjs` and `tests/acceptance.test.mjs`; live external sends/calls were not executed to avoid affecting real accounts/customers without authorization.
- **Custom Field Limitations:** Custom fields (`leadFields`) are implemented and validated for **Leads** (and workflow `workitems` have their own dynamic `fields` in `app/workflows.mjs`). Tasks, Calls, and Social Posts use fixed schemas.

## 4. Features Not Verified in This Environment
- **Physical Android Device Testing:** `adb devices -l` returned no attached physical devices or emulators in this session (emulator API 36 instrumentation tests were previously verified on `2580760` per [`ANDROID-QA.md`](file:///d:/Priority/Priority-CRM/ANDROID-QA.md)).
- **Live External Providers:** Live WhatsApp/Instagram/Facebook messaging, social publishing, Exotel calling, Neon AI Gateway live credits, and S3 live bucket operations require authorized test accounts/credentials.
- **Production Deployment:** Pending owner authorization before applying `drizzle/0003_config_studio.sql` or deploying to `https://prioritycrm.vercel.app`.

## 5. Android Artifact Locations
- [`android/app/build/outputs/apk/standard/debug/app-standard-debug.apk`](file:///d:/Priority/Priority-CRM/android/app/build/outputs/apk/standard/debug/app-standard-debug.apk)
- [`android/app/build/outputs/apk/internal/debug/app-internal-debug.apk`](file:///d:/Priority/Priority-CRM/android/app/build/outputs/apk/internal/debug/app-internal-debug.apk)
- [`android/app/build/outputs/apk/standard/release/app-standard-release-unsigned.apk`](file:///d:/Priority/Priority-CRM/android/app/build/outputs/apk/standard/release/app-standard-release-unsigned.apk) (R8 minified, requires production keystore for signing)
- [`android/app/build/outputs/apk/internal/release/app-internal-release-unsigned.apk`](file:///d:/Priority/Priority-CRM/android/app/build/outputs/apk/internal/release/app-internal-release-unsigned.apk) (R8 minified, requires production keystore for signing)

## 6. Remaining Manual Requirements
1. Attach a physical Android device and verify login/logout, dialer integration, recording import, offline sync, and conflict resolution.
2. Provide production Android keystore (`CRM_KEYSTORE_PATH` and passwords) to sign `release` APKs/AABs.
3. Run live integration smoke tests with authorized test WhatsApp/Meta, Exotel, S3, and Neon AI Gateway accounts.
4. Approve pre-migration backup (`pg_dump`) and production deployment to `https://prioritycrm.vercel.app`.
