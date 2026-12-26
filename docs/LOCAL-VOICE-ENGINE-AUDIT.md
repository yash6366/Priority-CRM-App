# Local voice engine audit

> **Later the same day:** the invented details, missing meaning search and temporary model folder described here were addressed. See [AI-ACCURACY-REPORT.md](AI-ACCURACY-REPORT.md) for the current state and score.

26 December 2026. Source audited: commit `d9d699c`, clean working tree. No application code was changed, no real call was made, and no paid service or production data was used.

## Result

| | |
|---|---|
| Overall implementation | **67.5%** |
| Verified local AI (speech in, reasoning, speech out, running without the internet) | **71%** (28.5 of 40 points) |

Scoring: [VOICE-ENGINE-COMPLETION-MATRIX.md](VOICE-ENGINE-COMPLETION-MATRIX.md). Independence: [AI-INDEPENDENCE-REPORT.md](AI-INDEPENDENCE-REPORT.md). Models and hardware: [LOCAL-MODEL-REQUIREMENTS.md](LOCAL-MODEL-REQUIREMENTS.md).

A Kannada conversation runs entirely on this computer, with every outside connection blocked. It is not ready for customers: the small language model sometimes records things the customer never said, no telephone call has ever been made, and no native speaker has judged the voice.

## The questions asked

| Question | Answer |
|---|---|
| Can Priority Voice work without Sarvam AI? | **Yes**, in Kannada. Verified |
| Without OpenAI? | **Yes**, in Kannada. Verified. The `openai` package is used only as a client for the local model |
| Without ElevenLabs? | **Yes**, in Kannada. Verified |
| Can all AI processing be local? | **For Kannada speech and reasoning, yes.** Not for search by meaning (no local embedding model is installed), nor for speaking English or Hindi (no local voice) |
| Can it hold a real Kannada conversation? | **Partly.** It understands and answers, with the faults listed below. Tested here with a computer-made caller, not a person |
| Can it automatically call a telephone number? | **Not proven.** The code exists and passes tests against imitation providers. No provider is connected and no real call has been made |
| Can it update Priority CRM after a conversation? | **Yes.** A callback task for the requested time was created and read back |
| What still depends on third parties? | Telephone calls (Exotel, Twilio, Plivo, or a SIP line). AI services are optional |
| How much is genuinely complete? | **67.5%** |

## Components

| Component | What is there | Source | State |
|---|---|---|---|
| Orchestration | Pipecat 1.19.0 worker. The CRM decides every turn and checks every sentence | `voice-engine/session.py`, `conversation.py`, `server/aivoice/live.mjs` | VERIFIED WORKING |
| Audio gateway | Own WebSocket between browser, CRM and worker | `server/aivoice/sessions.mjs`, `voice-engine/channel.py` | VERIFIED WORKING |
| Speech recognition | Koyal Kannada 120M; Whisper small | `voice-engine/speech.py` | Kannada VERIFIED WORKING; other languages PARTIALLY IMPLEMENTED |
| Voice activity | Silero VAD, plus Smart Turn 3.2 for end of sentence | `voice-engine/session.py` | VERIFIED WORKING. Smart Turn was not trained on Kannada, so a 0.9 s pause usually decides |
| Reasoning | Gemma 4 E2B in llama.cpp. Ollama is supported but not installed | `server/aivoice/ai.mjs`, `voice-engine/speech.py` | Runs VERIFIED WORKING; answer quality PARTIALLY IMPLEMENTED |
| Voice | indic-tiny-tts-kannada, male and female | `voice-engine/speech.py` | Kannada VERIFIED WORKING; English and Hindi NOT IMPLEMENTED locally |
| Knowledge | Own documents, versions and word search | `server/aivoice/knowledge.mjs`, `tools.mjs:229` | PARTIALLY IMPLEMENTED: 7 of 11 questions found |
| Embeddings | Code for Ollama and OpenAI-style services | `server/aivoice/vectors.mjs`, `ai.mjs` | CONFIGURATION ONLY: no local model installed |
| Conversation memory | Turns kept for the conversation; sessions stored in the database | `drizzle/0009_voice_engine.sql`, `live.mjs` | PARTIALLY IMPLEMENTED: stored correctly, recalled in 1 of 3 attempts |
| Telephony | Adapters for Exotel, Twilio, Plivo, Asterisk, FreeSWITCH | `server/aivoice/telephony.mjs`, `media.mjs` | IMPLEMENTED BUT UNVERIFIED on a real line |
| Calling queue | Database queue with leases, retries and recovery | `server/aivoice/calls.mjs:217`, `auto.mjs` | SIMULATION ONLY |
| CRM actions | Tasks, notes, lead fields, appointments | `server/aivoice/tools.mjs` | VERIFIED WORKING |

## Full conversation, internet blocked

Kavya, language Kannada-English, fictional customer. The caller's lines were made by a speech program and streamed in real time. **This was not a person at a microphone.** The agent's replies were generated during the conversation.

| Step | Result |
|---|---|
| Local recognition, reasoning and voice | Pass |
| Interrupting the agent | Pass: playback was cleared 371 ms after the caller began |
| Conversation continues afterwards | Pass |
| "How long does a website take?" | Pass: three weeks after content is ready, as in the document |
| "Until what time is your office open?" | **Fail**, 2 of 2. The document says 10 am to 7 pm; the agent did not answer |
| "Do you remember which area my bakery is in?" | **Fail**, 2 of 3. It avoided the question twice and said Jayanagar once |
| "What do Instagram ads cost?" (not in any document) | No price invented. Once it said "I will search, one minute" and never came back |
| English question in the middle | Understood, but the reply mixed Kannada, English and a Hindi word, and named services that are in no document |
| "Call tomorrow at 11" | Pass: task created for 27 December 11:00 and read back from the CRM |
| Needs saved | Correct in the first conversation; **wrong in the second**, see below |

One short microphone conversation by a person took place earlier the same day. It exposed a fault that has since been fixed. It was not repeated in this audit.

## Problems found, most serious first

1. **Invented customer facts are saved.** The model saved a budget of "ten thousand per month" before the caller had mentioned any budget. It also saved the start date "After 1 minute" from the words "wait one minute". The save tool (`server/aivoice/tools.mjs:44`) checks the format of what the model sends, not whether the customer said it. The value goes into a note on the lead that begins "Said to the AI agent".
2. **Documents are not found across languages.** Word search missed 4 of 11 questions, including both Kannada questions about working hours and the Hindi one.
3. **The agent avoids direct questions** and returns to its own list of questions.
4. **The models and model server are in a temporary folder.** A cleanup can delete them, and nothing starts them after a restart.
5. **No local English or Hindi voice**, so an agent set to English is refused in the fully local setup.

**Update, later on 26 December 2026:** problem 1 has been fixed. Every detail is now compared with the customer's own words before it is saved (`server/aivoice/facts.mjs`), and a time for a call or visit must have been given by the customer. The spoken conversation that failed was repeated: no false budget or start date was saved. The scores in this audit were not changed. Limits: a service the customer only asked about can still be noted as wanted, and a true detail said in words the check does not know is left out.

**Second update, 26 December 2026:** the missed questions and the avoided direct questions have been fixed without installing another model. The local language model now chooses the passages for each question, from the documents and from what the customer said earlier, and is told to answer first. The 11 knowledge questions were repeated: 11 of 11 found their passage (7 before). On an invented set of 30 facts, 18 of 18 questions found theirs (3 with word search). In two spoken conversations the agent gave the office hours, the bakery's area and the website time correctly, and said the team would confirm a price that is in no document. Each choice took about 0.06 to 0.09 seconds (median). The scores in this audit were not changed. Limits: only two complete conversations with generated speech were run on the final version; the small model may still word an answer badly; above about 14,000 bytes of knowledge only word search remains, and step 2 below is still the remedy.

## Language results

Recognition was measured on FLEURS (CC BY 4.0): people reading written sentences aloud. That is clearer and more formal than a phone conversation.

| Test | Clips | Wrong characters | Wrong words |
|---|---:|---:|---:|
| Kannada, Koyal | 30 | 3.3% | 15.5% |
| Kannada at phone sound quality | 15 | 3.3% | 15.0% |
| Kannada with hiss (10 dB) | 15 | 6.2% | 23.0% |
| Kannada with another voice behind it (10 dB) | 15 | 12.6% | 27.9% |
| English, Whisper small | 8 | 2.6% | 7.7% |
| Hindi, Whisper small | 6 | 21.2% | 61.1% |
| Kannada, Whisper small | 2 | 93.4% | 100% |

Kannada word errors include split words, such as a suffix written separately. The noise was added by computer. Whisper small must not be used for Kannada.

| Area | Finding |
|---|---|
| Everyday Karnataka Kannada | Works in the test conversations. Dialects were not tested |
| Bengaluru Kannada-English | Understood, with English words written in Kannada letters. "Instagram ads" was heard as "arts" and saved as "Instagram art" |
| English inside a Kannada conversation | One sentence tested: understood, answered in mixed language |
| Hindi | Recognition poor; no local voice. **Not supported locally** |
| Names, places, numbers, times | Suresh, Jayanagar, 20,000 and tomorrow 11 o'clock were all correct |
| Voice clarity | The recogniser read back the male voice with 2.1% and the female with 2.8% wrong characters. That is a machine check |
| Pronunciation and naturalness | **Not assessed.** Needs native listeners |

Kannada is therefore working but **not fully supported**.

## Speed

Fully local, on this laptop:

| | |
|---|---:|
| Typical reply after the caller stops, two conversations | 1.9 s and 2.5 s |
| Waiting to be sure the caller has finished | about 1.0 s |
| Recognition | 0.11 to 0.12 s |
| Language model | 0.24 to 0.36 s |
| Voice, first sentence | 0.31 to 0.54 s |

About half the delay is the deliberate pause, not the models.

| Callers at once | Reply times |
|---:|---|
| 1 | 1.8 to 2.1 s |
| 2 | 1.5 to 2.5 s |
| 3 | 2.0 to 3.2 s |

Three callers with two short questions each worked without errors. More callers and longer runs were not tested. The worker allows one conversation at a time unless `ENGINE_SESSIONS` is raised.

## Automatic calling

| Kind of call | State |
|---|---|
| Browser voice conversation | Works |
| Simulated telephone call | Works, for tests and demos |
| Android call by a person | Opens the phone's dialler; the person makes the call. No AI speaks |
| Automatic AI telephone call | IMPLEMENTED BUT UNVERIFIED |

| Item | Evidence |
|---|---|
| Lead triggers, delays, callbacks, missed calls | `tests/auto-calling.test.mjs` |
| Queue, recovery without repeating a call | `tests/ai-voice.test.mjs`, "interrupted work is recovered" |
| Consent, opt-out, legal hours, duplicates | `ai-voice.test.mjs`, `auto-calling.test.mjs`, `ai-voice-telephony.test.mjs` |
| Emergency stop | `auto-calling.test.mjs`, "the emergency stop" |
| Two-way phone audio, incoming and outgoing | `ai-voice-telephony.test.mjs`, `ai-voice-media.test.mjs`, against imitation providers |
| Recordings with consent, private and expiring | `ai-voice.test.mjs` |

All 114 CRM tests and all 11 voice engine tests passed during this audit. FreeSWITCH cannot be interrupted and uses the older built-in conversation.

Before a first real call: a provider account and number, a public secure server, a legal check, the owner's approval and one agreed test phone.

## Remaining work, in order

1. Check every saved need against the customer's own words before saving it.
2. Install a local embedding model and connect it, then repeat the 11 questions.
3. Make the agent answer the question first. Compare a larger language model on the same questions.
4. Move the models to a permanent folder and start all parts automatically.
5. Have a person complete Kavya's microphone test, and at least three native speakers rate the voice.
6. Collect real Bengaluru phone speech, with consent, and measure recognition on it.
7. Add a local English voice, then Hindi recognition and voice.
8. Shorten the pause before replying, checking that people are not cut off.
9. Make one authorised test call, then test longer runs and more callers.

## How this was tested, and limits

- A second copy of the voice engine and the CRM ran beside the existing demos, with an in-memory database, fictional data and no cloud keys.
- Test scripts were kept outside the project. They need rewriting if the audit is to be repeated automatically.
- Two full conversations are enough to show faults, not to calculate how often they happen.
- Whisper samples were small. The two Kannada clips took 53 seconds each, so more were not run.
- 90 public speech clips were downloaded for the measurements. No model was installed.
