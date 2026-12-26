# Restructuring report

26 December 2026, on `main`, **on this computer only. Nothing is pushed, released or live. No live data, paid service or real call was touched.**

## In short

- The CRM now runs several of your businesses side by side, each with its own people, leads, agents, numbers, settings and reports.
- A lead can be followed from its source, through the AI, to the person who takes over. That handover happens exactly once.
- Existing functions are kept. 209 of 209 server tests and 50 of 50 Android unit tests pass in both app versions.
- **It is ready for a careful internal trial. It is not ready for AI calls to customers.**

## What changed

| Step | Commit | Result |
|---|---|---|
| Businesses, lead journey, durable work | `39a8ea1` | Memberships, database guards, one intake, 15 AI states, handover, assignment rules, retries, reports |
| Android | `d3df7b5` | Switching business, separate encrypted storage, accepting handovers |
| Operation | `7024796` | Encrypted backup and restore, worker, health, safer documents |
| Web faults | `e54fba8` | Below |
| AI faults, these documents | `18a6d7a` and after | [Voice engine](VOICE-ENGINE.md) |

### Faults found by using it

| Fault | Effect | State |
|---|---|---|
| Calls page used a name that did not exist | **Blank screen for everyone, as soon as one call is logged. The live version has the same line** (read in its code, not tried on the live site) | Corrected here, not live. A test now checks every name in the code |
| CSV import, same kind | Import could not read a file | Corrected. This one came from the restructuring and was never live |
| Dark theme: white fields, pale text | Unreadable forms. Older fault | Corrected |
| A model without the graphics card still said "healthy" | AI silent until somebody restarts it | Corrected |
| Own shop saved as wanted service | Wrong lead details | Corrected |
| Some unanswered questions did not reach the team | Broken promise | Corrected; spoken repeat still open |

## Acceptance

How it was shown: **T** automatic test with imitation services · **S** used on screen with practice data · **L** local AI, computer-made voice · **–** not shown.

| Requirement | Shown | Note |
|---|---|---|
| Two businesses, one person with different roles | T S | |
| Duplicate enquiry counts once | T | Imitated Meta, WhatsApp and form messages |
| Same number in two businesses stays two customers | T | |
| Queue, practice call, qualification, one handover | T S | Simulated conversation |
| Assignment by turn, load, language, service, team | T | |
| Person accepts, contacts, closes; on the phone too | T S | Virtual phone |
| Opted-out customer is not called | T | |
| Server stops in the middle, work goes on once | T | |
| Android offline entries arrive in their own business | T S | Virtual phone |
| Foreign business refused: API, records, recordings, knowledge, export | T | |
| Foreign business refused: live updates | T | The query is tested. The hosted Neon service is not |
| Upgrade from the live version and back | T | Fictional data, isolated database |
| Backup and restore | T S | Real PostgreSQL connection, throwaway database |
| Kannada AI with the internet blocked | L | Six conversations. The only blocked attempts were our own control checks |
| Existing functions | T S | 14 employee pages and 15 admin pages open without error |
| Container start | – | No image built |
| Real phone, real call, real recording | – | |
| Native speakers | – | |
| Attack test by an outsider | – | |

## Score

The [audit](../audit/FEATURE-ACCEPTANCE-MATRIX.md) gave 72% built and 57% proved, **before** its nine serious faults were corrected and before this work. The 99 checks have not been marked again, so there is no new number. A judgement by area instead:

| Area | Now |
|---|---|
| Several businesses, permissions | Built and tested. Row-level security missing |
| Lead journey and handover | Built and tested with imitations |
| Web | Ready for an internal trial |
| Android | Ready for a trial on one real phone |
| Local Kannada AI | Works. Too slow on open questions, not judged by native speakers |
| Telephone calls | Built, never proven with a provider |
| Operation | Backup proven. Monitoring and containers open |

## Added afterwards: employee calls and recordings

Built and tested on a virtual phone; no real call yet. Everything about it, with the table of phones: [CALL-RECORDING.md](CALL-RECORDING.md).

## What blocks what

| Goal | Blocked by |
|---|---|
| Live update | Your approval; a backup made and restored first |
| Daily use on phones | Trial on real phones; Android signing key |
| AI speaks to customers | Native speakers; reply time on open questions; licence of the female voice |
| AI calls by itself | Always-on server; provider and number; legal check of Indian calling rules; one approved test call |

## Left out on purpose

- Moving folders: [why](REPOSITORY-STRUCTURE.md).
- Row-level security: [why and what it needs](MULTI-BUSINESS-SECURITY.md#row-level-security).
- Splitting customer records into many tables: [why](DATABASE-DESIGN.md#what-the-database-itself-guarantees).
- Subscriptions, resale, client billing: not wanted.
- Social planner: removed on 26 December 2026 at your request, on web, Android and server. Posts stored earlier stay in the database but are not shown. Facebook and Instagram messages and comments still work.

## To check by hand after a release

Rights of members edited with the old form · page headers · one sign-in per role · one phone.
