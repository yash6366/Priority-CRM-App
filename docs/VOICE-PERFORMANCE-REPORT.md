# Voice performance

Measured on 25 December 2026 on one laptop (Ryzen 7 7445HS, 15.3 GB, RTX 4050 6 GB, Windows 11), one conversation at a time, everything local.

**Every caller voice was synthetic.** These figures say nothing about real callers, phone lines, hosted services or several calls at once. No target has been promised to anyone on the basis of them.

## Reply time

From the end of the caller's sentence to the first sound of the answer.

| Test | Replies | Fastest | Median | Slowest |
|---|---|---|---|---|
| Engine alone, simulated CRM | 16 | 1.7 s | 1.9 s | 2.3 s |
| Through the real CRM, Kavya, run 1 | 7 | 1.3 s | 2.0 s | 2.4 s |
| Through the real CRM, Kavya, run 2 | 7 | 1.3 s | 2.0 s | 2.2 s |
| Through the browser Playground, the CRM's own figure | one conversation | not noted | 1.9 s | 4.9 s |

The CRM's own figure for the two Kavya runs was 2.0 s and 1.9 s; it measures at a different point. In the browser conversation the tester also interrupted the agent and dropped the connection on purpose; why one reply took 4.9 s was not investigated.

In one typical browser reply of 1.9 s: pause 0.2, recognition 0.2, deciding you had finished 0.7, language model 0.5, speech 0.3.

## Interruption

322 to 368 ms at the engine. 436 ms in the browser, once, including the page.

## Kannada recognition

20 sentences, 29 important words (names of things, numbers, days, places), spoken by the local voice. `voice-engine/evaluation/evaluate.py`.

| Condition | Important words kept |
|---|---|
| Quiet | 29 of 29 |
| Hiss, 10 dB and 3 dB | 29 of 29 |
| Hiss louder than the voice, -5 dB | 22 of 29 |
| Another person speaking, 10 dB quieter | 29 of 29 |
| Another person speaking, 3 dB quieter | 18 of 29 |

The perfect scores are an upper limit. The voice is clear and always the same, and the recogniser may have been trained on similar speech. With loud noise, "do not call me" once became "please call".

## Saving requirements

Six short written conversations, checked by hand after tuning on the same six: all correct. That is too few to state an accuracy. In two spoken runs it saved the right service, city and budget.

## Not measured

Real speakers, several conversations at once, hosted services, telephone audio, hours of continuous use, a server without a graphics card.
