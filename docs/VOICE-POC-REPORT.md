# Voice engine proof of concept

25 December 2026. Pipecat 1.19.0, run in an isolated workspace outside this repository with pinned packages, throwaway tokens and fictional text. No hosted service, paid account, production data or phone call was used.

## What this proves and what it does not

| Claim | Status |
|---|---|
| Real speech recognition, language model and speech output run together, in Kannada, on one laptop with no hosted service | Shown |
| The caller can interrupt, and speech stops | Shown |
| Failures, busy limits, wrong tokens and lost connections are handled | Shown |
| A **person** can hold a conversation through a microphone | **Not shown.** Every caller voice here was synthetic: the Kannada voice model or Windows' English voice |
| Speech is recognised with real accents, noise or a poor microphone | **Not shown** |
| Any hosted provider, Exotel or SIP works | **Not shown.** No account was used and no call was made |

The choice of Pipecat rests on this evidence. Readiness for customers does not follow from it.

## Set-up

- Laptop: Ryzen 7 7445HS, 15.3 GB memory, RTX 4050 with 6 GB. Windows 11, Python 3.12.16.
- Recognition: Koyal Kannada 120M (processor). Alternative: Whisper small (processor).
- Language model: Gemma 4 E2B, 4-bit, through llama.cpp on the graphics card.
- Speech output: Indic Tiny TTS Kannada, male voice (processor).
- The CRM side was played by a test client that answered the same questions the real CRM answers.

## Measurements

"Reply" is from the end of the caller's last word to the first sound of the answer.

| Test | Result |
|---|---|
| Reply, real language model, 16 turns | 1,743 ms fastest, **1,878 ms median**, 2,257 ms slowest |
| Stopping when interrupted, 4 tries | 322 to 368 ms after the caller starts |
| Recognition, sentences of 1.5 to 4.9 s | 105 to 247 ms |
| Speech output, same sentences | 153 to 300 ms, first one 1,070 ms |
| Worker memory | 824 MB idle after start, 2,077 MB after Whisper was also loaded |
| Memory over 12 conversations | 2,074 MB before, 1,595 MB after: no growth seen |
| Graphics memory in use on the machine | about 1.45 GB |

About half of the reply time is waiting to be sure the caller has finished. Pipecat's turn model rarely recognised the end of a Kannada sentence, so silence usually decides. With the default of 3 s, replies took 4.1 to 4.5 s; at 1.4 s, 2.3 to 2.7 s; at 0.9 s, the figures above. A shorter wait risks cutting in while someone is thinking, and only real callers can show whether 0.9 s is right.

These are one laptop's figures with one conversation at a time. They say nothing about several simultaneous calls, phone lines or hosted providers.

## Failures and boundaries

| Test | Result |
|---|---|
| No token, wrong token, or a connection from a web page | Refused, 403 |
| Second conversation at the limit | Refused, code 4429 |
| Language model fails | Reported after 1.7 s; the caller hears a polite sentence and the conversation ends |
| CRM stops answering | The caller hears the same sentence; ended after 11 s |
| Unknown provider | Clear message, closed |
| Caller disappears | Place free again after 41 ms |
| Time limit reached | Ended |

## Weaknesses found

1. **The small language model does not use tools reliably.** Asked "ನಾಳೆ ಬೆಳಿಗ್ಗೆ 11 ಗಂಟೆಗೆ ಕರೆ ಮಾಡಿ" (call me tomorrow at 11), it said it would create a task and did not, in every run. The CRM now records such requests itself and blocks sentences that claim something was arranged when nothing was.
2. **Whisper small returned nothing for either Kannada sentence** within the test's 8 seconds. It transcribed English, although it split "Hello, I run a bakery…" at the pause and answered after "Hello." It is offered for English, not as a Kannada fallback.
3. English words come back in Kannada script ("ಇನ್ ಸ್ಟಾಗ್ರಾಂ ಅಟ್ಸ್" for "Instagram ads"). Knowledge search maps the common ones; names and rarer words will be missed.
4. The model once claimed a service without a source. The CRM checks amounts and promises, but it cannot catch every invented statement.
5. The first request after a cold start took up to 46 s, so models are warmed up at start.
6. The local voice is male only; the model's documentation does not show consent for its female voice. **Kavya therefore needs another voice service, approved by the owner, for a female voice.** *Update, 26 December 2026: IISc's terms were found, and the female voice is now an option. See [the two Kannada voices](../voice-engine/THIRD-PARTY.md#the-two-kannada-voices).*

## Provider switching

Recognition was switched between Koyal and Whisper by configuration alone. The language model was switched between llama.cpp and a scripted test server the same way. No hosted provider was switched to.

## Still needed to finish the proof

A person who speaks Kannada talks to the agent through the CRM's Playground page with a real microphone, and notes recognition errors, naturalness and whether it cuts in.
