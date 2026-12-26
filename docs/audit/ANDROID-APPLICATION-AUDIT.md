# Android application audit

26 December 2026, commit `db5e653` on `main`, Windows 11 laptop. Fictional data only. No application code was changed. Screens: [home](screenshots/android-home.png), [lead while offline](screenshots/android-lead-offline.png).

**Result: 67% built, 51% proved.** Good for daily work with leads, notes and tasks. Fix A1, A2 and A3 before staff depend on it.

## What was run

**Emulator** (Android 16, 64-bit, debug build, a temporary test server):

| Check | Result |
|---|---|
| Unit tests, forced to run again | 34 of 34 standard, 34 of 34 internal, 9 s |
| Device tests | 24 of 24: storage 4, sync queue 10, language 1, navigation 9 |
| Debug builds | Both built in 50 s |
| Release builds without a key | Refused by default. Test builds without a signature: both built, about 25 MB each, 185 s |
| Lint | Standard 0 errors, 25 warnings. **Internal 1 error** (`NewApi`: caller identification needs Android 10, the app allows Android 8), 11 warnings |
| Cold start | 5.1 s the first time, 3.0 s after a forced stop |
| Sign-in as an employee limited to own records | Three own leads shown, marked "Own records" |
| Note added offline, app force-stopped, then connected | On the server about 4 s later, exactly once |
| Four notes one after another, normal connection | All four arrived |
| Three notes while the test server did not answer | **All three dialogs closed; only two notes arrived**, also after a restart (A1) |
| Session ended by the server | App asked for sign-in and said unsynced changes are kept |
| Database file | Does not start with the SQLite marker, so it is encrypted |

**Physical phone:** nothing was run. Caller name, call log, recording files, notifications in the background and battery limits are unproved.

An attempt to create an edit conflict by hand failed because the script could not change the stage. Conflicts rest on the device tests and on reading.

**Building on this computer:** `JAVA_HOME` points to a folder that does not exist, so Android cannot be built as set up. The audit used the Java 21 that Gradle had already downloaded.

## Notes on the findings below

The rest of this report comes from reading all the Android code. Added afterwards:

- **A1 confirmed** on the emulator, as above. Notes and logged calls are lost because their dialog closes first. The lead, task and member forms stay open, so their text is not lost.
- **A2 limit:** needs the internal version, automatic import switched on, and a consent recorded for the first call.
- **A3:** the web form has a similar fault. See D2 in [FULL-CODEBASE-AUDIT.md](FULL-CODEBASE-AUDIT.md).


Method: static reading of all Kotlin sources, both manifests, Gradle/ProGuard files and all Android tests, with the server path traced for each feature. HEAD `db5e653`. **Nothing was built, run or tested on an emulator or phone by the reader of the code.** "Device" means a phone is still needed. Room schema JSON files were listed, not opened.

Paths: `K/` = `android/app/src/main/java/com/priority/crm/`; `S/` = `server/`; `W/` = `app/`.

## Code reading 1. Feature status

| Feature | Status | Evidence / what is missing |
|---|---|---|
| Navigation | IMPLEMENTED | Adaptive bottom bar / rail, `K/ui/Navigation.kt`, `K/NavigationRules.kt` |
| Login, 12 h session, expiry, lockout | IMPLEMENTED | `K/CrmState.kt:160-201`, `K/Sync.kt:183-194`. No password change, code activation or owner setup in the app |
| Permission enforcement | IMPLEMENTED (server) / PARTIAL (app) | Reads and writes gated in `S/access.mjs`, `S/handler.mjs`. App fails open before first sync (A26) and shows a few controls the server rejects (A20, A24) |
| Dynamic modules | PARTIAL | Labels and switches applied, but Pipeline switch ignored; AI Voice switch absent from Android Studio (A20) |
| Custom fields | PARTIAL | Date, date-time, file and multi-select are plain text boxes; a dropdown cannot be cleared; edits lost in conflicts (A7) |
| Leads: create, edit, archive, delete, search, CSV import | IMPLEMENTED | `K/ui/LeadScreens.kt`, `K/ui/LeadImport.kt` |
| Pipeline | PARTIAL | Board is view-only, first pipeline only, configured colours unused; hardcoded stage names (A12) |
| Mandatory stage requirements | PARTIAL | Server enforces `S/handler.mjs:616-623`; Android quick move skips the check (A5); built-in fields cannot satisfy it (A6) |
| Tasks, notes, workflow entries | IMPLEMENTED | Workflow design is web-only |
| Reminders | PARTIAL | WorkManager check about every 15 min; no exact alarm. `K/Reminders.kt`, `K/ReminderRules.kt` |
| Notifications | PARTIAL | Only reminders and AI Voice notices. Lead assignment, stage and automation notices never shown (A14). No push |
| Call history | PARTIAL | Manual log and import work. Automatic log runs only when the app is opened online, reads 100 rows, stores wrong time (A8) |
| Caller identification | PARTIAL | Internal flavour, API 29+. Lookup may be cancelled (A13). DEVICE |
| Recording import | PARTIAL | Manual attach works. Automatic matching can choose the wrong call (A2) |
| Transcripts: view, edit, translate | IMPLEMENTED | `K/ui/CommsScreens.kt`; online, provider needed for translation |
| AI summaries, follow-up suggestion, insights | IMPLEMENTED | Server calls; depend on configured provider; 30 s read timeout (A25) |
| AI Voice screens | PARTIAL | Overview, calls, campaigns (read), appointments (confirm/decline), handoff (take over/close), transcript, recording. Matches `S/aivoice/index.mjs:256-272, 856, 1000`. Missing: agents, playground, placing or ending AI calls, live monitor, campaign control, automatic calling, knowledge, summary/fact review, costs, settings |
| Inbox, replies, channels | IMPLEMENTED | Needs server `external` on; live Meta delivery not verified |
| Social planner | IMPLEMENTED | Same external dependency |
| CRM Studio on Android | PARTIAL | Edits and saves; widget order has no effect (A21); no logo, secondary colour or AI Voice module |
| CRM Studio config sync to app | PARTIAL | Labels, modules, fields, stages used; see configuration-only list |
| Team management | PARTIAL | Add/edit/invite work, but overwrites permissions (A3); no delete |
| Reports | PARTIAL | Won/Lost hardcoded; CSV faults (A23) |
| Room + SQLCipher | IMPLEMENTED | `K/Storage.kt` |
| Keystore-wrapped data key | IMPLEMENTED | AES-GCM; failure deletes the database (A11) |
| Offline cache, create, edit | IMPLEMENTED | Within the 12 h session only |
| Pending queue | PARTIAL | Works, but saves can be dropped before entering it (A1), stay rejected (A4), or be deleted silently (A10) |
| WorkManager sync | PARTIAL | A9, A16 |
| Conflict handling | PARTIAL | Three-way merge works for core fields; A7, A9 |
| Idempotency | IMPLEMENTED | Stable IDs + "already applied" check `K/Sync.kt:454`; upload SHA-256; server revisions; send nonce |
| Revocation | IMPLEMENTED | 401 locks out and wipes cache; queue kept encrypted |
| Account/server binding | IMPLEMENTED | SHA-256(origin + identity), `K/CrmState.kt:160-198`, `K/Storage.kt:266-279`, `K/Sync.kt:263`. **No path found for cache or queue to cross accounts or servers** |
| Recording retention on phone | IMPLEMENTED | `K/RecordingRetention.kt`, `K/Sync.kt:242-250`; covers pending local recordings. Untested |
| SIM dialler handoff | IMPLEMENTED | `ACTION_DIAL` only, `K/Phone.kt:17-25` |
| SIM selection | NOT IMPLEMENTED in app | Left to the system dialler |
| SIM audio capture | NOT IMPLEMENTED (by design) | **Confirmed: no `RECORD_AUDIO`, no `CALL_PHONE`, no recorder code** |
| Standard vs internal flavour | IMPLEMENTED | Call-log/media permissions and screening service only in internal |
| Localisation | PARTIAL | 9 strings, affecting only the language card (A18) |
| Dark theme, push, realtime, notification centre, import history, call-review erase | NOT IMPLEMENTED | Exist on web, except push |

**CONFIGURATION ONLY (saved, no runtime effect found):**
- `themeDefault: dark`, `appName`, `loginTagline` on Android (light scheme only, `K/ui/Theme.kt`).
- Stage `allowedRoles` - no reader anywhere in `server/`, `app/` or Android beyond config code.
- `requireRecordingConsent` - no reader; consent is always required, so turning it off does nothing (safe direction).
- `taskAssigned` and `followupDue` notification switches - no reader; only `leadAssigned` is read (`S/automations.mjs:30`).

## Code reading 2. Defects

### P1

**A1. A save made while the app is busy is silently lost.**
Evidence: `K/CrmState.kt:140-146` returns immediately when `busy`; all queue/remove calls use it (`:227-233`). `Sync.enqueue` waits on a lock (`K/Sync.kt:92`) that the worker holds across the whole network sync (`:213-315`); some calls may run 270 s (`K/Api.kt:15`). Dialogs close regardless (`K/ui/LeadScreens.kt:306, 321`).
Reproduce: slow network; tick a task, then add a note during sync. The note is gone, with no message. Related: the AI busy flag can stay on (`LeadScreens.kt:141-150`, `AdminScreens.kt:93-94`).
Impact: lost notes, calls and tasks. Fix: queue independently of `busy`; do not hold the lock over network calls; close a dialog only after the row is stored. Check: throttled emulator.

**A2. The wrong call's recording can be attached and uploaded.**
Evidence: `K/AutoCallCapture.kt:70-101` accepts a file dated within 30 min whose length is at least call length minus 2 min; no upper limit, phone-number or start-time check. An unanswered call (0 s) matches any file. `K/Phone.kt:59` accepts any audio with "call" or "record" in its name or path, including voice memos.
Reproduce: internal build, import on, consent ticked for A; A does not answer; record a call with B, who did not consent. B's audio can upload under A.
Impact: privacy and consent breach; wrong transcript on a lead. Fix: tight time and duration match, skip unanswered calls, require number match or user confirmation. Until then keep automatic import off. Check: physical phone per dialler brand.

**A3. Editing a team member on Android can change their permissions.**
Evidence: `K/ui/AdminScreens.kt:120-128, 313, 325`. Members without explicit `access` get a generic matrix that is always saved; the server prefers explicit access over role defaults (`S/access.mjs:34-88`). Changing role does not refresh the matrix.
Reproduce: rename a Social media member who has no explicit access. They gain lead create/edit and lose social create/edit. A Manager loses listen, transcript, AI review and download. A new "Manager" gets own-record scope. The role list can also offer "Owner", which the server rejects (`:317`; `S/handler.mjs:553-557`).
Impact: unintended grant and loss of access. Fix: send `access` only when edited; seed from the server's role defaults. Until then edit members on the web. Check: compare stored member before/after. (Whether the web form has a similar fault was not established.)

### P2

| ID | Defect and evidence | Reproduce | Impact | Fix | Manual check |
|---|---|---|---|---|---|
| A4 | Correcting a rejected change never sends it: edit merges into the row still marked rejected (`K/Sync.kt:99-104`), worker skips it (`:262`) | Get a stage move rejected, fix the lead, save | Says "Saved", never reaches CRM until Retry on Sync screen (`MoreScreens.kt:254`) | Clear state on edit | Emulator |
| A5 | Quick stage change ignores required fields (`LeadScreens.kt:236`), says "Moved" | Require a field, use quick move | Server rejects later; leads to A4 | Check before queueing | Emulator |
| A6 | Stage requirement on built-in field (phone, email) can never pass on Android: checks custom fields only (`LeadScreens.kt:428-436`); server and web accept both | Require `email` for a stage | Lead cannot be saved to that stage | Fall back to the built-in value | Emulator |
| A7 | Custom fields omitted from conflicts (`K/Conflicts.kt:13, 52-66`); server keeps old value (`S/handler.mjs:607-615`). Member conflicts have no fields (`:19`) and are rejected | Edit a custom field offline while web edits same lead; reapply | Edit lost without notice | Include `custom`; handle members | Two clients |
| A8 | Imported calls get import time (`AutoCallCapture.kt:56-58`, `LeadScreens.kt:229`); server schema has no call time (`S/handler.mjs:81-87, 654-658`) | Call at 9:00, open app at 18:00 | Wrong history, 7-day figures and possibly missed-call automation timing | Add validated `at` field | Phone |
| A9 | An upload conflict followed by "Reapply" writes an invalid row (`K/Sync.kt:148, 432, 474-475`; `MoreScreens.kt:290-324`); `getString("id")` throws (`:424`) and every sync fails (`:313`) | Queue an upload; someone saves that transcript; tap Reapply | All sync blocked until item is discarded | Uploads: only retry/discard; isolate bad rows | Emulator |
| A10 | Queued edits deleted silently when the record leaves the snapshot (`K/Sync.kt:251-258, 275-282, 340-345`) | Edit offline; owner reassigns the lead or disables module | Work disappears | Keep privacy removal, but tell the employee | Two clients |
| A11 | Any Keystore/unwrap error deletes the database, queue included (`K/Storage.kt:101-106, 164-172`) | Force an unwrap failure | Unsynced work lost, even for a temporary fault | Retry; separate permanent from temporary errors; warn | Phone |
| A12 | Stage names hardcoded: new leads and imports use "New" (`LeadScreens.kt:339`, `LeadImport.kt:92`); Home uses six names (`Theme.kt:36`, `HomeScreens.kt:100, 133-135, 159`); reports use Won/Lost (`AdminScreens.kt:57-59`) | Rename stages or apply a preset | Leads missing from Pipeline; wrong totals. Hidden while default stages are kept | Use configured stages | Emulator |
| A13 | Caller ID: lookup starts after responding, in a scope cancelled when service ends (`K/CallerIdentification.kt:22-45`). **Not proven** | Incoming call from a lead | Name may never appear | Finish lookup within service lifetime | **Required, phone** |
| A14 | Business notifications not displayed: only AI Voice titles are used (`K/AiVoice.kt:87-88`, `AiVoiceScreens.kt:65`, `Sync.kt:305`); server creates others (`S/automations.mjs:30-70`) | Assign a lead to an employee | Employee is not told on the phone | Add list and local notification | Emulator |

### P3

| ID | Defect | Evidence |
|---|---|---|
| A15 | After a rejection plus a later server edit, discard can restore an old copy until next full reset | `K/Sync.kt:165, 288, 353-358` |
| A16 | "Sync now" may wait behind backoff yet says started; one 5xx item blocks those after it | `K/Sync.kt:57-58, 311, 476`; `CrmState.kt:226` |
| A17 | Importing a call already auto-logged creates a pointless conflict | `LeadScreens.kt:227-229`; `S/handler.mjs:548` |
| A18 | Language choice changes only its own card; tab names hardcoded English | `Navigation.kt:27-32, 111-114` |
| A19 | Garbled characters on Reports and Studio | `AdminScreens.kt:81, 86, 95, 99, 175, 194, 260` |
| A20 | Pipeline module switch ignored; AI Voice switch and `ai_call` action missing in Android Studio | `MoreScreens.kt:62`, `LeadScreens.kt:77`, `AdminScreens.kt:106` |
| A21 | Widget Move up/down has no effect: order numbers not updated, which web and Home sort by | `AdminScreens.kt:171`, `HomeScreens.kt:109-113`; web `W/components/config-studio-panel.jsx:541` |
| A22 | Stage history shows "null" for the first stage | `LeadScreens.kt:264-265` |
| A23 | Report CSV: spreadsheet formulas not neutralised; columns from first row only; button ignores export permission (server enforces) | `AdminScreens.kt:33, 47, 62` |
| A24 | Attach recording offered without call-edit permission, then rejected | `CommsScreens.kt:226`; `S/voice.mjs:83` |
| A25 | AI summary/translate/insights time out at 30 s | `K/Api.kt:15` |
| A26 | Buttons shown as if full access before the first profile loads; server still enforces | `K/Access.kt:13, 30, 37-51` |
| A27 | No device-transfer exclusion rules (cloud backup is off; copied keys would not unwrap) | main manifest:5 |
| A28 | Sign-in code copied without sensitive flag; offline sign-out leaves the server session alive up to 12 h | `AdminScreens.kt:327`, `CrmState.kt:201` |
| A29 | Dial pad cannot enter "+" | `CommsScreens.kt:90-114` |
| A30 | "Load automation history" shows only a count; unsaved Studio draft reset by a background update | `AdminScreens.kt:135, 266` |
| A31 | `release-files.json` lists missing `Engagement.kt` and `RecordEditors.kt`; `tools/client.mjs:33-37` would throw. That tool packages client copies, outside internal scope | repo root |
| A32 | Old v1 database deleted even if importing it failed | `K/Storage.kt:126-145` |

P3 fixes are local to the lines cited; A15, A16, A27 and A28 need an emulator or phone check.

## Code reading 3. Security facts

- Exported: launcher activity only; internal flavour adds the call-screening service, protected by `BIND_SCREENING_SERVICE`.
- `allowBackup=false`; cleartext off; only `https` origins (`K/Rules.kt`).
- `FLAG_SECURE` on unless a build property disables it.
- Session token encrypted by a Keystore key. Last email, identity and origin are plain text in private preferences.
- No WebView, no logging calls, no TODO markers in main source.
- 24 `catch(_:Exception)` blocks. Harmful ones: A11, A28, A32.
- Release build **fails** without signing details unless `-PcrmAllowUnsignedRelease=true` (`android/app/build.gradle.kts:66-76`). So it is blocked by default, not unsigned by default.
- Backend address hardcoded to `https://prioritycrm.vercel.app` as default (`build.gradle.kts:12`), editable at login.

## Code reading 4. Web features with no Android counterpart

Workflow/blueprint designer; dark theme; realtime updates; notification centre; import history; call-review erase; member delete; password change and activation; in-browser recorder; most of AI Voice (see table); pipeline stage move on the board. Android "Reports" and Studio are smaller versions.

Dead code: `Access.moduleFor`, `Api.records()`, `DataKey.copy`, `labelRes` and navigation string resources, `signOut(clearAll=false)`, `Brand.Hover`. No button with an empty handler was found; ineffective controls are A18, A21 and A30.

## Code reading 5. Documentation contradictions

- `ANDROID-QA.md:19` says access is edited on the web and read-only on Android. Android edits and saves it (A3).
- `docs/FEATURE-ACCEPTANCE-MATRIX.md` marks these for Android more strongly than code supports: pipeline mandatory fields (A5, A6), "All 12 Types" custom fields, theme light/dark, module enablement (A20), widget order (A21), in-app notifications (A14).
- `docs/RELEASE-NOTES-v1.1.0.md:5` says code 3 / 1.0; `docs/PRODUCTION-RELEASE-CHECKLIST.md:3` says code 4 / 1.1.0.
- `ANDROID-QA.md:3` itself says the emulator walkthrough is from commit `2580760`, not the present code.
- Accurate: `docs/FINAL-ACCEPTANCE-REPORT.md:30-33` lists phone calling, translation and offline account switching as outstanding.

## Code reading 6. Tests

**Unit (34 methods):** AccessTest 4 (permission parsing); AiVoiceTest 6 (payload, notices, labels); LeadImportTest 3 (CSV); NavigationRulesTest 1; OfflineSyncTest 8 (coalesce, rebase, overlay, compare/reapply); ReminderRulesTest 1; RulesTest 5 (phone, origin, validation); WorkflowValidationTest 3; WorkspaceBindingTest 3 (scope separation).

**Instrumented (24 methods):** AppLanguageTest 1; NavigationUiTest 9 (tabs, lead detail, offline create, permission matrix display, admin screens open, AI Voice gating, CSV dialog); StorageMigrationTest 4 (v1 to encrypted, reopen, 3 to 4, preferences); SyncQueueTest 10 (coalesce, reopen, discard, remove, lockout, voice cache, conflict resolve).

**Server tests of the Android contract:** `tests/main-android.test.mjs` (12), `tests/ai-voice-android.test.mjs` (2). They prove the API, not the app.

**Important behaviour with no test:** sync worker end to end (push, pull, delta, revoked, 5xx, backoff); save while busy (A1); edit after rejection (A4); custom-field and upload conflicts (A7, A9); recording matching and consent (A2); caller ID; recording retention on the phone; 2-to-3 migration; account switching through the ViewModel; Keystore loss; stage requirements in the UI; Team and Studio saves (A3); API errors and timeouts; reminders worker.

## Code reading 7. Not verified

Any runtime behaviour, build or test result; A13; per-brand recording file names; live Meta or AI providers; whether the web Team form has a fault like A3.
