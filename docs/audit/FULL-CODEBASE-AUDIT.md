# Full codebase audit

26 December 2026, commit `db5e653` on `main`, Windows 11 laptop. Fictional data only. No application code was changed. See [APPLICATION-ARCHITECTURE.md](APPLICATION-ARCHITECTURE.md) for the structure and [WEB-APPLICATION-AUDIT.md](WEB-APPLICATION-AUDIT.md) for the screens.

| Part | Tracked files | Lines of code |
|---|---:|---:|
| Web app `app/` | 35 | 13,336 |
| Server `server/` (voice part 6,627) | 39 | 9,995 |
| Android | 65 | 5,741 |
| Voice engine | 20 | 1,493 |
| Tests | 25 | 3,913 |
| Tools | 6 | 739 |
| Old `Priority-Voice/` | 14 | 899 |

318 tracked files, 21 commits.

## Main conclusions

- One application, one server, one database. No second CRM is hidden inside.
- **Old code:** `Priority-Voice/` is an earlier app that nothing uses. Its two tests fail because a database file is missing (O-6, P3).
- **Unused:** the `@neon/env` package, `hello.ts`, and several exports, listed below.
- **Fixed values that should follow the settings:** stage names on the web, server and Android (D3, A12).
- **Documents that say more than the code does:** `ADMIN-GUIDE.md`, `FEATURE-ACCEPTANCE-MATRIX.md`, `ANDROID-QA.md`. `DEPLOYMENT-AND-INSTALLATION.md` lists database changes only up to 0010; there are now 14, ending at 0013.

## Confirmed by clicking or by running

- **D1:** with a stage rule on, changing only the city of a lead created a task.
- **D2:** see S-03 in the security report. The wrong rights were saved from the real form.
- **D3:** the board header said 8 leads while two of them were in no column.
- **D4:** a rule aimed at an e-mail address made `start` and `load` fail, and the whole web app showed only an error: [screen](screenshots/web-locked-out-by-rule.jpg). An owner cannot undo this in the app.

The rest comes from reading the code and from small programs run against a temporary database.


Commit db5e653 (tree also has an edited .claude/launch.json; an untracked android/.kotlin/ was present earlier and is gone now; neither made by this audit). No repo file changed. In-memory PGlite only, no live site, no real provider.

**Evidence.** Probes in a temporary audit folder: `p1.mjs` (A–Q: `node p1.mjs A,B`), `p2.mjs`–`p6.mjs`, `ssr.jsx` + `build.mjs` (web Dashboard and Leads board rendered to text). "p1-B" = probe B in p1.mjs. "read" = traced by reading only.
Existing suites run once: acceptance, access, studio-ai, retention, main-android, local-ai = **40 pass, 0 fail**. The other suites were not run here.
**Android was read, not run**: every Android statement below is by reading.

## Detail 1. Settings table

Stored in: `SC` = record `priority_studio_config`; `BP` = record `priority_business_profile`. Only the owner can save either (tests/acceptance, tests/access).

| Setting | Stored | Web | Server | Android | Enforced by server? | Verdict / proof |
|---|---|---|---|---|---|---|
| Company name (Studio) | SC.branding | Browser title, login | /api/branding | read | n/a | PARTIAL: sidebar/Team/workflows use the Business profile name instead |
| App name, login tagline | SC | yes | /api/branding | app name | n/a | REAL EFFECT (p1-L for endpoint; web read) |
| Primary colour (accent) | SC | yes | echoed | yes | n/a | REAL EFFECT (read) |
| Secondary colour | SC | none | only echoed | none | no | SAVED BUT NOT USED |
| Logo URL / favicon URL | SC | yes | echoed | - | n/a | PARTIAL: https:// addresses blocked by the site's own CSP (D13) |
| Contact email / phone / address | SC | none | none | none | no | SAVED BUT NOT USED |
| Custom domain | SC | none | none | none | no | SAVED BUT NOT USED |
| Default theme | SC | login only (`app/auth.jsx:68`) | echoed | none | n/a | PARTIAL: app reads localStorage or "light" (`app/crm-app.jsx:160`) |
| Industry | SC | badge only | none | badge | no | SAVED BUT NOT USED (label) |
| Module on/off: leads, tasks, calls, inbox, social, workflows | SC.modules | nav | `gate.can` | yes | YES | REAL EFFECT (tests/acceptance, studio-ai; p1-Q direct task save 400). Automations still create hidden tasks with Tasks off (p1-Q) |
| Module on/off: aivoice | SC | nav | yes | yes | YES | REAL EFFECT (server/aivoice/index.mjs guard; read) |
| Module on/off: pipeline, reports, ai | SC | hides nav | none | hides | NO | WEB/ANDROID UI ONLY: AI still answers 200 with ai+reports off (p1-I) |
| Module dependencies | SC | yes | normalised on save | yes | YES | REAL EFFECT (tests/studio-ai) |
| Module label | SC | nav only | none | some tabs | n/a | PARTIAL (page titles unchanged) |
| Module order | SC | none | none | none | no | SAVED BUT NOT USED |
| Custom field label/type/required/options | SC.leadFields | form | `validateCustomFields` | form | YES | REAL EFFECT (12 types: tests/acceptance). File = plain text box; Date/DateTime not format-checked; MultiSelect = comma text (read) |
| Custom field placeholder | SC | shown | - | - | n/a | WEB ONLY; no UI to set it |
| Custom field pattern, section | SC | none | none | none | no | SAVED BUT NOT USED |
| Stage names (pipeline 0) | SC.pipelines | lead edit form ONLY | required-field check, AI voice | list, pipeline, filters | NO (any stage text accepted, p1-F) | PARTIAL: web board/filter/reports use a fixed list (D3) |
| Stage required fields | SC | typed as raw keys | yes | yes | YES | REAL EFFECT (tests/studio-ai); bypassed by automations (p1-C) |
| Stage colour | SC | Studio list only | none | none | no | SAVED BUT NOT USED |
| Stage allowedRoles | SC | none | none | none | no | SAVED BUT NOT USED (no UI) |
| Second and later pipelines | SC | none | none | none | no | SAVED BUT NOT USED; only `pipelines[0]` is read, no UI to add |
| Role: module permissions | SC.roles | yes | `server/access.mjs` | yes | YES | REAL EFFECT (tests/acceptance). `export` flag matters only for leads (tasks export refused outright, p2) |
| Role scope own / all | SC | yes | yes | yes | YES | REAL EFFECT (tests/access) |
| Role scope team | SC | yes | acts as own | yes | - | PARTIAL: no team name on a role, so no effect (p1-H) |
| Member access (scope, team, modules) | member.access | editor | yes | editor | YES | REAL EFFECT, but the editor escalates (D2) |
| Dashboard widget on/off | SC.dashboard | yes | n/a | yes | n/a | PARTIAL: rendered with sales_performance + employee_activity off, KPI row still shows (ssr); employee_activity does nothing on web |
| Widget order | SC | panels only, KPI row fixed | n/a | sorts by `order`; its up/down buttons do not change `order` | n/a | PARTIAL (read) |
| Widget roles | SC | none | none | none | no | SAVED BUT NOT USED |
| Dashboard default period | SC | none (fixed 14 days, `crm-app.jsx:124`) | none | none | no | SAVED BUT NOT USED |
| Notify: leadAssigned | SC.notifications | in-app | creation only | in-app | YES | PARTIAL: works on create and turns off (p1-D); not on reassignment, import or inbox sync |
| Notify: stageChanged | SC | in-app | yes, misfires | in-app | YES | BROKEN (D1) |
| Notify: taskAssigned | SC | none | none | none | no | SAVED BUT NOT USED (p1-D: no notification) |
| Notify: followupDue | SC | none | none | none (own local switch) | no | SAVED BUT NOT USED |
| Automation rules | SC.automations | builder has no target/conditions | `server/automations.mjs` | fuller builder | YES | PARTIAL (D4, D5, D6) |
| Data retention (days) | SC.security | - | daily sweep | local recordings | YES | REAL EFFECT for call reviews and their audio only (tests/retention); label implies all data |
| Require recording consent | SC.security | none | none; consent is always required | none | - | SAVED BUT NOT USED; switching it off still refuses (p1-K). Safe direction |
| Business profile: name, services, owner name | BP | yes | yes | yes | validated | REAL EFFECT (read; setup covered by tests) |
| Business profile: colour | BP | overridden by Studio accent | - | same | n/a | SAVED, effectively unused in the shell; only seeds a blank workflow's colour |
| Preset `services` lists | code | none | none | none | no | NOT USED when a preset is applied |
| client.json starter business/workflows | file | - | first setup only | - | YES | REAL EFFECT at first setup (read) |
| Config export | - | yes | config_export | yes | owner | REAL EFFECT (tests/studio-ai) |
| Config import | - | yes | Studio config only | yes | owner | PARTIAL: bundled workflows and profile ignored (p1-J) |
| Backup | - | yes | records + AI voice tables | - | owner | PARTIAL: no restore, no transcripts/recordings (p1-K) |
| Channel credentials | channels (sealed) | yes | yes | yes | YES | Works against mocked Meta (tests/main-android). Real Meta not tested |
| AI Voice workspace settings, permissions | voice_* tables | admin.jsx | consumed in server/aivoice | partly | YES | Consumers found by reading; not probed here (voice auditor's area) |

**Not consumed at all:** secondaryColor, contactEmail, contactPhone, contactAddress, customDomain, industry (badge only), module order, leadFields.pattern, leadFields.section, stage colour, stage allowedRoles, pipelines beyond the first, widget roles, dashboard.defaultPeriod, notifications.taskAssigned, notifications.followupDue, security.requireRecordingConsent, preset services.

## Detail 2. Feature table

All go through `POST /api/crm` (`server/handler.mjs`) and table `records` unless noted. Permission check = `gate` in `server/access.mjs`.

| Feature | Web file / op / table | Status | Evidence |
|---|---|---|---|
| Dashboard figures | dashboard.jsx; computed in browser from loaded records | VERIFIED WORKING with default stages; BROKEN with any preset | ssr: 4 leads, 25%, ₹5,000 correct for synthetic data; education preset: 0% and ₹0 with one Enrolled ₹7,000. Nothing hardcoded or sampled |
| Date filter | dashboard, 7/14/30 days by lead created date | PARTIALLY IMPLEMENTED | a deal won now on a 20-day-old lead is excluded (ssr); no custom range |
| Employee filter | leads list only | PARTIALLY IMPLEMENTED | none on dashboard/reports |
| Lead create / edit | forms.jsx; save | VERIFIED WORKING | main-android, access tests |
| Assign / reassign | save (owner) | PARTIALLY IMPLEMENTED | saved; new owner not told (p1-D) |
| Lead CSV import | forms.jsx Import; batch; import_jobs | PARTIALLY IMPLEMENTED | owner works (p1-N); own-scope staff refused (p6); no custom fields |
| Lead export | crm-app.jsx; export | VERIFIED WORKING | tests/access; custom fields missing from CSV (read) |
| Duplicates | save/batch by normalised phone | PARTIALLY IMPLEMENTED | manual and import blocked (p1-N); email not checked (p1-N); WhatsApp sync creates duplicates (p1-O) |
| Custom fields | save | VERIFIED WORKING for validation | tests/acceptance; data loss D7 |
| Notes | save note | VERIFIED WORKING | p1-N; cannot be deleted |
| Stage history | save | VERIFIED WORKING | tests/studio-ai; skipped by automations (p1-C) |
| Archive | save archived | VERIFIED WORKING | p1-N. Leads can never be deleted (p1-N) |
| Opt-out blocks sending | send | VERIFIED WORKING (mock Meta) | tests/main-android |
| Pipeline board | pages.jsx | BROKEN with custom stages | ssr |
| Multiple pipelines | - | NOT IMPLEMENTED | only the first is read |
| Stage mandatory fields | save | VERIFIED WORKING | tests/studio-ai |
| Conversion | dashboard | PARTIALLY IMPLEMENTED | literal "Won" only; `wonAt` written, never read |
| Tasks: assign, schedule, overdue view | pages.jsx; save/remove | VERIFIED WORKING for save, complete, delete rights (p1-N, p2) | tabs/overdue view by reading |
| Task reminders | web badge; Android local notifications | IMPLEMENTED BUT UNVERIFIED | read |
| Recurring tasks | - | NOT IMPLEMENTED | `repeat` dropped (p1-N) |
| Calendar | - | NOT IMPLEMENTED | no component |
| Manual calls | save call | VERIFIED WORKING | p2; cannot be edited afterwards, by design |
| Recordings and reviews | voice.jsx; /api/voice; call_reviews, media | VERIFIED WORKING | main-android, access, retention tests |
| Inbox: WhatsApp / Instagram / Facebook | sync, send; channels, actions | PARTIALLY IMPLEMENTED | send with mock (test); manual sync only; duplicate leads. Real Meta untested |
| Publishing | publish; actions | VERIFIED WORKING (mock Facebook) | tests/main-android; Instagram publish not probed |
| Scheduled publishing | - | NOT IMPLEMENTED | past-due post stays unpublished (p2); UI says it is a reminder |
| Workflow boards and items | studio.jsx; studio | VERIFIED WORKING | stage check, archive right (p2), access tests. Items keep no stage history (p2) |
| Workflow templates | app/workflows.mjs | VERIFIED WORKING (18 JSON files equal the built-in presets) | JSON files are for manual import only |
| Automation triggers/actions | automations.mjs; automation_runs | PARTIALLY IMPLEMENTED | tests/studio-ai for the basic path; D1, D4–D6 |
| Automation duplicate prevention | dedupe_key | VERIFIED WORKING per revision | tests/studio-ai; but each edit is a new revision (D1) |
| Automation error recovery | - | NOT IMPLEMENTED | no retry or re-run |
| Notifications | in-app records | PARTIALLY IMPLEMENTED | p1-A, D |
| Reports | dashboard.jsx reports | PARTIALLY IMPLEMENTED | same stage and date limits |
| AI summary / follow-up / insights | ai-features.mjs | VERIFIED WORKING without a key (template text from context) | tests/studio-ai; D9 |
| Backup restore | - | NOT IMPLEMENTED | p1-K |

## Detail 3. Defects

**P1**

**D1. Every lead edit counts as a stage change.** `server/handler.mjs:702-703` picks `stage_changed` whenever the row already existed and passes `previous: null`; `server/automations.mjs:49,56` then always sees a difference. p1-A: adding a tag, then marking read, gave 2 automation tasks and two "moved from New to New" notifications. Repro: turn on a "stage changed → create task" rule, edit any tag. Impact: false tasks, false alerts, and repeat AI-call tasks if that action is used. Fix: pass the old record; fire only when the stage differs.

**D2. Member access editor grants far more than intended.** `app/components/forms.jsx:1374-1387` shows a member with no explicit access as scope "all" with all verbs on, then saves that whole view. p1-H: rep1 (own scope, no delete/export) after one unrelated box was unticked: scope all, leads delete+export true, sees the owner's lead, exports 2 leads. Later confirmed by clicking in a browser. Fix: seed the editor from the server's resolved access; add "use role defaults".

**D3. Custom stages disappear from the web board, filter and reports.** `app/components/pages.jsx:214,265,318`, `dashboard.jsx:484`, `ui.jsx:79` use the fixed list in `app/crm-utils.mjs`. ssr with the education preset: header says "2 leads · ₹7,010", every column 0, card not visible. Conversion and won value: "Won" is literal at `dashboard.jsx:280,318-324`, `handler.mjs:605`, `ai-features.mjs:171`, `HomeScreens.kt:100,133-135,159`; an Enrolled ₹7,000 lead gives 0% and ₹0. New, imported and synced leads start as "New" even when that stage does not exist. Applies only once stages are changed from the default. Fix: read stages from config everywhere; add a won/lost type to stages; map old stages when applying a preset.

**D4. A rule aimed at an email address breaks saving, and can lock everyone out.** `automations.mjs:73` calls `find(actionTarget)`, which rejects "@" outside the try block. p1-B/p3: lead save returns 400 "Check the form fields" although the lead was stored; retrying says the number already exists. With a task_overdue rule and one overdue task, `start`, `load` and `android_sync` all return 400, so the web app cannot open to remove the rule. Reachable from the Android rule builder, whose target field asks for "Owner email or ID" (AdminScreens.kt:185), or a config import; the web builder has no target field. Fix: validate the target on save (existing member id); move the lookup inside the try; never let a rule fail a load.

**P2**

**D5. Web rule builder makes rules that do nothing.** `config-studio-panel.jsx:641` always sends an empty target; "Assign owner" and "Set stage" then log "ok" with empty detail (p1-C). No condition fields, no editing. On Android a non-existent id is accepted and the lead gets owner "ghost" (p3).

**D6. Automation engine reports success it did not have.** `automations.mjs:164-169` marks "ok" before the change is written. p1-C: assign_owner + set_stage both logged ok, but only the owner changed. set_stage moved a lead to Won with required email blank, no history entry and no wonAt. set_stage on call_logged logs ok and does nothing. The response carries the old revision, so the next edit fails with "This record changed". Imports and inbox-synced leads never trigger lead_created (p1-E, p1-O). No retry.

**D7. Removing a custom field or applying a preset erases saved values.** `validateCustomFields` returns only configured keys (`handler.mjs:609`). p1-F: "5 lakh" gone after a preset plus an unrelated tag edit. The preset saves at once on web, with no confirmation. Fix: keep unknown keys; confirm first.

**D8. A new required field blocks older leads.** p1-E: moving an old lead to another stage returns "Budget is required."; the whole CSV import fails, and CSV cannot carry custom fields. By the same path, mark-as-read and archive fail. A stage required-field key that does not match a real field blocks that stage for good (p1-G).

**D9. AI endpoints skip module and call permissions.** `ai-features.mjs:76-84,148-160`. p1-I: a rep with inbox and calls read off, and the AI module off, still got the text "SECRET-MESSAGE" in the lead summary. p5: `translate_transcript` with every permission false still sent the text to the (mocked) provider, with no consent check. With a key configured, summaries also send notes, messages and call notes to that provider. Fix: check `ai` module, inbox/calls read, transcript right and consent.

**D10. Own-scope staff cannot import leads.** CSV rows carry `owner: "me"` (`crm-utils.mjs:36,130`), which means the owner; `handler.mjs:662` refuses. p6: 400 "Assign new records to yourself or your team." Fix: default to the importing member.

**D11. WhatsApp sync duplicates existing customers.** `handler.mjs:802` matches only leads whose channel is already "WhatsApp". p1-O: an existing "Other" lead with the same number got a second lead, stage "New". Opt-out, notes and history then sit on a different record from the chat. Fix: match by phone whatever the channel.

**D12. Notifications missing.** Reassignment, task assignment, import and sync notify nobody (p1-D). "Notify owner" actually notifies the lead's assignee.

**D13. Logo by https address cannot load.** `server/http.mjs:158` CSP is `img-src 'self' data:` (p1-L), while the field suggests an https address. Not viewed in a browser.

**D14. Role "Team" scope behaves as "Own".** p1-H: Team Leader, scope team, team "", does not see a rep's lead. Needs a per-member team, and setting that opens D2.

**D15. Custom roles cannot publish.** `handler.mjs:184-185` allows only owner, Manager, Social media. p1-M: role with social edit, canPublish false.

**D16. Config import drops workflows and profile.** p1-J: bundle with 1 workflow imported, 0 present, still 200. A bundle with no config resets Studio to defaults without warning.

**D17. Backup cannot be restored and is incomplete.** No restore operation. Leaves out call reviews/transcripts (p1-K), recordings, accounts and channels (read); stops at 20,000 records without saying so (`handler.mjs:292`).

**D18. Social-media role cannot use "Mark read" on its own leads.** Marking a lead read needs lead edit (p1-M: 400). The web does this from the "Mark read" button in the inbox (`pages.jsx:941`, read).

**P3**

**D19.** Server accepts any stage text ("Banana", p1-F). **D20.** `npm run client` cannot work: `release-files.json` lists 5 missing files and omits about 57 needed ones (checked against disk; the command was not run). **D21.** Garbled characters in `server/voice.mjs:105` audit text and several `AdminScreens.kt` labels. **D22.** Wrong notices: "All enabled staff can view leads" (`pages.jsx:639`), "Private to the caller and owner" (`voice.jsx:660`). **D23.** Import history always says "csv-import" and does not count duplicates removed in the browser. **D24.** Tasks created by rules while the Tasks module is off are stored but invisible (p1-Q). **D25.** `start.sh` and `Start-Windows.cmd` load only `.env`, while `npm start` also loads `.env.local`. **D26.** Many web buttons show without the right to use them; the server refuses.

## Detail 4. Unused and dead items

- npm: `@neon/env` unused; `@neon/config` used only by `neon.ts`.
- `hello.ts`: demo function used only by `neon.ts`. `Priority-Voice/`: older Cloudflare app, not imported by the CRM.
- Exports with no use: `uploadLimit` (aivoice/index.mjs), `liveTypes` (telephony.mjs), `STATUSES` (evidence.mjs).
- Unused icon/helper imports in config-studio-panel, dashboard, forms, pages, voice and crm-app (cosmetic). `Plug` there suggests a dropped Integrations tab.
- `tools/`: build and dev used; client.mjs broken; qa-server and voice-service are dev tools; demo.mjs not inspected.
- No unreachable page component found.

## Detail 5. Docs that promise more than the code does

- ADMIN-GUIDE line 7: contact details, custom domain, default theme. Line 10: stage colours. Line 14: task alerts, "enforce recording consent" switch.
- FEATURE-ACCEPTANCE-MATRIX: disabled modules blocked by the backend (untrue for pipeline, reports, ai); "Backup restore remains web-only" (no restore exists; the test named backup/restore restores config only); pipeline, notifications, dashboard order and roles marked working. VOICE-DEPLOYMENT-GUIDE line 94 correctly says there is no restore.
- "Dedupe prevents duplicates and loops": true per revision only (D1).

## Detail 6. Not verified

Real Meta, real AI providers, the browser, Android at runtime, Android's own CSV import, `tools/demo.mjs`, and AI Voice settings in depth.
