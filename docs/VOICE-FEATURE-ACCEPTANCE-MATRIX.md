# AI Voice: feature acceptance matrix

26 December 2026, branch `feature/ai-voice-integration`.

**No real call has been made, and Kavya's microphone test has not been completed.** One short microphone conversation with the demo agent Asha was held on 26 December 2026; it exposed the fault described below. Spoken tests used real local speech and language models with a *synthetic* caller voice. It is not ready for customers.

- **Live verification:** none, for every row.
- **Performance:** see the [performance report](VOICE-PERFORMANCE-REPORT.md).
- **Endpoint:** actions go to `POST /api/crm` ([API](ai-voice/API.md)). Server files are in `server/aivoice/`.
- **Verified working** means it works in automated tests and was used in the app or, where said, checked by tests only. All data was fictional.

## Conversation

| Feature | For | Runs on | Code · action | Needs | Permission | Stored | Automated tests | Tried by hand | Limits, what you must do | Status |
|---|---|---|---|---|---|---|---|---|---|---|
| Voice engine | Speech in, speech out, turn-taking | Server | `voice-engine/`, `live.mjs` · `/session` (private) | Pipecat 1.19.0 | Shared secret | Nothing | Engine tests; `voice-engine.test` | Real local models, synthetic caller | Docker image not built. One conversation at a time measured | IMPLEMENTED — AWAITING LIVE VERIFICATION |
| Playground | Talk to an agent by microphone | Web | `playground.jsx`, `sessions.mjs` · `session_start`, `/api/media/session` | Engine and three services | Test agents | `voice_sessions`; no audio | Token, origin, reconnect, failure | Spoken test in the browser with a synthetic voice in place of the microphone; interruption and reconnect tried | **A person must test it with a real microphone** | IMPLEMENTED — AWAITING LIVE VERIFICATION |
| Kavya | First lead qualification agent | Web, phone | `voice-config.mjs` · `agent_template` | As above | Edit agents | `voice_agents` | Full conversation with fake services | Acceptance scenario passed twice with a synthetic caller | Enter real services and prices. Free local voice, male or female. Human test pending | IMPLEMENTED — AWAITING LIVE VERIFICATION |
| Interruption | Customer can speak over the agent | Web, phone | `conversation.py`, `media.mjs` | Engine | — | Unspoken text dropped | Yes | 322 to 436 ms, synthetic | FreeSWITCH cannot stop a reply | IMPLEMENTED — AWAITING LIVE VERIFICATION |
| Kannada and mixed speech | Understand and speak it | Web, phone | `speech.py`, `evaluation/` | Local Kannada models | — | — | 20-sentence check, synthetic | Yes, synthetic | English words arrive in Kannada letters. Weak when others talk nearby. Real accents untested | IMPLEMENTED — AWAITING LIVE VERIFICATION |
| English speech | Understand and speak it | Web, phone | `speech.py` | Whisper; no local English voice | — | — | Fake services | Whisper heard English in the proof of concept; Kannada recognition also caught one English question | Speaking English well needs another voice service | PARTIALLY IMPLEMENTED |
| Hindi and other Indian languages | Understand and speak them | Web, phone | `voice-config.mjs` | A hosted service | — | — | Simulated text only | No | No local model. Needs an approved service and a fluent tester | SIMULATION ONLY |

## Agents and knowledge

| Feature | For | Runs on | Code · action | Needs | Permission | Stored | Automated tests | Tried by hand | Limits, what you must do | Status |
|---|---|---|---|---|---|---|---|---|---|---|
| Agent Builder, versions, on/off | Build, publish, restore, stop | Web | `index.mjs` · `agent_*` | None | Edit / publish agents | `voice_agents`, `voice_agent_versions` | Yes | Browser | — | VERIFIED WORKING |
| Knowledge Base | Documents, versions, review date | Web | `knowledge.mjs` · `knowledge_*` | None | Manage knowledge | `voice_knowledge_*` | Yes | Answered from a document in a spoken test | Scanned PDFs are not read | VERIFIED WORKING |
| Search by meaning | Find passages worded differently | Server | `vectors.mjs` · `knowledge_reindex` | Embedding service | Manage knowledge | Vectors in PostgreSQL | Fake service | No | Falls back to word search | IMPLEMENTED — AWAITING LIVE VERIFICATION |
| Actions in the CRM | Save needs, tasks, requests, opt-out | Server | `tools.mjs` | None | Agent settings | `voice_tool_calls` | Yes, with refusals | Task and requirements created in a spoken test | Playground writes to fictional leads only | VERIFIED WORKING |
| Blocked promises and prices | Nothing invented is spoken | Server | `engine.mjs`, `live.mjs` | None | — | Shown in the test | Yes | One sentence held back in a spoken test | Catches amounts and promises, not every wrong statement | PARTIALLY IMPLEMENTED |

## Calls and campaigns

| Feature | For | Runs on | Code · action | Needs | Permission | Stored | Automated tests | Tried by hand | Limits, what you must do | Status |
|---|---|---|---|---|---|---|---|---|---|---|
| Simulated calls and campaigns | Practise without calling | Web | `calls.mjs` · `campaign_*`, `call_place` | None | Campaigns, calls | `voice_calls`, queue | Yes | Browser | Text only, no sound | SIMULATION ONLY |
| Automatic calling | Calls start from seven kinds of event | Server, web | `auto.mjs`, `auto.jsx` · `auto_*` | None for simulation | Settings; owner for real calls | `voice_call_queue` | `auto-calling.test` | Browser, simulation. One spoken run over a simulated phone line | [Not tested on a real line](VOICE-AUTOMATIC-CALLING.md#what-was-tested) | IMPLEMENTED — AWAITING LIVE VERIFICATION |
| Consent, do-not-call, hours, limits | Refuse calls that are not allowed | Server | `calls.mjs` · `consent_*`, `suppression_*` | None | Consent | `voice_consents`, `voice_suppression_list` | Yes | Browser | Not proof of legality. A misheard opt-out is missed | VERIFIED WORKING |
| Exotel, Twilio, Plivo | Real calls | Server | `telephony.mjs`, `hooks.mjs` | Your account | Settings, owner approval | `voice_calls`, events | Mocks | No | Account, approved number, supervised test | IMPLEMENTED — AWAITING LIVE VERIFICATION |
| Asterisk, SIP trunk | Real calls without a cloud provider | Server | `telephony.mjs` | Your PBX and trunk | Settings, owner approval | Same | Mocks | No | Dial plan has never been run | IMPLEMENTED — AWAITING LIVE VERIFICATION |
| FreeSWITCH | Same | Server | `telephony.mjs` | Your PBX | Same | Same | Mocks | No | You must add a script that plays replies | PARTIALLY IMPLEMENTED |
| Live real calls | Call customers | All | — | Everything above | Owner approval | — | — | No | No provider account, server or legal confirmation yet | BLOCKED |
| AI on a phone's own SIM | — | Android | — | — | — | — | — | — | Android does not give apps the call audio | NOT APPLICABLE |

## After the call

| Feature | For | Runs on | Code · action | Needs | Permission | Stored | Automated tests | Tried by hand | Limits, what you must do | Status |
|---|---|---|---|---|---|---|---|---|---|---|
| Call history, transcripts, summaries | Review conversations | Web, Android | `index.mjs` · `calls`, `call_get`, `transcripts` | None | View, transcripts | `voice_transcripts`, `voice_summaries` | Yes | Browser | Summaries are marked as AI-generated until reviewed | VERIFIED WORKING |
| Translation | English or Kannada beside the original | Web | `index.mjs` · `transcript_translate` | Language model | Transcripts | Beside the original | Yes | One conversation, local model | Machine translation | VERIFIED WORKING |
| Call Intelligence | Unanswered questions, objections, next step | Web | `index.mjs` · `intelligence` | None | Transcripts | Calculated | Yes | Page opened; no real conversations to judge | Simple rules, no mood detection | VERIFIED WORKING |
| Recordings | Private playback, expiry | Web, Android | `index.mjs` · `recording_*` | Storage | Recordings | `voice_recordings` | Yes | Browser, earlier | 4 MB per file. Playback not tried on Android | VERIFIED WORKING |
| Appointments | Request, then a person confirms | Web, Android | `index.mjs` · `appointment_decide` | None | View, edit tasks | `voice_appointments` | Yes | Requested in a simulated call | No calendar connection | VERIFIED WORKING |

## Running it

| Feature | For | Runs on | Code · action | Needs | Permission | Stored | Automated tests | Tried by hand | Limits, what you must do | Status |
|---|---|---|---|---|---|---|---|---|---|---|
| Overview, switches, service health | See and stop things | Web | `index.mjs` · `overview` | None | View, settings | Settings, audit log | Yes | Browser, light, dark and phone width | — | VERIFIED WORKING |
| Provider Management | Connect, test, approve, switch off | Web | `ai.mjs`, `index.mjs` · `provider_*` | None | Settings; owner approves | `voice_providers`, encrypted | Yes | Connection tests passed for local services | — | VERIFIED WORKING |
| Hosted speech and language services | Sarvam, ElevenLabs, Gemini, OpenAI-compatible | Server | `ai.mjs`, `speech.py` | Paid accounts | Owner approval | Usage | Mocks or not at all | No | No account used | IMPLEMENTED — AWAITING LIVE VERIFICATION |
| Usage, costs, limits | Estimate and cap spending | Web | `usage.mjs` · `ai_usage`, `billing` | Your prices | Usage and invoices | `voice_ai_usage` | Yes | Real usage of local services shown | Estimates until a provider confirms | VERIFIED WORKING |
| Android | Overview, qualified customers, calls, summaries, transcripts, tasks, appointments, requests, campaigns, service state | Android | `AiVoice.kt`, `AiVoiceScreens.kt` · `mobile`, `call_get` | None | Same as web | Encrypted copy, no transcripts or audio | 34 unit, 24 device | Emulator, synthetic data | Not on a physical phone. English only | VERIFIED WORKING |
| Permissions, workspaces | Each person and client sees only their own | All | `index.mjs` | None | 15 permissions | Keys and triggers | Yes | Browser, three roles, earlier | No outside penetration test | VERIFIED WORKING |
| Database update | Add tables without changing records | Server | `0009`, `0010` | None | — | — | On a database with data | No | Try on a copy first | VERIFIED WORKING |
| Calendar connection | Check real availability | — | — | — | — | — | — | — | Clashes between requests are refused | NOT IMPLEMENTED |
| Meta lead forms | Leads straight from Facebook and Instagram | Server | `hooks.mjs` · `/api/hooks/lead` | Meta app, Page token | Settings | Lead, consent | Scripted Meta | No | Meta permission and a public address | IMPLEMENTED — AWAITING LIVE VERIFICATION |
| Direct Google lead forms | Leads without a connector | — | — | — | — | — | — | — | Use the signed lead address | NOT IMPLEMENTED |
| One-click erasure of a person | Privacy request | — | — | — | — | — | — | — | Manual steps in the security guide | NOT IMPLEMENTED |

## Test results

| Check | Result |
|---|---|
| Server and web, full suite | 119 of 119 passed |
| Voice engine | 11 of 11 passed |
| Web and server build | Passed |
| Android unit tests, both variants | 34 of 34 passed each, also before; no Android code changed |
| Android device tests, emulator, Android 16 | 24 of 24 passed |
| Android lint | Passed |

Not run: Docker image, signed Android releases, a physical phone, load, several conversations at once, and anything with a hosted provider.

## Kavya's acceptance scenario

Run once in the browser Playground, and twice by a script that connects to the CRM the same way the browser does.

| Step | Result |
|---|---|
| Sign in, open the Playground, choose Kavya and services | Done in the browser |
| Speak Kannada by microphone | **Synthetic voice only** |
| Hear generated Kannada | Audio generated and played; nobody has judged how it sounds |
| Switch between Kannada and English | One English question was understood and answered in mixed Kannada |
| Interrupt; playback stops | Done |
| Ask about a service; answer comes from the document | Done: website design, three weeks |
| Ask an unknown price | No price invented. She asked for the budget instead of saying that she did not know |
| Give requirements; customer record updated | Done: city filled in, note added. A service already on the record is not overwritten |
| Ask for a call; real task created | Done: tomorrow, 11:00 India time |
| End, review transcript, summary, delays, usage | Done |

**The milestone is not complete until a person does it with a microphone.** Live telephone testing should wait for that.

## Found and fixed in the last round

- **Kannada and Hindi questions missed answers written in English documents**, such as office hours. The workspace's own model now chooses the passages (never a paid one), with word search behind it.
- The agent avoided direct questions, forgot what the customer had said, and answered a question about price with a question about budget. It now answers first, can look up the customer's own words, and says by fixed rule that the team will confirm a price no document states.
- **The agent could save facts the customer never said**, such as a budget of "ten thousand per month". Details, and times for calls or visits, are now saved only when they can be traced to the customer's own words, in Kannada, Hindi or English.
- Budgets said in words, such as "25 thousand", were not saved by the automatic note.
- **In a microphone conversation on 26 December 2026 the agent said an appointment request was registered, and nothing was saved.** Speech recognition writes "appointment" in Kannada letters, which the CRM did not recognise, and it did not catch the false sentence. Now the request is recorded, a missing day or time is asked for, and a request without a clear time still becomes a task. Before that, sentences claiming it was done are blocked, in Kannada, English and Hindi. Other languages are not covered by this check.
- "Do not call me" in everyday spoken Kannada (ಕಾಲ್ ಮಾಡ್ಬೇಡಿ) was missed by the fixed opt-out rule.
- Kannada day names and the numbers seven, eight and nine were not understood in times.
- Automatic notes could describe the agent's own business or services as the customer's.
- On a real call, a city or service the customer named was lost from the lead unless the agent had a question for it. Playground tests hid this.
- Clearing an optional provider setting kept the old value.
- The local model said it had saved requirements and had not. The CRM now extracts and saves them itself.
- It mistook the callback time for the project start. Such dates are now dropped.
- AI Voice field labels were too faint in the dark theme, and a badge was cut off on phones.
- The simulated-call window said a fictional customer's record would not change, although it does.

## Before the first real call

1. A Kannada speaker completes [Kavya's test](VOICE-PLAYGROUND-GUIDE.md#kavyas-first-test).
2. Your real services and prices. If Kavya uses the free female voice, a reply from IISc about the speaker's consent.
3. A server that stays on, with HTTPS and the voice engine.
4. A provider account with approved numbers. For Exotel, also AgentStream.
5. The [compliance checklist](VOICE-COMPLIANCE-CHECKLIST.md), confirmed by the operator or a lawyer.
6. The owner's spending limits and approval in the CRM.
7. One supervised call to a phone you own ([steps](VOICE-TELEPHONY-GUIDE.md#steps-for-any-provider)).
