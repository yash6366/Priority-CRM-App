# Voice engine

Short map. Details: [architecture](../PRIORITY-VOICE-ARCHITECTURE.md), [choice of framework](../VOICE-ENGINE-ADR.md), [phone providers](../VOICE-TELEPHONY-GUIDE.md), [development](../VOICE-ENGINE-DEVELOPMENT.md). The engine was kept, not rebuilt.

```mermaid
flowchart LR
  MIC[Microphone or phone line] <--> CRM
  CRM <-->|sound, private| E[Speech engine]
  E --> STT[Speech to text]
  STT --> CRM2[CRM decides:<br/>fixed answer, document or model]
  CRM2 --> LLM[Language model]
  LLM --> CHECK[CRM checks every sentence]
  CHECK --> TTS[Text to speech]
  TTS --> MIC
```

## Who decides what

| Matter | Decided by |
|---|---|
| Opt-out, asking for a person, times, discounts, guarantees, unknown questions | Fixed rules, never the model |
| Which document answers | The model picks a number, the CRM shows the text |
| Wording of ordinary answers | The model |
| Whether a sentence may be spoken | The CRM. Unproven figures, false confirmations and "I don't know" in own words are replaced |
| What is saved about the customer | `facts.mjs` and `evidence.mjs`, each with the customer's sentence |

## Local and outside

With local services chosen, no sound or text leaves the computer. If one fails, the conversation ends politely. The CRM never changes to an outside service by itself. A second choice must be named and approved by the owner.

## Per business

Agents, versions, documents, numbers, providers, consents, do-not-call list, recordings, costs and rules all carry their business. A new business starts without agents and without providers.

## Telephony

Adapters behind one contract: simulation, Exotel, Twilio, Plivo, Asterisk, FreeSWITCH, SIP trunk and Android SIM calling. None is required, none is active. The Android path dials with the employee's phone and SIM. It does not record or feed the AI through a mobile call, because Android does not allow that.

A provider may call customers only after: owner's approval with a spending limit, a verified number, a recorded acceptance test, consent, allowed hours and the release of automatic calling.

## Measured on 26 December 2026

Local Kannada conversation on the owner's laptop, all outside connections blocked. The customer's sentences were made by a computer voice, **not a person and not a phone line.** CRM median per conversation, from the end of the customer's speech:

| Conversation | Replies | Median |
|---|---|---:|
| Service, budget, correction, callback (mostly fixed answers) | 6 | 0.8 s |
| Five with open questions (documents, model) | 3 to 6 each | 2.0 to 2.5 s |

Single replies took 0.6 to 3.0 s. Above about 1.5 s a caller notices the wait. This is the open item V-5. A stronger graphics card, or a smaller first look-up, are the two honest ways to improve it.

**Correct:** office hours from the document; discount passed to the team; budget changed from 20,000 to 30,000; "8 o'clock" asked back as morning or evening; appointment only requested.

**Found and corrected during this run:**

| Fault | Correction |
|---|---|
| "Mine is a bakery" was saved as wanted service "Bakery" | Own business is no longer a wish. The next conversation was right |
| The parking question was sometimes answered in the model's own words and not passed on | Only business documents count as an answer. **Tested automatically, not yet repeated in a spoken conversation** |
| After a graphics driver reset at 15:19 the model failed every request, yet reported "healthy" | The manager makes a small real request each minute while nobody talks, and restarts what fails. **Works after the manager's next restart** |

**Seen and not changed:** after "okay, thank you" the AI asks another question instead of closing. "Facebook ads" is often heard as "Facebook cards"; the AI asks back and the fact is marked for checking.

## Not proven

Real phone calls. Native speakers' judgement. More than one conversation at once on this laptop. The female voice's licence for business use.
