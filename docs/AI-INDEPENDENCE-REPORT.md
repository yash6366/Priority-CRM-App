# AI independence report

> **Update, later on 26 December 2026:** word check, confirmations, service control and new measurements are in [VOICE-OPERATIONAL-READINESS-REPORT.md](VOICE-OPERATIONAL-READINESS-REPORT.md). Current score: 77%, verified local AI 76%.

26 December 2026, commit `d9d699c`.

**For Kannada, the voice engine runs without Sarvam AI, OpenAI, ElevenLabs, CallQuants, Gemini or any other outside AI service. This was verified with outside connections blocked.** English and Hindi agents, and knowledge search by meaning, are not independent yet because no local model is installed for them.

## Isolation test

1. The voice engine and CRM were started without any cloud key.
2. Inside each program, every attempt to look up or connect to another computer was refused and written down. Only this computer's own addresses were allowed.
3. Each program first tried an outside AI address on purpose, to prove the block worked. Both attempts were refused and logged.
4. A full conversation was held: speech in, reasoning, speech out, interruption, knowledge and a CRM task.
5. Separately, the Windows connection list for the engine, CRM and model server was read 559 times during that conversation and 223 times during the capacity test.

| Check | Result |
|---|---|
| Conversation completed | Yes |
| Outside attempts, apart from the two deliberate ones | **None** |
| Outside connections seen by Windows | **None** |
| Paid service used without approval | No |

Limits: the language model server was watched through Windows but not blocked. A connection shorter than about a quarter of a second could be missed by the Windows check. The Windows firewall was not changed.

## Do the three modes change real behaviour?

The engine was given each combination with false keys while blocked, and the addresses it tried were recorded.

| Mode | Recognition / reasoning / voice | Outside address tried | What happened |
|---|---|---|---|
| A. Local | local / local / local | none | Answered in 2.1 s |
| B. Hybrid | local / Gemini / local | generativelanguage.googleapis.com | Reported failure; the local voice apologised |
| B. Hybrid | local / OpenAI / local | api.openai.com | Reported failure; the local voice apologised |
| B. Hybrid | local / local / ElevenLabs | api.elevenlabs.io | Reported failure |
| C. Cloud | Sarvam / OpenAI / Sarvam | api.sarvam.ai | Reported failure |

Switching changes the actual destination, not just a setting. **Mode A is verified for Kannada. Modes B and C are IMPLEMENTED BUT UNVERIFIED**: no real key was used, so no cloud service has been shown to work. In mode C the OpenAI address was not reached because speech failed first.

These tests were made at the voice engine. The CRM's rules for choosing a provider are covered by its automated tests.

## Fallback

- Nothing switches by itself to a service the owner did not name (`server/aivoice/calls.mjs:85`).
- An outside service needs both the installation switch and the owner's approval (`calls.mjs:79`).
- Tests: "a fallback is used only when the owner named it" and "paid services: approval, price, limits, estimates and the master switches". Both passed.

## Remaining dependencies

| Dependency | Needed? | Purpose |
|---|---|---|
| Exotel, Twilio, Plivo or a SIP line | Yes, for telephone calls | Connects to ordinary phone numbers. Not AI |
| Hugging Face | Once | Downloads the models |
| Database and web hosting | Depends on the installation | Can be your own server. Not AI |
| Sarvam, ElevenLabs, OpenAI, Gemini | No | Optional |
| Older CRM text features (`server/ai-features.mjs`, `server/agent.mjs`) | Optional | Use OpenAI or the Neon AI gateway when a key is set. The voice engine does not use them. A local option exists for recordings and call analysis (`server/local-ai.mjs`); it was tested only with stand-ins |
| CallQuants | No | No connection to it was found in the source |

The `sarvamai` and `openai` packages are installed with the engine. Installing a package does not make a connection.
