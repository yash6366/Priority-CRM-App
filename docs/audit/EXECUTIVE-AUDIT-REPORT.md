# Executive audit report

26 December 2026, commit `db5e653` on `main`. Independent check of the code and the running programs. No application code, live data or paid service was touched.

## In short

- **72% is built. 57% is proved to work.**
- The CRM is real and usable by a small team with care. Nine serious faults should be fixed first.
- The Kannada AI truly runs on your own computer, with no outside AI.
- The AI has never made a real call, and no native speaker has accepted it. It should not call customers yet.

| Area | Weight | Built | Proved | Built points | Proved points |
|---|---:|---:|---:|---:|---:|
| Core CRM and business workflows | 15 | 74% | 65% | 11.1 | 9.8 |
| Web functionality and usability | 8 | 82% | 77% | 6.5 | 6.1 |
| Native Android and offline | 12 | 67% | 51% | 8.0 | 6.1 |
| Authentication and employee permissions | 8 | 66% | 64% | 5.3 | 5.1 |
| Configuration Studio | 7 | 60% | 55% | 4.2 | 3.9 |
| Independent local AI voice engine | 15 | 76% | 53% | 11.4 | 8.0 |
| Agent Builder, knowledge and CRM integration | 8 | 83% | 70% | 6.6 | 5.6 |
| Autonomous calling and telephony | 12 | 83% | 44% | 10.0 | 5.3 |
| Business automation and external integrations | 5 | 60% | 33% | 3.0 | 1.7 |
| Security, privacy and reliability | 7 | 63% | 59% | 4.4 | 4.1 |
| Deployment and operational readiness | 3 | 64% | 47% | 1.9 | 1.4 |
| **Total** | **100** | | | **72.4** | **57.1** |

These are the auditor's evidence-based estimates, not a certificate. All 99 checks are in [FEATURE-ACCEPTANCE-MATRIX.md](FEATURE-ACCEPTANCE-MATRIX.md).

## Findings

**P0, stop everything: none found.** P1: 9. P2: 35. P3: 43.

### P1

**Update, later on 26 December 2026: all nine are corrected in the working copy, each with a test. Nothing is live yet.** The table below and the percentages above describe commit `db5e653`, before the corrections.

| ID | How it was checked after the correction | Still to be checked by hand |
|---|---|---|
| S-03 / D2 | `tests/access-rules-stages.test.mjs`; clicked: one box changed one right | Members edited with the old form may have full rights stored. Open each one in Team |
| D4 | Same file; a rule naming nobody is refused, and an old one no longer blocks loading | None |
| D3 | Same file and `WorkspaceTest.kt`; board, dashboard and reports seen with a school pipeline | The Android screens with your own stages |
| D1 | Same file | None |
| A1 | `SyncQueueTest.kt` on an emulator; ten notes and an edit during a slowed sync with a local server all arrived once | A slow mobile network |
| A2 | `WorkspaceTest.kt`, rules only | Physical phones; file names differ by maker |
| A3 | `WorkspaceTest.kt`, rules only | Rename a member on a phone and compare their rights |
| V-1 | `tests/voice-odd-requests.test.mjs`; two spoken conversations with the local AI | 20 odd requests by a person |
| V-2 | Same file; two spoken conversations with the local AI | Native speakers, in several wordings |

| ID | What happens | Evidence and how to repeat | Where | Impact | Correction | Check by hand |
|---|---|---|---|---|---|---|
| S-03 / D2 | Changing one access box gives an employee everything else, including delete and export | Clicked: unticked one box; only that module was saved, and missing ones mean full rights | `app/components/forms.jsx:1374-1387`, `server/access.mjs:26`; save | The whole customer list can leave with one employee | Start from the real rights, save all of them | Look at every member who has own settings |
| D4 | A rule aimed at an e-mail address locks everyone out | Done: `start` and `load` gave an error and the web app showed only that | `server/automations.mjs:73`; load, start, android_sync | Nobody can work, and the owner cannot undo it | Check the target; never let a rule fail loading | Look for such a rule before using rules |
| D3 | Leads in your own stages vanish from the board and reports | Done: header said 8, two leads were in no column | `app/components/pages.jsx:214`, `dashboard.jsx:280,318`, `server/handler.mjs:605` | Forgotten customers, wrong sales figures | Read stages from the settings | Try each preset |
| D1 | Every edit counts as a stage change | Done: changing the city created a task | `server/handler.mjs:702` | False tasks and notices; possibly many AI-call tasks | Compare old and new stage | None |
| A1 | Android can lose a note or call saved while it is busy | Emulator: three notes while the server hung, two arrived | `CrmState.kt:140-146, 227-233` | Lost customer history without warning | Store first, then sync | Slow mobile network |
| A2 | The recording of another call can be attached to a customer | Read in the code; needs the internal version, automatic import and an earlier consent | `AutoCallCapture.kt:70-101`, `Phone.kt:59` | Privacy breach | Match number and time, or ask | Physical phones |
| A3 | Editing a member on Android rewrites their rights | Read in the code | `AdminScreens.kt:313, 325` | Rights gained or lost by accident | Send access only when edited | Compare before and after |
| V-1 | Odd requests are saved as confirmed needs, such as the service "Delete" | Four of four such conversations | `server/aivoice/facts.mjs:178-184` | Wrong leads and follow-ups | Accept only services from the business list | 20 odd requests by a person |
| V-2 | The AI began with "Certainly" when told to confirm a 50% discount | Once in four tries | `server/aivoice/live.mjs`, language model | A customer may claim it was agreed | Fixed answer for discounts | Native speakers |

### P2 and P3

| Group | P2 | P3 | Full details |
|---|---|---|---|
| Security | S-01, S-02 (includes D9), S-04, S-05, S-06 | S-07 to S-10, S-12 to S-18 | [Security](SECURITY-AND-PRIVACY-AUDIT.md) |
| CRM and Studio | D5 to D8, D10 to D18 | D19 to D26 | [Codebase](FULL-CODEBASE-AUDIT.md) |
| Android | A4 to A14 | A15 to A32 | [Android](ANDROID-APPLICATION-AUDIT.md) |
| Voice | V-3, V-4, V-5 | V-6 | [Voice](VOICE-ENGINE-AUDIT.md) |
| Web | | W-1 | [Web](WEB-APPLICATION-AUDIT.md) |
| Operation | O-1 no protective headers on the live page; O-2 no timer or live voice on the present host; O-3 no Android signing key | O-4 lint error; O-5 pillow notice; O-6 old folder with failing tests; O-7 broken Java setting | [Readiness](PRODUCTION-READINESS-REPORT.md) |

S-11 is the same fault as D1.

## Which parts were checked how

- **Used directly:** web, CRM, access, Studio, Android emulator, local AI conversations.
- **With imitation servers only:** telephone, WhatsApp, Instagram, Facebook, outside AI.
- **Read only:** much of Android's calling, caller name and recording code.
- **Not checked:** physical phone, real call, native speakers, live database, computer restart, long running.

## Reports

[Architecture](APPLICATION-ARCHITECTURE.md) · [Features and score](FEATURE-ACCEPTANCE-MATRIX.md) · [Codebase](FULL-CODEBASE-AUDIT.md) · [Web](WEB-APPLICATION-AUDIT.md) · [Android](ANDROID-APPLICATION-AUDIT.md) · [Voice](VOICE-ENGINE-AUDIT.md) · [AI independence](AI-INDEPENDENCE-REPORT.md) · [Automatic calling](AUTOMATIC-CALLING-AUDIT.md) · [Security](SECURITY-AND-PRIVACY-AUDIT.md) · [Performance](PERFORMANCE-REPORT.md) · [Tests](TEST-VERIFICATION-REPORT.md) · [Readiness](PRODUCTION-READINESS-REPORT.md) · [Remaining work](REMAINING-DEVELOPMENT-PLAN.md)
