# Acceptance report: AI Voice

Date: 25 December 2026. Branch `feature/ai-voice-integration`, on top of checkpoint `a6c28c3`.

**No real call has ever been made with this module. It is not ready for commercial calling.** Every provider result below comes from mocks. All data was fictional.

## Status by feature

- **Verified**: works in automated tests, and where noted in the browser or emulator, without outside services.
- **Needs a live test**: built and tested against mocks only.
- **Partial**: part is missing, as described.

| Feature | Status | Notes |
|---|---|---|
| One login, one database, one app | Verified | ChatGPT sign-in, D1 and R2 not used |
| Module off by default, CRM works without it | Verified | |
| Roles and permissions | Verified | 9 roles, 15 permissions, server-side; browser check with 3 roles |
| Separate client workspaces | Verified | Code, database keys and triggers |
| Agent builder, versions, drafts, publishing | Verified | Browser |
| Test conversation and simulated calls | Verified | Browser |
| 8 languages | Verified in simulation only | No language tested with real speech. Wording other than English needs a native speaker's review |
| Knowledge base: text, PDF, Word, web page | Verified | Web page import tested with mocks. Scanned PDFs are not read. Search matches words, not meaning |
| Campaigns: hours, limits, retries, pause, cancel, reports | Verified | Browser for simulation |
| Consent, do-not-call, cancel on opt-out | Verified | Browser |
| Lead updates, tasks, appointments, notifications | Verified | |
| Lead sources: manual, CSV, WhatsApp, Facebook, Instagram, signed webhook | Verified | |
| Meta Lead Ads and Google Ads lead forms | Partial | No direct connection. They need a connector that sends to the signed webhook |
| Recordings: private, consent, expiry, access log | Verified | 4 MB per file |
| Usage, limits, invoices, manual payments | Verified | No payment gateway |
| Provider switch-off, fallback, no double calls | Verified with mocks | |
| Exotel, Twilio, Plivo | Needs a live test | |
| Asterisk, SIP trunk | Needs a live test | Dial plan supplied, not run |
| FreeSWITCH | Partial | You must add a script that plays replies. No interruption |
| Android SIM | Verified as a device method | Never carries AI conversations |
| Live audio, interruption, reply times | Needs a live test | Real sockets, mocked speech |
| Speech and language services | Needs a live test | |
| White-label | Partial | Per workspace: name and accent colour. Logo, domain, pipeline and custom fields belong to the installation |
| Calendar connection for appointments | Not built | A person confirms each request; clashes are refused |
| Restoring from the backup file | Not built | Use PostgreSQL backups |
| One-click erasure of a person | Not built | Manual steps in SECURITY.md |
| Android AI Voice screens | Verified on an emulator | Android 16, synthetic data. Not on a physical phone. English only. Recording playback, Decline and Mark done not tried on the device |

## Automated tests

| Check | Result |
|---|---|
| Server and web, before this work | 42 of 42 passed |
| Server and web, now | 84 of 84 passed, including every earlier test |
| Upgrade of an existing database with data | Passed, in an isolated database |
| Web and server build | Passed |
| Android unit tests | 33 of 33 passed |
| Android emulator tests | 23 of 23 passed (one emulator, Android 16) |
| Android debug builds | Both passed |
| Android lint | 0 errors, 11 warnings |

Not run: signed release builds, a physical phone, load tests, and anything with a live provider. Locking between several database connections was reviewed but not stress-tested.

## What was checked in the browser

On an isolated demo server: every section opens; build, edit, test and publish an agent; add a document and check an answer; run a campaign; record consent and simulate a call from a lead; add, test and approve a provider; add a number and check routing; create and open a client workspace; Studio settings; invoice and payment; recording upload and playback; dark theme; phone width (seven sections); a client owner and a telecaller each see only what they should.

## Problems found and fixed on the way

- Browsers kept the old interface after an update until someone changed a version by hand. The build now does it.
- Studio dropdowns for theme, field type, stage colour, role scope and automations did not save, and labels were missing.
- An agent screen could blank the whole CRM in current Chrome. Fixed, and AI Voice faults are now contained.
- "Hand over to" and the agent's retry settings had no effect.
- Dark theme: the page background and several labels stayed in light colours across the whole CRM.
- The Android app kept showing "Synced" with no network.
- Self-hosted PBX: audio address, FreeSWITCH reply format, incoming calls and unanswered calls did not match how those systems work.

## Independent review

A second reviewer attacked the finished code and reproduced ten defects. All are fixed. Nine have a regression test; the log fix was checked by rerunning the reviewer's script.

1. A foreign time zone could move calls outside legal hours. Indian numbers now always follow Indian time.
2. A SIP trunk's spending limit was ignored.
3. Lowering a provider's price kept its approval, which weakened the limit. Any price change now needs approval.
4. Pausing a campaign did not stop calls already picked up.
5. Incoming calls on a trunk skipped its approval and limits.
6. Changing a PBX address could send the saved password to the new server. It must now be entered again.
7. The Priority Voice import could create invoices and consents without those permissions. Only the owner or a Business Owner can import, and repeating an import is safe.
8. Web page import could read the operator's internal servers.
9. A late form could undo a customer's withdrawal of consent.
10. Private webhook addresses appeared in error logs.

It found no way for one workspace to read or change another's data.

## Blockers before the first real call

1. Provider account with approved numbers. For Exotel, also Voicebot streaming.
2. Speech recognition and speech output that work well in your languages, chosen and tested.
3. A dedicated HTTPS server. The serverless deployment cannot carry calls.
4. DLT registration and operator notice, confirmed by the operator or a lawyer.
5. Contracts and a privacy notice covering whoever hears or stores the calls.
6. The owner's spending limits and approval inside the CRM.
7. A supervised first test to a phone you own ([steps](PROVIDERS.md#steps-for-any-provider)).
