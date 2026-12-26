# Voice engine completion matrix

> **Later the same day:** the invented details, missing meaning search and temporary model folder described here were addressed. See [AI-ACCURACY-REPORT.md](AI-ACCURACY-REPORT.md) for the next state, and [VOICE-OPERATIONAL-READINESS-REPORT.md](VOICE-OPERATIONAL-READINESS-REPORT.md) for the current one.

26 December 2026, commit `d9d699c`. **Total: 67.5 of 100.**

No points are given for screens, documents, settings or imitation providers. Points within an area are the auditor's judgement of how much each requirement matters; the evidence is listed so that it can be challenged.

| Area | Weight | Score | Status |
|---|---:|---:|---|
| Independent voice orchestration | 15 | 12 | VERIFIED WORKING |
| Local speech recognition | 10 | 7.5 | PARTIALLY IMPLEMENTED (Kannada verified) |
| Local LLM reasoning | 10 | 7 | PARTIALLY IMPLEMENTED (runs; answers unreliable) |
| Local voice generation | 15 | 10 | PARTIALLY IMPLEMENTED (Kannada verified) |
| Real-time audio and interruptions | 10 | 7.5 | VERIFIED WORKING, with a computer-made caller |
| Kannada-English conversation quality | 10 | 5.5 | PARTIALLY IMPLEMENTED |
| Business knowledge and CRM integration | 10 | 5.5 | PARTIALLY IMPLEMENTED |
| Autonomous telephony and campaigns | 10 | 5 | SIMULATION ONLY |
| Security and reliability | 5 | 3.5 | PARTIALLY IMPLEMENTED |
| Verified operation without cloud AI | 5 | 4 | VERIFIED WORKING, Kannada only |
| **Total** | **100** | **67.5** | |

Verified local AI: recognition, reasoning, voice and offline operation = 28.5 of 40 = **71%**.

## How each score was reached

| Area | Requirement | Points | Evidence |
|---|---|---:|---|
| Orchestration | Own pipeline holds a conversation | 3 / 3 | Two full conversations |
| | CRM decides turns and checks sentences | 3 / 3 | `voice-engine.test.mjs`; engine tests |
| | Failures reported and ended cleanly | 3 / 3 | Provider test with false keys |
| | Several conversations at once | 3 / 3 | Three at once, no errors |
| | Permanently installed and starts by itself | 0 / 3 | Models in a temporary folder; started by hand |
| Recognition | Kannada accuracy, human speech | 4 / 4 | 3.3% wrong characters, 30 clips |
| | Fast enough | 2 / 2 | 0.11 s in conversation |
| | English | 1 / 2 | Accurate, but 2.6 s a sentence |
| | Hindi | 0 / 1 | 61% wrong words |
| | Noise | 0.5 / 1 | Fine with hiss, weak with other voices |
| Reasoning | Runs locally | 3 / 3 | Isolation test |
| | Fast enough | 2 / 2 | 0.24 to 0.36 s |
| | Answers correctly from facts and memory | 1 / 3 | Missed office hours twice, area twice |
| | Uses tools correctly | 1 / 2 | Task correct; invented budget saved |
| Voice | Kannada generated locally | 6 / 6 | Isolation test |
| | Male and female | 2 / 2 | Both measured |
| | Fast enough | 2 / 2 | 0.31 to 0.54 s in conversation |
| | Judged natural by native listeners | 0 / 2 | Not done |
| | English and Hindi voices | 0 / 3 | None |
| Real-time audio | Two-way audio | 3 / 3 | Conversations |
| | Interruption | 3 / 3 | Cleared in 371 ms; 1 measured |
| | Reply delay | 1 / 2 | 1.9 and 2.5 s |
| | Person at a microphone | 0.5 / 2 | One short earlier conversation |
| Conversation quality | Kannada understood | 2 / 2 | Human clips |
| | Mixed conversation natural and on topic | 1.5 / 3 | Avoids direct questions |
| | Language switching | 0.5 / 1 | Understood; mixed reply |
| | Names, numbers, places, times | 1.5 / 2 | "ads" heard as "arts" |
| | Native review | 0 / 2 | Not done |
| Knowledge and CRM | CRM task and records | 3.5 / 5 | Task correct; false facts possible |
| | Finds the right document | 2 / 3 | 7 of 11 questions |
| | Local search by meaning | 0 / 2 | No model installed |
| Telephony | Triggers, queue, campaigns | 2.5 / 3 | Tests with simulated calls |
| | Consent, opt-out, duplicates, stop | 2 / 2 | Tests of the real rules |
| | Phone audio and provider connections | 0.5 / 2 | Imitation providers only |
| | A real automatic call | 0 / 3 | Never made |
| Security | Permissions, one-time tokens, blocked internal addresses, protected keys | 2.5 / 2.5 | Automated tests |
| | Data truthfulness and long running | 1 / 2.5 | Recovery tested; false facts; no long run |
| No cloud AI | Conversation with the internet blocked | 4 / 4 | Isolation test |
| | Search by meaning as well | 0 / 1 | Not installed |

Test totals during the audit: 114 of 114 CRM tests and 11 of 11 voice engine tests passed. Automated tests alone were not taken as proof that conversations work.
