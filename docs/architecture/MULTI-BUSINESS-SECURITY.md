# Several businesses: access and security

## Who a person is

- **Account:** e-mail and password. One per person.
- **Membership:** the member record in a business, with role and rights. One per business.
- **Super Admin:** the owner. Sees every business, creates them, appoints Business Admins.
- **AI:** never signs in. During a call it may only use the listed actions, for the one customer of that call. See [tool rules](../guides/CRM-TOOL-AUTHORIZATION.md).

## Where a mixture is stopped

| Place | What happens |
|---|---|
| Every request | The business is checked against the memberships. A foreign or closed one is refused |
| Every record read or saved | Filtered by business first, then by right and scope |
| Database | Refuses links across businesses, even from faulty code |
| Webhooks | The business comes from the verified connection, never from the content |
| Live updates | The sealed query names one business. Without one it is refused |
| Recordings | Fetched only through their call, which belongs to a business |
| Knowledge | Searched only in documents linked to the agent of that business |
| Android | Separate encrypted storage per server, person and business. The sync position of one business is worthless in another |
| Export and reports | One business. Only the Super Admin compares them |
| Workers | Every job carries its business. A busy business gets at most five jobs a round |

## Roles

**Who creates whom**

| Person | Creates | Resets the password of | Reaches |
|---|---|---|---|
| Super Admin | Businesses, Business Admins, everybody else | Everybody | All businesses |
| Business Admin | Employees of the own business and what each may use | Employees of the own business | Only the own business |
| Everybody | – | Themselves, on the web and in the phone app | What role and admin allow |

A Business Admin cannot appoint admins, and cannot add an e-mail that belongs to another business. Only the Super Admin can let one person work in two.

**First sign-in, forgotten password and unlocking are the same step:**

1. The admin gives a temporary password under *Team* (Business Admins: *Businesses*). It is shown once; no e-mail is sent. The old password stops working and the person is signed out everywhere.
2. The person signs in with it and is reminded on every screen to set an own password. The phone also shows a notification.
3. After 24 hours without an own password the account locks: signed out everywhere, and the temporary password no longer works. The admins of the business get a notice. Where there is none, the Super Admin gets it.
4. *Unlock* gives a new temporary password with another 24 hours.

A locked Super Admin gets a temporary password on the server: `npm run recover`. Invitation and recovery codes no longer exist.

C create, R read, E edit, D delete, X export. Printed from the code; every right can be changed per role and person.

| Role | Sees | Leads | Tasks | Calls | Inbox | Workflows |
|---|---|---|---|---|---|---|
| Super Admin | everything | CREDX | CREDX | CREDX | CREDX | CREDX |
| Business Admin (older name: Business Owner) | all of the business | CREDX | CREDX | CREDX | CREDX | CREDX |
| Manager | all of the business | CREDX | CREDX | CREDX | CREDX | CREDX |
| Team Leader | own team | CRE | CRE | CRE | CRE | CRE |
| Sales, Sales Executive, Telecaller | own | CRE | CRE | CRE | CRE | CRE |
| Social media | own | R | CRE | R | CRE | R |
| Accounts | all of the business | R | R | – | – | – |
| Client | all of the business; in the agency's own business only own | R | R | – | – | – |

Listening to employee calls, their transcripts, AI review and download: Super Admin, Business Admin, Manager. For others it is switched on by name.

| AI Voice right | Business Admin | Manager | Team Leader | Sales | Telecaller | Accounts | Client |
|---|---|---|---|---|---|---|---|
| Open | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| Create, publish agents; knowledge | ✓ | ✓ | – | – | – | – | – |
| Test agents | ✓ | ✓ | ✓ | – | – | – | – |
| Queue calls; record consent | ✓ | ✓ | ✓ | ✓ | ✓ | – | – |
| Campaigns | ✓ | ✓ | ✓ | – | – | – | – |
| Read transcripts | ✓ | ✓ | ✓ | ✓ | – | – | – |
| Listen to recordings | ✓ | ✓ | ✓ | – | – | – | – |
| Upload, delete recordings | ✓ | ✓ | – | – | – | – | – |
| Reports | ✓ | ✓ | ✓ | – | – | ✓ | ✓ |
| Costs | ✓ | ✓ | – | – | – | ✓ | ✓ |
| Providers, numbers, settings | ✓ | – | – | – | – | – | – |

Queueing is not calling. A real call also needs consent, allowed hours, a verified provider and the owner's release.

## Row-level security

PostgreSQL can filter rows by itself. It is **not** switched on, and this is stated openly:

- The hosted database is used through its owner role, which ignores such rules unless they are forced.
- Requests share connections. The business would have to be set inside a transaction for every single read. Many reads run without one today. A forgotten one would either fail or, worse, use the business of the request before.

Switching it on without that work would look safe and not be. Needed first: a separate database role without owner rights, every read inside a transaction that sets the business, and tests with the real connection pool. Until then the guards are the server, the triggers above and the tests.

## Other protection

- Passwords: 10 characters or more, at most ten wrong tries per account. Older, shorter ones still work.
- Sign-ins, refusals, access changes and reveals of codes are recorded.
- Stored provider passwords are encrypted and never sent to an app.
- Uploaded documents are read in a separate thread without passwords and stopped after ten seconds.
- Pages carry protection headers. **To be checked on the web address after the next release.**
- Backups are encrypted. The readable download contains no passwords, but it does contain customers: keep it private.

- Call recordings follow the same separation, with rights for listening, reading, AI and downloading: [CALL-RECORDING.md](CALL-RECORDING.md).

## Proof

`tests/businesses.test.mjs`, `business-upgrade.test.mjs`, `lead-journey.test.mjs`, `backup.test.mjs`, `call-recordings.test.mjs` and on Android `BusinessSwitchTest.kt` try to cross from one fictional business to another through every way listed above. No outside specialist has attacked the system yet.
