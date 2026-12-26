# Human conversation and operational readiness: report

26 December 2026. Fictional data on this computer only: no real call, no paid service, no production database, nothing deployed. Live calling stays off. Follows [AI-ACCURACY-REPORT.md](AI-ACCURACY-REPORT.md).

## Result

| | Before | Now |
|---|---:|---:|
| Overall implementation | 75.5% | **77%** |
| Verified local AI | 76% | **76%** (30.5 of 40) |

The software work asked for is done and tested. The score rises little because most missing points need people or a real telephone: native speakers, a real call, and English and Hindi voices. **It is not ready for customers.**

**Real human conversations held in this round: 0.** Every conversation below used a computer-made Kannada caller. The recognition figures use recordings of real people reading aloud, which is not the same as a conversation.

## "Facebook ads" heard as "Facebook cards"

The Kannada recogniser itself makes this mistake. It has no setting for expected words. `voice-engine/vocabulary.py` now looks at the same sound again: when a phrase resembles a known term, it measures how well the sound fits that term. If it fits about as well, the agent asks: "Facebook Ads ಅಂತ ಹೇಳಿದ್ರಾ?"

- The words that were heard are never changed. The likely term is stored and shown beside them.
- Only the customer's yes makes the term a fact. Without an answer it is marked "please check" and kept out of the lead.
- The list is in `app/voice-vocabulary.mjs`: the agency, 14 services and 39 places. More names can be added per agent as `Gowri Silks = ಗೌರಿ ಸಿಲ್ಕ್ಸ್`.

| Check (computer-made voices unless stated) | Quiet | Telephone band |
|---|---:|---:|
| Terms recognised at once, of 60 | 38 | 30 |
| Found again from the sound | 20 | 22 |
| Not found | 2 | 8 |
| Similar words that would cause a needless question, of 40 | 1 | 2 |
| Needless questions in 30 recordings of real people | 0 | not measured |

The extra time is about 0.06 s for a short sentence. Newer open Kannada models exist (IndicConformer, Koyal 600M, Indic Transcribe, BuzzASR). None documents a way to give it expected words. None was downloaded or compared, because that needs approval.

## Recognition of real Kannada speakers

30 recordings of people reading aloud from the public FLEURS collection, 515 words. The conditions were added by computer.

| Condition | Words wrong | Letters wrong |
|---|---:|---:|
| As recorded | 15.5% | 3.2% |
| Telephone band | 18.4% | 4.1% |
| 25% faster | 17.1% | 3.5% |
| 20% slower | 15.9% | 3.1% |
| Steady noise, 10 dB | 21.7% | 5.7% |
| Another person talking, 10 dB | 28.7% | 11.7% |

Kannada joins endings to words, so one wrong letter often makes a whole word wrong. Accents, natural speech and mixed Kannada and English are not covered by these recordings.

## What the agent now confirms

| Detail | What happens |
|---|---|
| Budget | Read back once. A correction is read back again. "No" removes it |
| Phone number | Needs ten digits, may come in two parts, is repeated in two halves |
| Name | Read back |
| Service or place that was unclear | "Did you say …?" |
| Appointment | The understood day and time are repeated. Nothing is requested before a yes |
| Callback | The understood time is repeated |
| Payment | Never recorded as promised or paid. Passed to a person |
| No more calls | Clear: obeyed at once. Unclear, such as "don't call now": asked, and left for a person |
| Consent | Cannot be set by the AI at all |

Name and phone number are shown to staff but never written over the lead. The screen shows "Customer confirmed" with the line of the yes. The rules are in `server/aivoice/confirm.mjs` and use no model.

## Speed and voice

| | Before | Now |
|---|---:|---:|
| Usual reply, per conversation | 2.5 and 3.3 s | 0.9 to 1.5 s (six conversations) |
| Slowest single reply in the last two conversations | | 2.4 s |
| Cold start until all three parts answered a real request | 14 to 19 s | 10, 13 and 19 s |
| A stopped language model answering again | 6 s | 7 s |

On this laptop, on battery. What made the difference: a shorter wait after a finished sentence (0.5 s, otherwise 0.9 s), separate memory for conversation, facts and notes, reading instructions during the greeting, and keeping the graphics card awake while someone talks.

The voice now says "sure", "wrong", "callback", "ads", "priority" and "agency" better, and reads phone numbers in two halves. This was checked by letting the recogniser listen. **No native speaker has judged the voice, so nothing is claimed about how natural it sounds.** No other local voice was compared.

## Local AI service

Settings, **Local AI** (owner only) shows each part, memory, graphics card, model files and what happened, with Start, Stop and Restart. "Ready" means that a real request was answered.

| Tested on the running service | Result |
|---|---|
| Ended the language model by force | Back and ready in 7 s |
| Second start | Refused before anything started |
| Stop, then start | All parts returned |
| Service away | The rest of the CRM works; the screen says what to do (automated test) |
| A copy left behind after a crash | Cleaned up at the next start. Written, not tried |

**Later the same day the owner approved starting it at Windows sign-in.** The task was set up and started through Windows: all parts ready in 12 s, a second start ignored, no window, and a spoken conversation worked. A real restart of the computer has not been tried. The score is unchanged until it has. See [VOICE-ENGINE-DEVELOPMENT.md](VOICE-ENGINE-DEVELOPMENT.md).

## Faults found by trying it, now fixed

- **The speech log held what people said**, and the agent's instructions, on this computer. It now holds neither. Logs from before this change still do; they are in `voice-engine/runtime/logs`, outside Git.
- The first conversation with the word check never started: a lock waited for itself. A start is now also given up after 60 seconds.
- Two older calling tests failed when "tomorrow" was a Sunday. The tests were wrong, not the program.

## Tests by native speakers

**Native Speakers** in AI Voice lists 12 situations: Bengaluru and village Kannada, mixed, fast, slow, noise, other people talking, interrupting, correcting, prices, appointments and refusing calls. After a microphone conversation the speaker corrects each line to what they really said, marks saved details right or wrong, and gives five marks. The CRM works out the errors.

People and computer voices are counted apart, and only native speakers count. Until they accept the agent, Kannada **cannot be marked as tested for real calls**. The proposed limits: 5 speakers, 2 per situation, at most 25% of words wrong, 95% of details right, nothing invented, an average of 4 of 5, usual reply within 2.5 s. The owner may want others.

## CRM fields in the spoken conversations

In the last two conversations every saved detail matched what was said, apart from the deliberate "Facebook cards", which was marked for checking. This is six details from a computer-made voice: an example, not a measurement.

## Telephone readiness

Settings, **First test call** shows what is missing and records nine checks after the call: sound both ways, language, consent, AI notice, interruption, ending, status, CRM and provider failure. It starts no call. It has only been tried without a call. Exotel remains optional.

Open: native acceptance, a provider with number, a public HTTPS address, the calling-rules check, the owner's approval, and one team member's phone.

## Repository

- The last commit changed 38 files and the whole branch 167, not 92. **Git holds no DLL, model or runtime.** The only program file is `android/gradle/wrapper/gradle-wrapper.jar` (197 KB), Gradle's standard starter.
- The DLLs are in `voice-engine/runtime` (218 MB), models (3.8 GB) and Python packages (382 MB) beside it. All three folders are ignored by Git.
- Model files are checked against fixed versions and checksums at every start. The version and checksums of the model program are now recorded too.
- Licences: `num2words` is LGPL, `certifi` and `tqdm` partly MPL. The `sarvamai` package states no licence in its metadata; it is used only if Sarvam is chosen. The llama.cpp folder lacks its MIT text, which matters only if it is passed on. Details in `voice-engine/THIRD-PARTY.md`. No notice was removed.

## Automated tests

| | Result |
|---|---|
| CRM | 154 of 154, after the two Sunday tests were corrected |
| Voice engine | 14 of 14 |

## Score changes

| Requirement | Before | Now | Why |
|---|---:|---:|---|
| Permanently installed and starts by itself | 1.5 / 3 | 2 | Controls, health and duplicate protection; sign-in start set up, not yet tried with a real restart |
| Reply delay | 0.5 / 2 | 1.5 | 0.9 to 1.5 s; not measured by telephone |
| **Total** | **75.5** | **77** | |

The word check and the confirmations earn no points yet: only a computer-made caller has used them.

## What remains

1. Native Kannada speakers, using the test screen.
2. IISc's answer about the female voice's consent.
3. Provider, number, HTTPS address and legal check, then one approved call.
4. Local English and Hindi voices, and Hindi recognition.
5. One real restart of the computer, to see the AI come up by itself.
