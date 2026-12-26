# AI accuracy and CRM data integrity: implementation report

> **Update, later on 26 December 2026:** word check, confirmations, service control and new measurements are in [VOICE-OPERATIONAL-READINESS-REPORT.md](VOICE-OPERATIONAL-READINESS-REPORT.md). Current score: 77%, verified local AI 76%.

26 December 2026. Follows [LOCAL-VOICE-ENGINE-AUDIT.md](LOCAL-VOICE-ENGINE-AUDIT.md). Fictional data on this computer only: no real call, no paid service, no production database, nothing deployed. Live calling stays off.

## Result

| | Before | Now |
|---|---:|---:|
| Overall implementation | 67.5% | **75.5%** |
| Verified local AI | 71% | **76%** (30.5 of 40) |

An invented budget can no longer be saved, whatever the language model says. Every saved detail carries the customer's own sentence. **It is still not ready for customers**: no native speaker has tested it and no telephone call has been made.

## Why an invented budget was saved

Two separate faults had to meet:

1. **Generated.** After a conversation the small language model was asked to fill in a form with a "budget" field. The customer had only asked what ads cost. A model asked for a value tends to supply one, and it wrote "ten thousand per month".
2. **Accepted.** `save_customer_requirements` checked only that the text was short enough. It never compared the value with the conversation. One filter looked for unfamiliar digits, but it did not read amounts written in words, and it did not cover values the model saved during the conversation.

The second fault is the real cause: the server trusted the model. An earlier repair (`626f7da`) checked that the words had been said, but not what was meant. An amount in a price question, "5000 customers" or an amount since corrected could still pass, and no proof was kept.

## What the server does now

The model can only propose. `server/aivoice/evidence.mjs` decides, without using a model:

- **Budget** is read from the customer's sentences. Price questions, other people's charges, counts, rent and refused amounts do not count. The newest statement wins. An amount the agent suggests counts only after a clear yes. A bare amount leads to the question "Shall I note 20,000 as your budget?".
- **Service, place, business name, start, email and notes** each need one customer sentence that supports them. Asking about something is not wanting it. A refusal or correction cancels the earlier statement. "Jayanagar or Koramangala" settles nothing.
- **Actions** need a reason in the customer's words: a callback, appointment, person, refusal, opt-out or "qualified". Consent, permission and stage cannot be set at all; attempts are written to the audit log.
- **Tasks** quote the customer when the model's description adds something they did not say.
- **Last gate.** When a call ends, every value is checked again against the saved conversation before the lead changes. Only empty lead fields are filled.

Each detail is stored in `voice_facts` (migration `0011`) with field, value, quote, line number, source and status:

| Status | Meaning | Written to the lead |
|---|---|---|
| confirmed | Plainly said | Yes, if the field is empty |
| approximate | "About", a range or a limit | Marked as approximate |
| inferred | AI suggestion without proof | Never |
| verified | Checked by a named person | Yes, if the field is empty |
| (no entry) | Unknown | Stays empty |

The database itself refuses a fact without a quote. Staff see the quotes under a call or test conversation and mark each one Right or Wrong. Quotes expire with the transcript.

**Dates and intent.** "Wait one minute" is acknowledged and waited for. "Call me after one minute" makes a callback one minute later. "Tomorrow at 8" leads to "morning or evening?". "I will think about it" arranges nothing. Times use the business's time zone.

**Memory.** Checked details are kept during the conversation, replaced when corrected, and used when the customer asks what they said.

**Search.** bge-m3 finds passages by meaning on this computer; the local model then chooses among the nearest. When nothing fits, the agent says the team will confirm.

**Models.** All files are in `voice-engine/models`, with versions, sizes and checksums in `voice-engine/models.json`. `tools/voice-service.mjs` checks them, starts all parts, restarts one that stops, and names missing or damaged files.

## Faults the new tests found and that were fixed

- A field a colleague filled in during a conversation could be replaced.
- Repeating an outdated value returned the earlier "saved" answer.
- "One minute", said while waiting, could still become a callback.
- The agent did not always use a remembered place when asked: 3 of 5 for one wording, 5 of 5 after the change.
- After a restart the first request took 17.8 seconds although the health check said ready.

## Measured results

| Check | Result |
|---|---|
| Complete CRM suite | 134 of 134 (119 existing, 15 new) |
| Voice engine suite | 11 of 11 |
| Phrases judged by the evidence rules (Kannada, English, Hindi) | 59 of 59, written by the developer |
| Search, 11 audit questions | 11 of 11 (7 at the audit) |
| Search, 26 questions, mostly Kannada, over 150 English facts: hours, services, prices, policies | 26 of 26, median 0.2 s; by words alone 5 of 26 |
| Questions with no answer in the documents | 3 of 4 correctly found nothing; one offered two loosely related passages |
| Spoken conversations, computer-made Kannada caller | 11 held; no invented detail saved as a fact |
| Reply delay | Median 1.2 to 3.3 s per conversation, on battery power. One conversation straight after a restart had 5.5 s; the cause was fixed and the repeat had 3.3 s |
| Model file check | 5 s first time, 0.2 s after |
| Start of all parts until ready | 14 to 19 s |
| A stopped part running again | Within 6 s |

The spoken conversations covered no budget, a price question, an approximate budget, a changed budget, a corrected place, recall, waiting, thinking it over, an unclear hour and a callback in ten minutes. Some were run before the last corrections. The faults seen in them are listed above and were repeated afterwards.

Only local connections were configured, with outside services switched off. A check of the model programs showed no connection to another computer. The internet connection itself was not cut this time, as it was during the audit.

## The required scenarios

All are in `tests/voice-evidence.test.mjs`, using a stand-in model that tries to save inventions: budget never mentioned, price question, exact, approximate and changed budget, amount proposed by the agent, remembered and corrected place, Kannada question about an English document, waiting, real callback, invented consent, no further contact, and conflicting statements. One test also submits a forged call result directly to the server.

## What remains

- **Mishearing.** Proof is only as good as the transcript. "Facebook ads" was heard as "Facebook cards" every time with this computer-made voice. That case is now marked for a person and kept out of the lead, but other mishearings will be recorded as heard. The quote lets staff notice.
- The rules know common wordings, not all. An unusual way to state a budget may be missed or lead to an extra question. The rules were written and tested by the same developer; real conversations are needed.
- A detail in Telugu, Tamil, Malayalam or Marathi has not been tested.
- **No native Kannada speaker has tested it.** The female voice's recorded consent is still unconfirmed.
- English and Hindi have no local voice.
- The service does not start with Windows by itself.
- No real telephone call has been made.

## Score changes

Same method as [VOICE-ENGINE-COMPLETION-MATRIX.md](VOICE-ENGINE-COMPLETION-MATRIX.md). The points are the developer's judgement.

| Requirement | Before | Now | Evidence |
|---|---:|---:|---|
| Permanently installed and starts by itself | 0 / 3 | 1.5 | Permanent folder, one command, recovery tested; not started with Windows |
| Answers correctly from facts and memory | 1 / 3 | 2 | Hours and place now right; not tested by people |
| Uses tools correctly | 1 / 2 | 1.5 | Wrong requests refused; the model still makes them |
| CRM task and records | 3.5 / 5 | 4.5 | Proof for every detail; mishearing remains |
| Finds the right document | 2 / 3 | 3 | 11 of 11, 26 of 26 |
| Local search by meaning | 0 / 2 | 2 | Running and measured |
| Reply delay | 1 / 2 | 0.5 | Slower than at the audit |
| Data truthfulness and long running | 1 / 2.5 | 2 | Tests above; no long run |
| Search by meaning without cloud | 0 / 1 | 0.5 | Local only; not repeated with the internet cut |
| **Total** | **67.5** | **75.5** | |

## Main files

`server/aivoice/`: `evidence.mjs` (new), `facts.mjs`, `tools.mjs`, `live.mjs`, `engine.mjs`, `calls.mjs`, `sessions.mjs`, `time.mjs`, `vectors.mjs`, `ai.mjs`, `index.mjs`, `export.mjs`. `drizzle/0011_voice_facts.sql`. `app/components/aivoice/` `kit.jsx`, `monitor.jsx`, `playground.jsx`; `app/voice-config.mjs`. `tools/voice-service.mjs`, `voice-engine/models.json`, `voice-engine/fetch_models.py`. Tests: `voice-evidence.test.mjs`, `voice-service.test.mjs`.
