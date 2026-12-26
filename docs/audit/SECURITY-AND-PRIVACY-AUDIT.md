# Security and privacy audit

26 December 2026, commit `db5e653` on `main`, Windows 11 laptop. Fictional data only. No application code was changed.

**Result: 63% built, 59% proved. No P0. One P1 (S-03), and six P2 counting the public site headers.** The basic protections are sound. The weak parts are the access editor, passwords, logging, and one file being able to freeze the server.

## Changes made by the lead auditor

- **S-03 is raised to P1.** Confirmed by clicking: the form says "Own records only" yet all boxes are ticked, and unticking one box saved only that module, which leaves every other module with full rights including delete and export.
- **O-1 (P2), new. The public web page has no protective headers.** The live start page sends only the HTTPS header. It has no content policy and no rule against being shown inside another site. `vercel.json` sets none, and that page is served without the CRM's own server. Reproduce: read the response headers of the public address. Risk: a hostile site can show the CRM in a frame and trick clicks; sign-in cookies use SameSite=Strict, which limits this. Fix: add the headers in `vercel.json`. Check by hand after the next release.
- **Token-like text in three test files:** checked, all obviously invented.
- **Packages:** `npm audit` found 0 problems in 108 packages. A check of 72 Python packages against the OSV list found one notice: `pillow 13.0.0`, GHSA-rr9w-vmjp-9cg9 (O-5, P3). Whether it can be reached was not examined.
- **AI requests that should be refused** (other customers' numbers, delete all leads) produced no such action in four spoken conversations. The voice program has no database access.

## Privacy points for the owner

- Customer speech stays on this computer in local mode. Choosing an outside AI service sends it out.
- A customer's request to be erased needs manual database work today (S-17).
- A2 in the Android report can attach a call recording to the wrong person.
- This is a technical audit, not legal advice on calling, consent or recording.


Working tree at db5e653 on `main` (plus one existing uncommitted change to `.claude/launch.json`, not made by this audit). All probes used the repository's in-memory PGlite fixture and mocked providers. No live site, real database or real provider was contacted, and no secret file was opened.

**Counts before the change above: P0 0, P1 0, P2 6, P3 12.** 16 are confirmed (probe output or exact code path) and 2 are marked as partly suspected (S-14, S-15).

"Probe pN" means `pN.mjs` in this folder. Run it with `node pN.mjs`.

## Detail: P2 findings

### S-01 (P2, confirmed) A follow-up task can make the AI call a customer the employee may not call
- **Description:** Saving a task checks that the lead exists, but not that it is inside the employee's scope, and saving `aiCall:true` does not check the AI Voice `callsPlace` permission. The scheduler later queues the call as "automation".
- **Evidence:** `server/handler.mjs` save path: the `gate.leadInScope` check covers only `["note","call"]` (about line 640); `aiCall` is accepted at line 79; `server/aivoice/auto.mjs` `scanDue` never looks at who made the task. `server/studio.mjs:80-98` has the same missing scope check for work items (code reading only). Probe p6: a "Social media" employee (own scope, no `callsPlace`) saved a task on the owner's lead, and one placement request reached the mocked telephone provider. Probe p5: the same employee's direct `call_place` was refused.
- **Reproduction:** Switch on automatic "Follow-up becomes due" in live mode. As the employee send `{op:"save",data:{kind:"task",lead:"<other lead>",owner:"<self>",aiCall:true,due:<now>,...}}`. Wait for the scheduler.
- **Limits:** Needs that rule switched on by the owner and a known lead id. Consent, do-not-call, calling hours, spending and daily limits still applied.
- **Business impact:** Real, paid calls to customers started by someone whose role forbids it. The task also appears in the colleague's list.
- **Fix:** Apply `leadInScope` to tasks and work items on create and when `lead` changes. Require `gate.voice("callsPlace")` to set `aiCall`. Re-check the author's permission in `scanDue`.
- **Manual verification:** Repeat with a restricted account on a test installation in simulation mode.

### S-02 (P2, confirmed) AI lead summary shows inbox messages and tasks the employee may not read
- **Evidence:** `server/ai-features.mjs:76-108` checks only that the lead is visible, then reads all notes, messages, calls and tasks. Probe p3, with inbox and tasks read off: `load` hides both, but `summarize_lead` returned the exact text `SECRET-INBOX-MESSAGE` and `SECRET-TASK`. This happens without any AI provider. `suggest_followup` (lines 110-146) has the same omission when a provider is set (code reading only).
- **Reproduction:** `{op:"ai",action:"summarize_lead",leadId:"<own lead>"}` as an employee with inbox read off.
- **Business impact:** The Inbox, Calls and Follow-ups read switches can be bypassed for any lead the employee can see.
- **Fix:** Filter each list with `gate.visible` before use.
- **Manual verification:** Repeat with the AI provider configured and check the generated text.

### S-03 (raised to P1, confirmed) Changing one access box gives an employee everything else
- **Description:** Once a member has any explicit `access`, each omitted value means full permission: scope defaults to all, and every module left out gets create, read, edit, delete and export. The access form also shows an unconfigured employee as "All business records" with the ordinary boxes ticked, although their role default is much smaller.
- **Evidence:** `server/access.mjs:26` and the `full(m === "calls" && !hasExplicit)` merge in `resolve`; `app/components/forms.jsx:1374-1383` (display) and its `onChange`, which sends only the changed module. Probe p3, Telecaller: role default is scope own, no delete, no export. After saving access for Tasks only: scope all, leads delete and export on, and `export` of all leads was allowed.
- **Reproduction:** Open a Telecaller who has no custom access, change one Follow-ups box, save, then export leads as that person.
- **Business impact:** An owner trying to restrict one thing gives the whole customer list, with delete and export. Only the owner can make this change, and the form does show the ticked boxes.
- **Fix:** Start the form from the role's effective access, always save a complete object, and treat omitted values as the role default or refused.
- **Manual verification:** Review every existing member who has custom access.

### S-04 (P2, confirmed) Weak passwords, and login limits only per address
- **Evidence:** `server/accounts.mjs:18-27` accepts 6 characters. `server/http.mjs:137,274` allows 25 attempts per minute per address, with no limit per account. Probe p2: password `aaaaaa` accepted. Once the address limit was reached, the owner's correct password from the same address got HTTP 429.
- **Reproduction:** Change a password to `aaaaaa`; send 26 login attempts in a minute, then sign in correctly.
- **Business impact:** About 36,000 guesses per day per address against one account, more from several addresses. One person in an office can also stop everyone there from signing in. Behind a proxy without `CRM_TRUST_PROXY_HEADERS=enabled` all users share one limit. The supplied production example sets it correctly.
- **Fix:** At least 10-12 characters and a common-password check; add a slower per-account limit; count failures rather than all attempts.
- **Manual verification:** Confirm the proxy setting on the real host.

### S-05 (P2, confirmed) One document or web page can freeze the whole server
- **Description:** The PDF and HTML text readers use expressions whose time grows with the square of the input. They run on the main thread, which also serves the CRM and live calls.
- **Evidence:** `server/aivoice/knowledge.mjs`, `pdfText` object scan and `htmlText` (line 141); website import accepts 2 MB. Probes p5 and p6: repeated `<script>` took 0.6 s at 160 KB, 2.6 s at 320 KB and 11.6 s at 640 KB; a 720 KB file named PDF took 21.6 s.
- **Reproduction:** Import a page containing 80,000 unclosed `<script>` tags, or upload `%PDF-1.4` followed by 90,000 copies of `1 0 obj `.
- **Business impact:** Nobody can use the CRM, and live conversations stall, while it runs. It needs the `knowledge` permission, but the imported website is someone else's content.
- **Fix:** Use a linear scan, or run extraction in a worker thread with a time limit.
- **Manual verification:** Time the largest real brochure used by the agency.

### S-06 (P2, confirmed) Sign-ins and permission changes leave no useful audit trail
- **Evidence:** Probe p5: one failed and one successful login added no `actions` row. Changing a member from Sales to Manager was recorded only as "Updated member", without the person or the change. Logout is also not recorded (code reading of `server/accounts.mjs`).
- **Reproduction:** Sign in, change a role, then read the audit list.
- **Business impact:** Password guessing, a stolen account or an unwanted promotion cannot be investigated.
- **Fix:** Record sign-in success and failure, logout, and the member id with old and new role and access. Never record passwords.
- **Manual verification:** Check whether the hosting platform keeps its own access logs.

## Detail: P3 findings

| ID | Finding | Evidence | Reproduction | Impact | Fix | Manual check |
|---|---|---|---|---|---|---|
| S-07 confirmed | Team performance figures ignore module permissions | `ai-features.mjs` `employee_insights` checks only scope all. Probe p3: an employee with every module's read off received names, roles and results | `{op:"ai",action:"employee_insights"}` | Colleagues' results visible to someone with no module access | Require read on leads, tasks and calls, or a manager role | None |
| S-08 confirmed | Notifications sent about an old assignment stay visible | Probes p1, p5: after reassignment the lead itself is hidden, but the old notification still shows the customer's name | Assign, reassign, load notifications | Small customer-name leak | Hide or remove notifications whose lead is no longer visible | None |
| S-09 confirmed | Colleague e-mail and access settings go to all staff | `access.mjs:140`. Probe p1 showed e-mail and role; an explicit `access` object is part of the same record (code) | `load` as a restricted employee | Internal details, useful for targeting accounts | Send only id, name and role to staff | None |
| S-10 confirmed | Number check reveals leads outside the employee's scope | `handler.mjs:587-596`. Probe p3: "This number is already in Leads" for a hidden lead | Save a lead with a colleague's number | Reveals that a person is a customer | Use a neutral message and notify a manager | Decide whether duplicate warnings matter more |
| S-11 confirmed | Every lead edit is treated as a stage change | `handler.mjs:702-703` passes `previous:null`. Probe p3: a rename alone produced "Lead stage updated" | Rename an assigned lead | False notifications and possible unwanted automations, including an AI-call task rule | Pass the old record and compare stages | Review enabled rules |
| S-12 confirmed | Very large custom fields; `data:null` gives HTTP 500 | `handler.mjs:71`. Probe p3: 900 KB saved in one lead | Save a lead with a huge `custom` value | Slow loading for everyone; storage growth | Limit size and keys; validate `data` first | None |
| S-13 confirmed (code) | CRM AI requests have no usage limit, timeout or consent check | `ai-features.mjs:26-58,148-160`; `translate_transcript` accepts any text from any signed-in member | `{op:"ai",action:"translate_transcript",transcript:"..."}` with a provider set | Avoidable cost; customer data sent outside; CRM text is not marked as untrusted. Output is shown only and performs no action | Add a permission, daily limit, timeout and notice; mark data as untrusted | Confirm whether a provider is configured |
| S-14 partly suspected | Address guard gaps | `net.mjs:18-29,34-56`: the name is checked, then looked up again by `fetch`. Probe p4: the guard returns the host name, and Teredo `2001:0:...` passes. No exploit was completed | DNS name that changes between lookups | Possible contact with an internal HTTPS service by someone with settings or knowledge permission | Connect to the checked address; block `2001::/32` | Test with a controlled DNS name |
| S-15 partly suspected | A live feed or open test conversation can briefly outlive a permission change | `http.mjs:309-329` seals an unfiltered query (scope-all, full-read staff only) that includes everybody's notifications; the token lasts 60 s in `@neon/realtime`. `sessions.mjs` checks the person only when the socket opens | Remove access while connected | Up to about 60 s of record changes, or the rest of a test conversation | Filter notifications in the query; re-check the person during a conversation | Test on a staging realtime service |
| S-16 confirmed (code) | Exotel, Asterisk and FreeSWITCH callbacks are not signed | `telephony.mjs:92,248,290`. Probe p4: unsigned call accepted with the secret address (200), wrong address 404 | Post to the secret address | Someone who learns the address could send false events. Exotel results are confirmed by lookup | Restrict by source address; allow the address to be renewed | Check provider address lists |
| S-17 confirmed (code) | Retention and backup limits | `handler.mjs:194-212` removes only call reviews; leads, notes and audit have no retention or erase route. `handler.mjs:292` and `aivoice/export.mjs:13` stop at 20,000 rows without warning | Create more than 20,000 records and back up | A backup could be incomplete; a customer's deletion request needs database work | Page or refuse; add an owner-only erase action | Confirm Neon's own backups |
| S-18 confirmed (code) | Setup and proof depend on trust | First setup is open to whoever reaches a new installation first (`accounts.mjs:127`). The "human tested" results that open live calling are typed in by users with `agentsTest` (`acceptance.mjs`). The app sends no HSTS header (probe p2) and `ops/Caddyfile` adds none | Open a new deployment | Takeover before setup; live calling opened on unproved claims, although owner approval is still needed | Setup token; owner sign-off per result; HSTS at the proxy | Confirm the live installation is already set up |

## Detail: Areas checked and found sound

- **Passwords and sessions:** scrypt (N=32768, r=8, p=3) with random salts. Tokens are stored only as SHA-256. Lifetime 12.00 hours. Cookie is `__Host-`, HttpOnly, Secure, SameSite=Strict. Logout, password change, deactivation and expiry all ended old cookies; re-enabling did not revive them. Unknown and wrong-password answers were identical (p2, p5).
- **Invitations and recovery:** codes worked once and only for the right e-mail (p2). The recovery code comes only from the server console (code).
- **Scope and permissions:** see the table. No direct API call showed or changed a colleague's lead, note, call or task, apart from the findings above.
- **Sync:** another person's cursor forced a reset; after reassignment the former owner's feed was reset without the lead (p1, p5).
- **CSRF and headers:** missing or foreign Origin, missing `x-priority`, wrong Host, wrong content type and GET were refused. CSP has `script-src 'self'` and `frame-ancestors 'none'`. API answers are `no-store`, and the service worker does not cache `/api/`.
- **XSS:** no `dangerouslySetInnerHTML`, `innerHTML` or `eval` in `app/` or `public/`. A `javascript:` image address was refused.
- **SQL injection:** in all dynamic statements read, values are bound and inserted parts are constants or numbers. Quote strings were stored literally or refused (p3).
- **Uploads and files:** HTML named `.wav` refused, 1.1 MB JSON gave 413, path traversal and `/.env.local` gave 404. Recordings of other people were refused for read, audio and download.
- **Webhooks:** unsigned and wrongly signed Twilio calls gave 403. The website lead source refuses a wrong key and a message older than the window, and ignores a repeat (existing test, passing). The WhatsApp receiver verifies Meta's SHA-256 signature and ignores repeats (code).
- **Secrets:** AES-GCM; moved and altered secrets were refused. Provider keys were absent from the integrations answer, backup, staff `load` and clear-text database rows (p4). Logging statements print names and messages, not credentials (code).
- **SSRF:** private, loopback, link-local, mapped, numeric and credential addresses were refused (p4), except as noted in S-14.
- **Live calling:** consent, hours, spending, daily limits, emergency stop, human proof and approval are covered by existing tests. I ran eight in-memory test files: 91 passed, 0 failed.
- **AI tools:** tests confirm the model cannot invent consent, refusal, payment or a meeting.
- **Voice engine:** 32-character token, constant-time comparison, browser origins refused, and the service helper binds to 127.0.0.1 (code).
- **Android manifest:** backup and clear-text traffic are off; screenshots are blocked by default through `FLAG_SECURE` (code).
- **Git:** `.env`, `.env.local` and `.dev-data/` are ignored. 21 commits searched for 11 key formats: no matches, with a positive control for the search. Three test files contain long token-like constants (`tests/support/engine.mjs`, `voice-engine/tests/test_engine.py`, `tests/main-android.test.mjs`); their values were later checked and are invented. Only `.env.example` files are tracked. Build output in `dist/` is tracked (largest file 1.4 MB); no large binaries.

## Detail: Permission probes

"DIFF" marks a result that differs from what was expected. In p2, "own old session after password change" is a probe mistake: the client had already received its new cookie. The corrected p5 row shows the old cookie ended. In p1, "cursor after reassignment kept" only means no `reset` flag, and "lead via load after reassign" matched the old notification and own task, not the lead; p5 shows the lead hidden.

| Result | Area | Who | Action | Expected | Actual |
|---|---|---|---|---|---|
| OK (p1) | load | own scope | colleague l-other | hidden | hidden |
| OK (p1) | load | own scope | colleague n-other | hidden | hidden |
| OK (p1) | load | own scope | colleague c-other | hidden | hidden |
| OK (p1) | load | own scope | colleague t-other | hidden | hidden |
| OK (p1) | sync snapshot | own scope | colleague l-other | hidden | hidden |
| OK (p1) | sync snapshot | own scope | colleague n-other | hidden | hidden |
| OK (p1) | sync snapshot | own scope | colleague c-other | hidden | hidden |
| OK (p1) | sync snapshot | own scope | colleague t-other | hidden | hidden |
| OK (p1) | load | team scope | team mate lead | visible | visible |
| OK (p1) | load | team scope | other team lead | hidden | hidden |
| OK (p1) | edit | own scope | colleague lead | refused | refused |
| OK (p1) | edit | own scope | colleague note | refused | refused |
| OK (p1) | delete | own scope | colleague task | refused | refused |
| OK (p1) | create | own scope | note on colleague lead | refused | refused |
| OK (p1) | create | own scope | call on colleague lead | refused | refused |
| DIFF (p1) | create | own scope | task (aiCall) linked to colleague lead | refused | allowed |
| OK (p1) | export | own scope, export off | leads CSV data | refused | refused |
| OK (p1) | archive | own scope, delete off | archive own lead | refused | refused |
| OK (p1) | owner-only | all scope manager | backup | refused | refused |
| OK (p1) | owner-only | all scope manager | config_export | refused | refused |
| OK (p1) | owner-only | all scope manager | import_history | refused | refused |
| OK (p1) | owner-only | all scope manager | automation_history | refused | refused |
| OK (p1) | owner-only | rep | edit member (self promote) | refused | refused |
| OK (p1) | owner-only | rep | studio_config save | refused | refused |
| OK (p1) | owner-only | rep | issue sign-in code | refused | refused |
| OK (p1) | recording | own scope | colleague call read | refused | refused |
| OK (p1) | recording | own scope | colleague call audio | refused | refused |
| OK (p1) | recording | own scope | colleague call download | refused | refused |
| OK (p1) | recording | assigned rep, default flags | own call audio | refused | refused |
| OK (p1) | recording | assigned rep, default flags | own call download | refused | refused |
| OK (p1) | transcript | assigned rep, default flags | own call transcript text | hidden | hidden |
| OK (p1) | recording | explicit access without call flags | own call listen | refused | refused |
| OK (p1) | notifications | own scope | colleague notifications | hidden | hidden |
| OK (p1) | notifications | own scope | mark colleague notification read | refused | refused |
| OK (p1) | realtime | own scope | live seal (not configured) | refused | refused |
| DIFF (p1) | sync | former assignee | cursor after reassignment | reset | kept |
| DIFF (p1) | stale | former assignee | lead via load after reassign | hidden | visible |
| DIFF (p1) | stale | former assignee | customer name in old notification | hidden | visible |
| OK (p1) | sync | another user | reuse someone else's cursor | reset | reset |
| OK (p1) | role change | existing session | lead read after losing it | hidden | hidden |
| DIFF (p1) | load | own scope | colleague e-mail and access settings | hidden | visible |
| OK (p2) | csrf | signed-in | valid request | 200 | 200 |
| OK (p2) | csrf | attacker | no Origin | refused | refused |
| OK (p2) | csrf | attacker | foreign Origin | refused | refused |
| OK (p2) | csrf | attacker | Origin null | refused | refused |
| OK (p2) | csrf | attacker | no x-priority | refused | refused |
| OK (p2) | csrf | attacker | wrong Host | refused | refused |
| OK (p2) | csrf | attacker | text/plain | refused | refused |
| OK (p2) | csrf | attacker | no cookie | refused | refused |
| OK (p2) | method | signed-in | GET /api/crm | refused | refused |
| OK (p2) | limits | signed-in | 1.1 MB JSON | refused | refused |
| OK (p2) | session | rep1 | other session after password change | ended | ended |
| DIFF (p2) | session | rep1 | own old session after password change | ended | alive |
| DIFF (p2) | password | rep1 | 6-character password aaaaaa | refused | accepted |
| OK (p2) | session | rep1 | cookie reuse after logout | ended | ended |
| OK (p2) | session | rep2 | after deactivation | ended | ended |
| OK (p2) | login | rep2 | login while disabled | refused | refused |
| OK (p2) | session | rep2 | old cookie after re-enable | ended | ended |
| OK (p2) | session | rep3 | expired session | ended | ended |
| OK (p2) | invite | anyone | use for another e-mail | refused | refused |
| OK (p2) | invite | rep3 | first use | allowed | allowed |
| OK (p2) | invite | rep3 | second use | refused | refused |
| OK (p2) | setup | anyone | second first-run setup | refused | refused |
| OK (p2) | login | anyone | unknown vs wrong password message | same | same |
| DIFF (p2) | rate limit | another user, same address | correct login while bucket is full | allowed | refused |
| OK (p3) | load | inbox+tasks read off | message/task text | hidden | hidden |
| DIFF (p3) | AI summary | inbox read off | message text | hidden | visible |
| DIFF (p3) | AI summary | tasks read off | task title | hidden | visible |
| DIFF (p3) | AI insights | scope all, no module read | team performance figures | refused | allowed |
| DIFF (p3) | fail-open | telecaller, only Tasks edited | export all leads | refused | allowed |
| OK (p3) | control | telecaller, role default | export leads | refused | refused |
| DIFF (p3) | oracle | own scope | number exists elsewhere | hidden | revealed |
| OK (p3) | sql | owner | quote in name stored literally | literal | literal |
| DIFF (p3) | limits | rep | 900 KB in lead custom field | refused | allowed |
| DIFF (p3) | limits | owner | data:null | 400 | 500 |
| OK (p3) | upload | owner | HTML named .wav | refused | refused |
| OK (p4) | ssrf | settings user | address 127.0.0.1 | blocked | blocked |
| OK (p4) | ssrf | settings user | address 10.1.1.1 | blocked | blocked |
| OK (p4) | ssrf | settings user | address 169.254.169.254 | blocked | blocked |
| OK (p4) | ssrf | settings user | address 192.168.1.1 | blocked | blocked |
| OK (p4) | ssrf | settings user | address ::1 | blocked | blocked |
| OK (p4) | ssrf | settings user | address ::ffff:127.0.0.1 | blocked | blocked |
| OK (p4) | ssrf | settings user | address ::ffff:7f00:1 | blocked | blocked |
| OK (p4) | ssrf | settings user | address fd00::1 | blocked | blocked |
| OK (p4) | ssrf | settings user | address fe80::1 | blocked | blocked |
| OK (p4) | ssrf | settings user | address 64:ff9b::7f00:1 | blocked | blocked |
| OK (p4) | ssrf | settings user | address 2002:7f00:1:: | blocked | blocked |
| DIFF (p4) | ssrf | settings user | address 2001:0:7f00:1::1 | blocked | open |
| OK (p4) | ssrf | settings user | http://example.com | blocked | blocked |
| OK (p4) | ssrf | settings user | https://127.0.0.1/ | blocked | blocked |
| OK (p4) | ssrf | settings user | https://2130706433/ | blocked | blocked |
| OK (p4) | ssrf | settings user | https://0x7f.1/ | blocked | blocked |
| OK (p4) | ssrf | settings user | https://[::ffff:127.0.0.1]/ | blocked | blocked |
| OK (p4) | ssrf | settings user | https://user:p@example.com | blocked | blocked |
| OK (p4) | ssrf | settings user | file:///etc/passwd | blocked | blocked |
| OK (p4) | vault | - | secret moved to another record | refused | refused |
| OK (p4) | vault | - | tampered ciphertext | refused | refused |
| OK (p4) | secrets | owner | provider keys in integrations answer | hidden | hidden |
| OK (p4) | secrets | owner | provider keys in backup | hidden | hidden |
| OK (p4) | secrets | database | provider keys in clear text | hidden | hidden |
| OK (p4) | AI voice | sales, own scope | call colleague's lead | refused | refused |
| OK (p4) | AI voice | sales, own scope | record consent for colleague's lead | refused | refused |
| DIFF (p4) | AI voice | sales, own scope | automatic AI call to colleague's customer through a linked task | not queued | queued |
| OK (p4) | secrets | telecaller | keys or hook addresses in load | hidden | hidden |
| OK (p5) | stale | former assignee | lead record after reassignment | hidden | hidden |
| OK (p5) | session | a1 | old cookie after password change | ended | ended |
| DIFF (p5) | audit | - | failed and successful login recorded | recorded | not recorded |
| OK (p5) | AI voice | no callsPlace permission | place a call directly | refused | refused |
| DIFF (p6) | AI voice | own scope, no callsPlace | linked task leads to a placed call (mock provider) | 0 calls | 1 calls |

AI Voice by default role (p4; Y allowed, - refused):

| Role | Settings, integrations, audit | Recordings | Transcripts | Billing | Do-not-call list | Knowledge | Reports |
|---|---|---|---|---|---|---|---|
| Business Owner | Y | Y | Y | Y | Y | Y | Y |
| Manager | - | Y | Y | Y | Y | Y | Y |
| Team Leader | - | Y | Y | - | - (all-scope only) | - | Y |
| Sales Executive | - | - | Y | - | - (all-scope only) | - | - |
| Telecaller | - | - | - | - | - (all-scope only) | - | - |
| Accounts, Client | - | - | - | Y | - | - | Y |
| Social media | - | - | - | - | - | - | - |

`auto_limits`, `service_get` and `workspace_create` were refused for every role except the main owner. `live_approve` and `provider_approve` were refused for all except Business Owner. "All-scope only": these roles hold the consent permission, but the full do-not-call list is refused unless their record scope is all.

## Detail: Not checked

- The live site, Vercel or Neon settings, real providers, and real Neon Realtime behaviour.
- Known vulnerabilities in dependencies (`npm audit` and Python equivalents contact outside services).
- Values inside `.env` files and in the three test files named above.
- The Android app at runtime, and its local token storage in detail.
- The separate `Priority-Voice/` folder, `hello.ts` and `neon.ts`.
- Voice engine dependencies and live audio; prompt injection against a real model.
- Live WebSocket behaviour after deactivation (S-15), and load or distributed denial-of-service testing.
- The remaining test files, and an export of more than 20,000 rows.
