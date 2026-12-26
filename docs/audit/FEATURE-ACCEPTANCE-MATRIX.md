# Feature acceptance matrix and score

26 December 2026, commit `db5e653`. Finding numbers are explained in [EXECUTIVE-AUDIT-REPORT.md](EXECUTIVE-AUDIT-REPORT.md).

"Run" means it was made to work in this audit. "Imitation" means a stand-in for the outside company.

| ID | Feature | Intended | Platforms | Source | Address | Stored in | Rights checked | Run | Automated | By hand | Live | Limits | Action | Status |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| F01 | Sign-in and sessions | Only staff enter; 12 h | Web, Android | server/accounts.mjs | POST /api/auth | accounts, sessions | Public | Yes | Pass | Yes | Not tested | 6-character passwords (S-04) | Stronger passwords | VERIFIED WORKING |
| F02 | Record limits: own, team, all | Staff see only their range | Web, Android | server/access.mjs | POST /api/crm | records | Server | Yes | Pass | Yes | - | Task gap S-01 | Fix S-01 | VERIFIED WORKING |
| F03 | Changing a member's access | Exactly the change asked | Web, Android | app/components/forms.jsx:1374; AdminScreens.kt:313 | POST /api/crm save | records | Owner only | Yes | None | Yes | - | Gives too much (S-03, A3) | Fix first | BROKEN |
| F04 | Own roles | Rights by role | Web, Android | server/access.mjs | POST /api/crm studio | records | Server | Yes | Pass | Yes | - | D14, D15 | Fix team range | PARTIALLY IMPLEMENTED |
| F05 | Leads | Add, edit, archive, notes | Web, Android | server/handler.mjs | POST /api/crm save | records | Server | Yes | Pass | Yes | - | Cannot be deleted | Erase action (S-17) | VERIFIED WORKING |
| F06 | Lead import | From CSV | Web, Android | app/crm-utils.mjs | POST /api/crm batch | records, import_jobs | Server | Yes | Pass | Opened | - | D8, D10 | Fix | PARTIALLY IMPLEMENTED |
| F07 | Duplicate protection | One lead per number | All | server/handler.mjs:583 | POST /api/crm | records | Server | Yes | Pass | Yes | - | WhatsApp makes doubles (D11) | Fix | PARTIALLY IMPLEMENTED |
| F08 | Pipeline board | Every lead under its stage | Web, Android | app/components/pages.jsx:214 | POST /api/crm load | records | Server | Yes | Default stages | Yes | - | D3 | Fix | BROKEN |
| F09 | Required fields by stage | Stage refused until filled | Web, Android | server/handler.mjs:616 | POST /api/crm save | records | Server | Yes | Pass | Yes | - | Android A5, A6 | Fix | PARTIALLY IMPLEMENTED |
| F10 | Tasks and follow-ups | Plan and finish work | Web, Android | server/handler.mjs | POST /api/crm save | records | Server | Yes | Pass | Yes | - | No recurring, no calendar | Owner decides | VERIFIED WORKING |
| F11 | Calls, recordings, reviews | Record and review with consent | Web, Android | server/voice.mjs | /api/voice | call_reviews, media | Server | Yes | Pass | Partly | No real phone | A2 | Fix A2, phone test | PARTIALLY IMPLEMENTED |
| F12 | Inbox and replies | WhatsApp, Instagram, Facebook | Web, Android | server/handler.mjs:782 | POST /api/crm sync, send | channels, records | Server | Imitation | Pass | Opened | No | Fetch by hand only | Try with own account | IMPLEMENTED BUT UNVERIFIED |
| F13 | Social posts | Plan and publish | Web, Android | server/handler.mjs:865 | POST /api/crm publish | records | Server | Imitation | Pass | Opened | No | No timed publishing | Owner decides | PARTIALLY IMPLEMENTED |
| F14 | Dashboard and reports | True figures | Web, Android | app/components/dashboard.jsx | POST /api/crm load | records | Server | Yes | Partly | Yes | - | Wrong with own stages (D3) | Fix | PARTIALLY IMPLEMENTED |
| F15 | Notices inside the app | Tell the right person | Web | server/automations.mjs:30 | POST /api/crm notifications | records | Server | Yes | Partly | Yes | - | D1, D12, A14 | Fix | PARTIALLY IMPLEMENTED |
| F16 | Automation rules | Do the set action once | All | server/automations.mjs | POST /api/crm | automation_runs | Owner sets | Yes | Partly | Yes | - | D1, D4, D5, D6 | Fix | BROKEN |
| F17 | Workflow boards | Own processes | Web, Android | server/studio.mjs | POST /api/crm studio | records | Server | Yes | Pass | Opened | - | No history | None | VERIFIED WORKING |
| F18 | Studio: name, colour, modules, fields | Change the CRM without code | Web, Android | app/components/config-studio-panel.jsx | POST /api/crm studio | records | Owner, server | Yes | Pass | Yes | - | D7, D8, D13 | Fix D7 | PARTIALLY IMPLEMENTED |
| F19 | Studio: second colour, contact details, own domain, module order, stage colour, stage roles, default period | Follow the setting | - | same | POST /api/crm studio | records | Owner | No effect | None | - | - | Saved only | Remove or connect | CONFIGURATION ONLY |
| F20 | Several pipelines | More than one board | - | same | - | saved | Owner | Only the first is read | None | - | - | - | Owner decides | NOT IMPLEMENTED |
| F21 | Backup file | Copy of the data | Web | server/handler.mjs:290 | POST /api/crm backup | - | Owner | Yes | Pass | Refused for staff | - | Incomplete (D17) | Fix | PARTIALLY IMPLEMENTED |
| F22 | Restore | Bring a backup back | - | - | - | - | - | - | - | - | - | None | Build and rehearse | NOT IMPLEMENTED |
| F23 | Android: offline work | Nothing lost | Android | Sync.kt, CrmState.kt | POST /api/crm android_sync | Phone and server | Server | Emulator | Pass | Yes | No phone | A1, A4, A7, A9, A10 | Fix A1 first | PARTIALLY IMPLEMENTED |
| F24 | Android: encrypted storage | Unreadable if copied | Android | Storage.kt | - | SQLCipher | Android key | Emulator | Pass | Yes | No phone | A11 | Phone test | VERIFIED WORKING |
| F25 | Android: dialler | Open the phone's dialler | Android | Phone.kt:17 | - | - | - | No | None | No | No phone | No SIM sound, by design | Phone test | IMPLEMENTED BUT UNVERIFIED |
| F26 | Android: caller name | Show the lead's name | Internal | CallerIdentification.kt | - | - | System role | No | None | No | No phone | A13, lint error | Phone test | IMPLEMENTED BUT UNVERIFIED |
| F27 | Android: push messages | Tell staff at once | - | - | - | - | - | - | - | - | - | None | Owner decides | NOT IMPLEMENTED |
| F28 | Agent Builder | Make and publish agents | Web | server/aivoice/index.mjs | POST /api/crm aivoice | voice_* tables | Server | Yes | Pass | Opened | - | - | None | VERIFIED WORKING |
| F29 | Playground | Talk to the agent | Web | server/aivoice/sessions.mjs | /api/media/session | voice_sessions | One-time key | Yes | Pass | Yes | Local AI | Computer-made caller | People test | VERIFIED WORKING |
| F30 | Knowledge | Answer from documents | Web | server/aivoice/knowledge.mjs | POST /api/crm aivoice | voice_* tables | Server | Yes | Pass | 11 of 11 | Local AI | S-05 | Fix | VERIFIED WORKING |
| F31 | Local Kannada AI | No outside AI | Server | voice-engine/ | private | - | Key | Yes | Pass | Yes | Local AI | No native speakers | People test | VERIFIED WORKING |
| F32 | Local English and Hindi voices | Same | - | - | - | - | - | - | - | - | - | No model | Owner decides | NOT IMPLEMENTED |
| F33 | Truthful saving | Only what was meant | Server | server/aivoice/facts.mjs, evidence.mjs | - | voice facts | Database rule | Yes | Pass | Yes | Local AI | V-1 | Fix | PARTIALLY IMPLEMENTED |
| F34 | Outside AI providers | Optional choice | Server | server/aivoice/ai.mjs | POST /api/crm aivoice | voice_providers | Owner | Route only | Pass | False keys | No | - | Only if wanted | IMPLEMENTED BUT UNVERIFIED |
| F35 | Automatic calling | Start calls by itself | Server | server/aivoice/auto.mjs, calls.mjs | POST /api/crm aivoice | call tables | Server | Imitation | Pass | Opened | No | S-01, D1 | Fix, then one test call | SIMULATION ONLY |
| F36 | Campaigns and reminders | Call lists, appointments | Server | same | POST /api/crm aivoice | same | Server | Imitation | Pass | Opened | No | - | After the test call | SIMULATION ONLY |
| F37 | Exotel, Twilio, Asterisk, FreeSWITCH | Any provider, or none | Server | server/aivoice/telephony.mjs | provider addresses | voice_providers | Owner | Imitation | Pass | No | No | S-16 | Choose one | IMPLEMENTED BUT UNVERIFIED |
| F38 | Real AI call | A whole call without a person | - | same | - | - | Owner | Never | - | - | Never | Provider, number, address, legal check, approval | Section 3 of the plan | BLOCKED |
| F39 | Local AI manager | Start and heal | Windows | tools/voice-service.mjs | own port | - | Key | Yes | Pass | Yes | - | Kill test was earlier the same day; real restart not tried | Restart once | VERIFIED WORKING |
| F40 | Selling to other businesses | - | - | - | - | - | - | - | - | - | - | Outside the scope | None | NOT APPLICABLE |

**Count:** VERIFIED WORKING 11, BROKEN 3, PARTIALLY IMPLEMENTED 12, IMPLEMENTED BUT UNVERIFIED 5, CONFIGURATION ONLY 1, NOT IMPLEMENTED 4, SIMULATION ONLY 2, BLOCKED 1, NOT APPLICABLE 1.

A feature marked VERIFIED WORKING can still have the limits listed beside it.

# Score

These are **evidence-based estimates by the auditor, not a certificate.** 99 checks. Every check in an area counts the same. The checks and their marks were set by one auditor in one pass, so another auditor could differ by several points.

- **Built:** how much of the function exists and is correct in the code.
- **Proved:** how much was shown to work. An imitation server, reading alone, or a computer-made voice never earns full marks. Blocked and untested items stay in the total.
- Only selling to other businesses was left out as not applicable. No weight was changed.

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

## By subsystem

| Subsystem | Built | Proved | Checks |
|---|---:|---:|---:|
| Core CRM | 74% | 65% | 10 |
| Web application | 82% | 77% | 6 |
| Android application | 67% | 51% | 13 |
| Configuration Studio | 60% | 55% | 10 |
| Employee access control | 66% | 64% | 7 |
| Local AI voice processing | 78% | 58% | 11 |
| Kannada conversation quality | 78% | 55% | 8 |
| Agent Builder | 93% | 73% | 4 |
| Knowledge retrieval | 77% | 70% | 3 |
| Autonomous calling engine | 83% | 44% | 10 |
| Automation worker | 70% | 44% | 7 |
| Security | 63% | 59% | 10 |
| Production readiness | 59% | 36% | 10 |

Some checks count in more than one subsystem, so these figures do not add up to the total.

## All checks

### Core CRM and business workflows (weight 15)

| No. | Acceptance check | Built | Proved | Evidence |
|---|---|---:|---:|---|
| CRM-1 | Leads: create, edit, notes, archive, duplicate number refused | 100% | 100% | Done by clicking; checked in the database after reload |
| CRM-2 | Import, export and duplicates from every channel | 60% | 60% | Owner import works; own-record staff refused (D10); WhatsApp makes duplicates (D11) |
| CRM-3 | Custom fields and required fields enforced by the server | 80% | 80% | Enforced; removing a field erases values (D7), new field blocks old leads (D8) |
| CRM-4 | Pipeline follows the configured stages | 50% | 50% | Correct only with default stages (D3); one pipeline only |
| CRM-5 | Tasks, follow-ups, reminders | 80% | 70% | Create, complete and overdue work; no recurring tasks or calendar |
| CRM-6 | Calls, recordings and reviews | 90% | 70% | Automated tests; no real recording from a phone |
| CRM-7 | Inbox and sending by WhatsApp, Instagram, Facebook | 70% | 30% | Imitation Meta server only |
| CRM-8 | Dashboard and reports show true figures | 70% | 70% | Correct with default stages; wrong with others (D3) |
| CRM-9 | Notifications | 50% | 40% | False stage alerts (D1); none for reassignment or tasks (D12) |
| CRM-10 | Workflow boards and records | 90% | 80% | Automated tests and probes |

### Web functionality and usability (weight 8)

| No. | Acceptance check | Built | Proved | Evidence |
|---|---|---:|---:|---|
| WEB-1 | All 13 pages open without errors | 100% | 100% | Opened one by one |
| WEB-2 | Forms and dialogs work and keep data after reload | 90% | 90% | Main dialogs used; import and AI dialogs only opened |
| WEB-3 | Phone width, light and dark theme | 100% | 90% | 375-pixel width and both themes |
| WEB-4 | Loading, empty and error states | 70% | 70% | Good in general; one bad rule replaces the whole app with an error (D4) |
| WEB-5 | Accessibility | 70% | 60% | Some unnamed buttons and fields (W-1); no screen-reader test |
| WEB-6 | Buttons shown match the person's rights | 60% | 50% | Server refuses, but buttons remain (D18, D26) |

### Native Android and offline (weight 12)

| No. | Acceptance check | Built | Proved | Evidence |
|---|---|---:|---:|---|
| AND-1 | Both versions build and pass unit tests | 90% | 90% | 34 of 34 each; internal lint has 1 error (O-4) |
| AND-2 | Sign-in, session end, lockout | 100% | 90% | Emulator, including a revoked session |
| AND-3 | Offline reading and adding, once only after reconnecting | 100% | 90% | Emulator: note survived a forced stop, one copy on the server |
| AND-4 | No saved work is lost | 60% | 60% | One of three notes lost while the server hung (A1) |
| AND-5 | Conflicts | 60% | 40% | 10 device tests; custom fields and uploads fail in code (A7, A9) |
| AND-6 | Permissions respected | 80% | 60% | Server enforces; team editing overwrites access (A3) |
| AND-7 | Encrypted storage and key | 100% | 90% | File is not readable as SQLite; 4 storage tests |
| AND-8 | Configured modules, fields and stages | 60% | 30% | Read in code; several gaps (A5, A6, A12, A20) |
| AND-9 | Calls, caller name, recording import | 60% | 20% | Needs a physical phone; wrong recording possible (A2) |
| AND-10 | Reminders and notifications | 40% | 20% | About every 15 minutes; no push (A14) |
| AND-11 | AI Voice screens | 60% | 30% | Navigation and data tests only |
| AND-12 | Dark theme and languages | 30% | 20% | No dark theme; 9 translated words |
| AND-13 | Signed version ready to hand out | 30% | 20% | Unsigned test release builds; no signing key (O-3) |

### Authentication and employee permissions (weight 8)

| No. | Acceptance check | Built | Proved | Evidence |
|---|---|---:|---:|---|
| ACC-1 | Sign-in, sessions, invitations, logout | 100% | 100% | Probes and clicking |
| ACC-2 | Own, team and all-record limits | 90% | 90% | 109 probes; one gap for tasks (S-01) |
| ACC-3 | Module rights: read, create, edit, delete, export | 80% | 80% | Enforced; AI summary and team figures leak (S-02, S-07) |
| ACC-4 | Changing one person's access gives only that change | 40% | 40% | Gives much more (S-03, A3) |
| ACC-5 | Roles made by the owner | 70% | 60% | Work; Team range and publishing do not (D14, D15) |
| ACC-6 | Password strength and guessing limits | 50% | 50% | 6 characters allowed (S-04) |
| ACC-7 | Sign-ins and access changes recorded | 30% | 30% | Not usefully recorded (S-06) |

### Configuration Studio (weight 7)

| No. | Acceptance check | Built | Proved | Evidence |
|---|---|---:|---:|---|
| STU-1 | Name, tagline, colours, logo | 70% | 70% | Name, tagline, main colour work; second colour unused; web logo blocked (D13) |
| STU-2 | Switching and renaming modules | 80% | 80% | Hidden and refused by the server; not for pipeline, reports, AI |
| STU-3 | Custom fields | 80% | 80% | Created, required, enforced, kept after reload |
| STU-4 | Stages | 40% | 40% | Saved and enforced, but missing from the board (D3) |
| STU-5 | Roles | 70% | 70% | Enforced |
| STU-6 | Dashboard widgets | 60% | 50% | On and off works; roles and default period unused |
| STU-7 | Automation rules | 40% | 40% | D1, D4, D5, D6 |
| STU-8 | Notification and security switches | 40% | 40% | New-task and follow-up alerts, and the recording-consent switch, have no effect |
| STU-9 | Import, export and presets | 60% | 50% | Workflows dropped (D16); presets erase values (D7) |
| STU-10 | Android follows the settings | 60% | 30% | By reading, plus one screen test |

### Independent local AI voice engine (weight 15)

| No. | Acceptance check | Built | Proved | Evidence |
|---|---|---:|---:|---|
| AI-1 | Conversation with outside connections blocked | 100% | 90% | Eight-turn conversation; computer-made caller |
| AI-2 | Kannada recognition | 100% | 70% | 3.3% wrong characters on 30 human clips, measured earlier the same day |
| AI-3 | English and Hindi recognition | 50% | 40% | English slow; Hindi 61% wrong words |
| AI-4 | Language model answers from the facts | 70% | 60% | Correct hours and place; unsafe wording once (V-2) |
| AI-5 | Kannada voice, male and female | 100% | 70% | Runs locally; no native listener |
| AI-6 | English and Hindi voices | 0% | 0% | None installed |
| AI-7 | Two-way sound and interruption | 100% | 70% | Stopped in 337 ms; one measurement |
| AI-8 | Reply time | 70% | 50% | Middle value 1.4 to 2.2 s on battery |
| AI-9 | Several conversations at once | 80% | 60% | Three, no errors, 2.9 to 4.1 s |
| AI-10 | Starts, heals and limits itself | 90% | 70% | Back 33 s after being killed; no real restart tried |
| AI-11 | Changing provider changes the route | 100% | 60% | Checked with false keys and blocked addresses |
| AI-12 | Accepted by native Kannada speakers | 50% | 0% | Test screen exists; nobody has done it |

### Agent Builder, knowledge and CRM integration (weight 8)

| No. | Acceptance check | Built | Proved | Evidence |
|---|---|---:|---:|---|
| AGT-1 | Create, publish, version, restore agents | 100% | 70% | Automated tests |
| AGT-2 | Playground | 100% | 70% | Real local conversations |
| AGT-3 | Finds the right document, also Kannada to English | 100% | 90% | 11 of 11 questions today |
| AGT-4 | Documents are read safely | 60% | 60% | A crafted file freezes the server (S-05) |
| AGT-5 | Never invents or agrees to prices and discounts | 70% | 60% | Price question right; discount answered with "Certainly" once in four (V-2) |
| AGT-6 | Saves only true details | 60% | 60% | Correct for normal requests; wrong in 4 of 4 odd ones (V-1) |
| AGT-7 | Tasks and callbacks match what was promised | 70% | 60% | Callback right; "I will tell the team" not recorded (V-3) |
| AGT-8 | Stops contact when asked | 100% | 90% | Obeyed at once and recorded |

### Autonomous calling and telephony (weight 12)

| No. | Acceptance check | Built | Proved | Evidence |
|---|---|---:|---:|---|
| CAL-1 | Triggers: new lead, follow-up, callback, missed call, rule | 90% | 50% | Tests with imitation providers |
| CAL-2 | Queue, retries, hours, no double calls | 100% | 60% | Same |
| CAL-3 | Consent, do-not-call, limits, emergency stop | 100% | 60% | Same, real rules |
| CAL-4 | Campaigns and appointment reminders | 90% | 50% | Same |
| CAL-5 | Provider connections | 80% | 30% | Exotel, Twilio, Asterisk, FreeSWITCH: imitation only |
| CAL-6 | Telephone sound in both directions | 70% | 20% | Imitation stream only |
| CAL-7 | Incoming calls | 80% | 30% | Imitation only |
| CAL-8 | A real call started and completed by itself | 60% | 0% | Never made; not authorised |
| CAL-9 | Only permitted staff can cause calls | 60% | 60% | Task path avoids the right (S-01) |
| CAL-10 | Works with every provider off; no paid fallback | 100% | 80% | Playground used without telephone provider or outside AI |

### Business automation and external integrations (weight 5)

| No. | Acceptance check | Built | Proved | Evidence |
|---|---|---:|---:|---|
| AUT-1 | Rules run correctly | 50% | 50% | D1, D4, D5, D6 |
| AUT-2 | Failures are shown and can be repeated | 10% | 10% | No retry in CRM rules |
| AUT-3 | WhatsApp and Meta messages | 70% | 30% | Imitation only |
| AUT-4 | Website and Meta lead sources | 90% | 40% | Signed messages, tests only |
| AUT-5 | Social publishing | 60% | 30% | By hand, imitation; no timed publishing |
| AUT-6 | AI summaries and drafts | 80% | 40% | Work without a provider from a template |

### Security, privacy and reliability (weight 7)

| No. | Acceptance check | Built | Proved | Evidence |
|---|---|---:|---:|---|
| SEC-1 | Server refuses what a person may not do | 90% | 90% | 109 probes |
| SEC-2 | Keys and passwords protected | 100% | 90% | Probes; 21 commits searched |
| SEC-3 | Outside messages and addresses checked | 80% | 70% | Twilio, website, WhatsApp signed; others by secret address (S-16) |
| SEC-4 | Injection and unsafe files refused | 100% | 90% | Probes |
| SEC-5 | One person or file cannot stop the service | 40% | 40% | S-05, S-12, D4 |
| SEC-6 | Public site headers | 30% | 30% | Only HTTPS header present (O-1) |
| SEC-7 | Security events recorded | 30% | 30% | S-06 |
| SEC-8 | Customer data can be erased; retention | 40% | 30% | Call reviews only (S-17) |
| SEC-9 | Backup and restore | 30% | 30% | No restore; incomplete (D17) |
| SEC-10 | Known faults in packages | 90% | 90% | 0 in 108 Node packages; 1 notice in 72 Python packages |

### Deployment and operational readiness (weight 3)

| No. | Acceptance check | Built | Proved | Evidence |
|---|---|---:|---:|---|
| OPS-1 | Repeatable build | 100% | 100% | Output identical to the stored files |
| OPS-2 | Database changes | 100% | 70% | 14 applied to an empty test database; the last one not yet live |
| OPS-3 | Always-on server setup | 80% | 30% | Files and guide exist; not installed anywhere |
| OPS-4 | Live site is the present version | 60% | 60% | Live equals the pushed version, one commit behind |
| OPS-5 | Background work running all the time | 50% | 30% | Not on the present host (O-2) |
| OPS-6 | Watching and alarms | 30% | 20% | Status screen only |
| OPS-7 | Android release process | 30% | 20% | No key; Java setting broken on this computer |
