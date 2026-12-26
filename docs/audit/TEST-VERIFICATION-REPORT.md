# Test report

26 December 2026, commit `db5e653` on `main`. Fictional data only. Windows 11, Node 24.14, Python 3.12.16, Java 21. Run again for this audit, not taken from earlier reports.

| Command | Passed | Failed | Skipped | Time |
|---|---:|---:|---:|---:|
| `node --test --test-concurrency=5 tests/*.test.mjs` | 166 | 0 | 0 | 98.7 s |
| `python -m pytest -q` in `voice-engine` | 14 | 0 | 0 | 10.7 s |
| Android unit tests, standard and internal | 34 + 34 | 0 | 0 | 9 s |
| Android device tests, emulator Android 16, four classes one after another | 24 | 0 | 0 | 64 s |
| `node --test Priority-Voice/tests/*.test.mjs` | 0 | **2** | 0 | short |
| `npm run build` | Output identical to the stored files | | | |
| Android debug and test builds | Built | | | 50 s |
| Android release builds, unsigned for testing | Built; refused without the special switch | | | 185 s |
| Android lint | Standard passes | **Internal: 1 error** | | 141 s |
| `npm audit` | 0 problems, 108 packages | | | |
| OSV check, 72 Python packages | 1 notice (pillow) | | | |

**The two failures** are in the unused old folder `Priority-Voice/`: `drizzle/0000_priority_voice.sql` is missing. No test was changed to pass.

**First try of the device tests** stopped at my own time limit. A second try failed because it was started in the wrong folder. The figures above are from the complete run.

## What passing tests do not show

- Telephone and Meta tests use imitation servers.
- No Android test covers saving while busy (A1), recording matching (A2) or team editing (A3).
- The 166 tests passed while D1 to D4 and V-1 existed. Each should get a test when it is fixed.

## Extra checks made for the audit

| Check | Result |
|---|---|
| Permission probes | 109; 90 as expected, 19 different, all explained in the security report |
| Conversations with a computer-made caller | 5 full CRM conversations, plus 6 for load and 5 for provider routing |
| Knowledge questions | 11 of 11 |
| CRM speed | 1,000 and 5,000 invented leads |
| Emulator use | Sign-in, offline note, forced stop, hanging server, ended session |

**Not run:** physical phone, real telephone call, real Meta or AI account, native speakers, live database, restart of the computer, long run over days.
