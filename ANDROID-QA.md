# Android feature and backend verification

**Current tree:** 23 Dec 2026. The emulator walkthrough and screenshots below are historical evidence from 21 Dec 2026 at commit `2580760`; they do not verify this working tree. Current unit/build results are listed separately below.

Last run: 21 Dec 2026, Android emulator `Medium_Phone_API_36.1` (API 36, headless) against a local HTTPS copy of the real backend with synthetic data. No production data was read or changed, and no live WhatsApp/Meta/AI accounts were connected.

## Architecture

- **Native app:** Kotlin and Jetpack Compose (Material 3) with Navigation Compose. A bottom bar (Home, Leads, Inbox, Calls, More) becomes a navigation rail at widths of 600dp and above. Lead list and detail sit side by side at 840dp and above.
- **Backend:** the same backend as the web CRM. `/api/auth` handles sign-in and sessions, `/api/crm` handles records, permissions and export, and `/api/voice` handles call review and recordings. The default backend is `https://prioritycrm.vercel.app`; override it with `-PcrmBackendUrl`.
- **Local storage:** a Room cache plus outbox, encrypted with SQLCipher.
  - Key: a random 256-bit data key wrapped by Android Keystore. The same key encrypts queued recordings and the secure preferences.
  - Session cookie: AES-GCM via Keystore.
  - Migration: the v1 plaintext cache and outbox are imported into the encrypted v2 database, then deleted. Schemas are exported to `android/app/schemas`.
- **Access control:** enforced on the server for both web and Android (`server/access.mjs`).
  - Scope: own, team or all.
  - Each module (leads, tasks, calls, inbox, social, workflows) has create/read/edit/delete/export rights.
  - Unconfigured Sales and Social media users receive own-scope least privilege. Call recording, transcript, AI-review and download capabilities are separate opt-in permissions.
  - The owner edits access on the web Team page. Android shows it read-only on Profile.

## Device verification (emulator, real UI, local HTTPS backend)

Backend: `node tools/qa-server.mjs android/build/qa`.
- It runs the real request handler (`server/http.mjs`) over HTTPS on `10.0.2.2:8443`, with in-memory Postgres (PGlite).
- It uses a throwaway CA that is trusted only by QA builds and only for `10.0.2.2`.
- Synthetic accounts:
  - `owner@qa.invalid`
  - `riya@qa.invalid`: own scope
  - `arjun@qa.invalid`: unconfigured member used to check the then-current default access policy
- Passwords are in `android/build/qa/accounts.json`.
- A control API on `127.0.0.1:8444` plays the web side: edits as another user, session expiry and session listing.

Screenshots are in `android/build/qa-apk/` (QA builds allow screenshots; normal builds set `FLAG_SECURE`).

| Scenario | Result | Evidence |
|---|---|---|
| Login as own-scope user | Pass. Home shows the business name, stats, pipeline and today's follow-ups | 01, 03 |
| Own-scope enforcement | Pass. Riya sees 2 of 5 leads, only her own thread in Inbox, and "Own records" on Profile | 04, 21/31, 29 |
| Unconfigured member default access | Pass on the historical tree. Arjun sees all 6 leads under that tree's default policy | 45 |
| Lead detail, note | Pass. The note reaches the server, which stamps the author | 05, 06 |
| Reassign own lead to colleague | Pass (intended). The server accepts the handoff and the lead leaves Riya's view. Taking someone else's lead is still refused (Node test) | 08, 09 |
| Web edit appears on Android | Pass. The owner's edit (city, owner) appears after sync | 12 |
| Offline: 4 edits (stage, note, follow-up, lead fields) | Pass. Each shows immediately; the queue holds 3 entries because the two lead edits merged | 13–15 |
| Restart while offline | Pass. Force-stop and relaunch keep the 3 queued edits | 16, 17 |
| Reconnect | Pass. Note and follow-up sync once each; the conflicting lead edit is flagged | 18 |
| Conflict compare and merge | Pass. Before/yours/server table; the server's city and tags are kept and the local stage reapplied; server rev 4 becomes 5 | 19, 20 |
| Session revoked on server | Pass. The app locks to sign-in, keeps 1 encrypted queued note and prefills the email; after sign-in the note syncs exactly once | 30 |
| Simultaneous sessions | Pass. Riya held 2 sessions at once (control API `/sessions`) | — |
| Backend restart, app upgraded in place | Pass. The upgrade keeps the encrypted cache; the foreground sync detects the dead session and locks out | — |
| Inbox thread and mark-as-read | Pass. Thread bubbles show; `readAt` syncs and the unread count drops to 0. Sending is disabled because external channels are off | 31, 32 |
| Workflow job card (dynamic fields) | Pass after fix. Text, notes and amount values are stored by the server | 25, 26, 33 |
| Social planner | Pass. The planned post shows; publishing was not attempted (no live account) | 28 |
| Profile and permission matrix | Pass | 29 |
| SIM dialer | Pass. Requires the "authorised to contact" checkbox, then opens the system dialer with the number filled in; the app never places a call itself | 34, 35 |
| Device call-history import (internal build) | Pass. The emulator call appears; importing twice creates one record | 36, 37 |
| Recording import, upload, playback | Pass. A synthetic WAV is chosen in the system picker, stored encrypted, uploaded and played back | 39–42 |
| Transcript save | Pass. Requires the consent checkbox and persists on the server | 43 |
| Tablet layout | Pass. Navigation rail, two-pane leads and an unread badge | 46 |
| Tab re-select | Pass after fix. Tapping the active tab returns to its first screen | — |

### Defects found on the device and fixed

1. **The workflow Amount field rejected every valid value.** A Kotlin `?.let{…null…} ?: error` fall-through caused it. Fixed, with the regression test `WorkflowValidationTest`.
2. **Checkbox and radio labels could not be tapped**, including consent boxes and conflict picks. A new `CheckRow` makes the whole row toggle, and the conflict options are now selectable rows.
3. **No refresh when the app returned to the foreground**, so web changes waited up to 15 minutes. The app now syncs on start, at most once a minute.
4. **Tapping the active tab did nothing** inside a sub-screen. It now returns to the tab's root.
5. **Call review kept showing "No recording stored" after a background upload finished.** It now shows an uploading state and reloads when the upload leaves the queue.
6. **Usability gaps:**
   - empty device call history gave no feedback;
   - transcript save gave no consent hint;
   - avatar initials included punctuation ("R(").

## Current working-tree verification (23 Dec 2026)

| Suite | Command | Result |
|---|---|---|
| Node backend/API/access/retention | `npm.cmd test` | 41/41 pass. Includes workflow visibility, direct call-review authorization, shared limiter, retention, and Android incremental-sync endpoint regressions. |
| Web and server production bundle | `node tools/build.mjs` | Success; `dist/static/ui.js`, CSS and `dist/server.mjs` rebuilt from current source. |
| Android standard/internal unit tests | `gradlew.bat testStandardDebugUnitTest testInternalDebugUnitTest` | Passed on the final Android source; both variants compiled and unit tests passed. |
| Android standard/internal debug APKs | `gradlew.bat assembleStandardDebug assembleInternalDebug` | Passed on the final Android source. |
| Android standard/internal release APKs | `gradlew.bat assembleStandardRelease assembleInternalRelease -PcrmAllowUnsignedRelease=true` | Both minified unsigned QA APKs passed. Without the explicit property, standard release failed at `preStandardReleaseBuild` with the intended signing-credentials error. |
| Instrumentation / Compose UI | `compileStandardDebugAndroidTestKotlin compileInternalDebugAndroidTestKotlin`; `connectedStandardDebugAndroidTest connectedInternalDebugAndroidTest` | Both test APKs compiled. Execution blocked: Gradle reported `No connected devices!`. |
| Interactive web acceptance | Local QA build at `http://127.0.0.1:4391` | Sign-in page, configured branding and form controls loaded in Chrome. Authenticated CRUD and permission flows were not driven in-browser; API regressions cover server enforcement. |
| Physical-device calling / dialer imports | Requires a physical Android phone and supported dialer | Not run. `adb devices -l` returned no devices. |

The final backend rerun after adding the Android cursor/delta/tombstone test passed **41/41**. `node tools/build.mjs` also passed after the operation was renamed to `android_sync`. Those results supersede the earlier 38/38 row for current backend source.

## Native SIM calling boundaries

Lead calling and the calls dial pad use `ACTION_DIAL`: Android opens the system dialer with a validated number, and the employee reviews and presses Call. The app does not use `ACTION_CALL`, place a call in the background, or control SIM routing. The system dialer may offer SIM1/SIM2 selection depending on the device, carrier and saved default. Lead calls are blocked for opted-out or archived leads and require an employee authorization confirmation; the free dial pad also requires that confirmation. Dialer launch errors are surfaced to the employee. Call-history access is internal-flavor-only and needs runtime permission. Recording import is optional and limited to files exposed by a supported dialer; CRM does not capture cellular audio.

The latest Kotlin changes scoped recording-import consent and asset deduplication to the current workspace/employee and only save recording consent after Android accepts the dialer handoff. Both debug flavors compile and pass unit tests, but calling and recording have not been verified on a physical device.

No production deployment or live-provider calls were performed.

## Historical automated tests (21 Dec 2026, prior working tree)

| Suite | Command | Result |
|---|---|---|
| Node backend and web | `npm test` | 22/22 pass on the earlier source tree |
| Web and server build | `npm run build` | Success |
| Kotlin unit, both flavors | `gradlew testStandardDebugUnitTest testInternalDebugUnitTest` | 21/21 per flavor on the earlier source tree |
| Instrumentation and Compose UI (emulator API 36) | `adb shell am instrument -w -r com.priority.crm.test/androidx.test.runner.AndroidJUnitRunner` | OK, 14 tests: storage migration and encryption 3, sync queue 7, navigation UI 4 |

## APKs (production backend default)

Built with `gradlew clean … assembleStandardDebug assembleInternalDebug`. Generated `BuildConfig` contains `CRM_BACKEND_URL=https://prioritycrm.vercel.app` and `ALLOW_SCREENSHOTS=false`.

- `android/build/apk/priority-crm-standard-1.1-debug.apk`: SHA-256 `970ec5d3…dfed78`, no call-log access
- `android/build/apk/priority-crm-internal-1.1-debug.apk`: SHA-256 `4647a633…256963`, call-history import and caller identification

Both are debug-signed. A release keystore and signing configuration are needed before store distribution.

## Production backend checks (read-only)

`https://prioritycrm.vercel.app`, checked without signing in:
- TLS is valid, with HSTS preload. HTTP redirects to HTTPS with a 308.
- `/api/auth` status responds.
- `/api/crm` without a session returns 401, and a foreign Origin gets 403.

## Current limitations and remaining verification

- Physical-device SIM selection, incoming/outgoing/missed call history and dialer-created recording discovery need verification on representative single-SIM and dual-SIM phones.
- Android does not record cellular audio. The native dialer owns call notices/recording; Priority CRM imports only files exposed by supported dialers after consent.
- The current account is not used in browser testing. The local browser check verified the sign-in shell only; authenticated interactive web CRUD remains unverified.
- Live Meta, S3, Neon AI Gateway and production Neon behavior require authorized credentials and were not tested.
- Release APKs built unsigned; signing requires the release keystore. No deployment was performed.

## Re-running the device checks

```powershell
node tools/qa-server.mjs android/build/qa
```

```powershell
cd android; .\gradlew.bat assembleInternalDebug -PcrmBackendUrl=https://10.0.2.2:8443 -PcrmAllowScreenshots=true -PcrmQaCaDir=D:/Priority/Priority-CRM/android/build/qa
```

Install `app/build/outputs/apk/internal/debug/app-internal-debug.apk` on an emulator and sign in with an account from `android/build/qa/accounts.json`. QA builds are for local testing only: never distribute an APK built with `crmQaCaDir`.
