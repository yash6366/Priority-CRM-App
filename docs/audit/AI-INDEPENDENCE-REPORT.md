# AI independence report

26 December 2026, commit `db5e653` on `main`. Fictional data only. This replaces the earlier independence figures for the present version.

**For Kannada with English words, listening, thinking and speaking all run on this computer, with no outside AI service.** English and Hindi agents still have no local voice.

## How it was tested

1. A second copy of the CRM and the voice engine was started. Any connection leaving the computer was refused and written down.
2. Each first tried an outside AI address on purpose (Sarvam, OpenAI). Both were refused, so the block worked.
3. The eight-turn spoken conversation in [VOICE-ENGINE-AUDIT.md](VOICE-ENGINE-AUDIT.md) was held. **No further attempt was logged.**
4. Windows' own connection list for the language, search, voice and CRM programs was read 152 times in 95 s. **Outside connections: 0.**

Limits: the language and search programs were watched, not blocked. A connection shorter than about 0.2 s could be missed. The Windows firewall was not changed.

## What runs locally

| Job | Model | Size on disk | Licence | Local |
|---|---|---:|---|---|
| Kannada listening | koyal-kn-120m, ONNX | 192 MB | CC BY 4.0, credit needed | Yes |
| Thinking | Gemma 4 E2B, 4-bit, on llama.cpp | 2.5 GB | Apache-2.0 | Yes |
| Kannada speaking | indic-tiny-tts | 97 MB | Code MIT, voices CC BY 4.0 | Yes |
| Search by meaning | bge-m3 | 606 MB | MIT | Yes |
| English and Hindi listening | whisper-small | 464 MB | MIT | Yes, weak for Hindi |
| English and Hindi speaking | none | | | **No** |

Files are in `voice-engine/models`. Exact versions and checksums are in `voice-engine/models.json` and are checked at each start.

## Does changing the provider really change the route?

With false keys and blocked connections:

| Choice (listen / think / speak) | Outside address tried |
|---|---|
| Local / local / local | None |
| Local / Gemini / local | generativelanguage.googleapis.com |
| Local / OpenAI / local | api.openai.com |
| Local / local / ElevenLabs | api.elevenlabs.io |
| Sarvam / OpenAI / Sarvam | api.sarvam.ai. The language step was not reached |

Failures were reported and nothing moved to another paid service by itself. No real outside provider was tested.

## How independent, as a figure

By the earlier method, verified local AI is **30 of 40 points, 75%** (71% at the first audit). The missing part is native listeners, English and Hindi voices, Hindi recognition and the unsafe answers. No missing point is caused by a hidden cloud service.

## What still comes from outside

Telephone calls need a carrier. The live website uses Vercel and its database host. WhatsApp, Instagram and Facebook use Meta. These are separate from AI independence.
