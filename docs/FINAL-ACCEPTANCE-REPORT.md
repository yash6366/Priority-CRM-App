# Priority CRM — Final Acceptance Report

**Date:** 23 Dec 2026  
**Scope:** Current working tree in `D:\Priority\Priority-CRM`  
**Deployment:** Not deployed. No production authorization was requested or used.

## Implemented

- Workflow definitions now require the workflows module and read permission. Operational work items additionally follow own/team/all record scope.
- Call review separates `listen`, `transcript`, `aiReview` and `download` rights. API handlers enforce them independently, redact protected fields, and audit sensitive access. Sales and Social defaults deny these capabilities.
- Android uses the native dialer (`ACTION_DIAL`) and leaves SIM selection to Android. Authorized call history can be associated with leads; recording import is optional and depends on files exposed by a supported dialer. No app-level cellular interception, root requirement or silent recording is used.
- Android recording queue and playback/download cache use encrypted app-private storage. Server retention removes expired review metadata and audio; the app persists the last authorized local retention policy and schedules cleanup without a network constraint.
- Authentication rate limits use an atomic PostgreSQL counter shared across instances. Dedicated hosts use socket addresses by default; trusted proxy headers are opt-in and configured in the supplied Caddy environment template.

## Verification on this working tree

- `node tools/build.mjs`: passed; web and server production bundles rebuilt.
- `npm.cmd test`: 41/41 passed in the latest run, including authorization, rate-limit, retention and Android incremental-sync endpoint regressions.
- Android standard/internal unit tests and debug APK builds: passed on the final Android source.
- Permission-aware top-level navigation test passed in both debug unit-test flavors. The locale preference/context instrumentation test compiles for both flavors.
- Android standard/internal minified unsigned release QA builds: passed with `-PcrmAllowUnsignedRelease=true`. A release build without credentials or that QA flag fails at the release pre-build task as intended.
- Standard/internal instrumentation APKs compiled. Execution was blocked because there was no connected device.
- Android release version is 1.1.0/code 4. The release signing gate requires all four keystore values; no production signing key was available or used.
- `node tools/build.mjs` passed after the final server operation rename. The backend tests prove reset, changed records, deletion tombstones and invalid-cursor fallback, but do not prove Android incremental sync behavior on a device.
- Interactive browser check loaded the local sign-in page. Authenticated web CRUD and permission flows were not exercised interactively.
- Offline queue regressions include deletion of a record with a pending encrypted recording and existing conflict/revision tests. The full requested device matrix (repeated edits, session expiry/revocation, account switch, network interruption, and offline configuration changes together with pending uploads) was not run end-to-end because no device was connected.

## Platform limits and outstanding integration work

- Physical single-SIM/dual-SIM behavior, incoming/outgoing/missed history and dialer recording discovery require verification on supported phones. OEM dialers vary in whether they expose recordings to Android's document/media APIs.
- Complete offline sync acceptance still needs connected-device coverage for expired/revoked sessions, employee account switching, network interruptions, repeated edit/delete sequences, queued uploads and configuration changes. Server authorization and parts of queue/conflict behavior have automated regression coverage, but that does not establish the entire Android lifecycle matrix.
- Android now has a persisted English/Kannada/Hindi selector and localized top-level navigation. Full resource migration and translation of screen content, validation, notifications and error strings remains outstanding.
- Large synthetic-data performance measurements and the complete offline/session/account-switch/retention matrix remain outstanding. Android debug/release builds and Node API tests do not substitute for those device lifecycle checks.
- Priority CRM does not record cellular audio. Recording availability is optional; CRM core calling/logging paths remain usable without recordings. Device recording notice and authorization are controlled by Android and the dialer, and import/upload/transcription each require user action and permission.
- Live Meta channels, Neon AI Gateway, S3 and hosted Neon behavior were not tested. Release signing needs the production keystore.
- See [ANDROID-QA.md](../ANDROID-QA.md), [FEATURE-ACCEPTANCE-MATRIX.md](FEATURE-ACCEPTANCE-MATRIX.md) and [SECURITY-AND-PRIVACY.md](SECURITY-AND-PRIVACY.md) for detailed evidence and limits.
