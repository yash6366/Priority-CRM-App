# Assessment before the voice engine

State at checkpoint `22f6420`, 25 December 2026, before the engine was added. For the state now, see the [acceptance matrix](VOICE-FEATURE-ACCEPTANCE-MATRIX.md).

| Feature | State then | Decision |
|---|---|---|
| Sign-in, employees, permissions, scope | Implemented and verified | Reuse |
| Leads, tasks, pipeline, notifications, workflows | Implemented and verified | Reuse; agents act through them |
| Agent builder, versions, publishing | Implemented and verified | Extend |
| Knowledge base | Implemented and verified, word search only | Add search by meaning, versions, review date |
| Campaign queue, consent, do-not-call, limits | Implemented and verified in simulation | Reuse unchanged |
| Simulated calls | Simulation only | Keep, clearly separate |
| Exotel, Twilio, Plivo, Asterisk, SIP | Implemented but unverified (mocks) | Reuse; route audio to the engine |
| FreeSWITCH | Partial | Keep as is |
| Live conversation | Partial: one sentence at a time, never run with real speech | Replace the core with an engine |
| Microphone testing | Not implemented | Build |
| Language model choosing actions | Not implemented | Build, with server-side checks |
| Speech and language cost tracking | Not implemented | Build |
| Recordings, transcription after a call | Implemented; Whisper path verified earlier | Reuse |
| Android AI Voice | Implemented and verified on an emulator | Extend |
| Extracted Priority Voice project | Duplicate: own login, D1 and R2 | Not copied. Its data can be imported |

**Incompatible dependencies.** The engines are written in Python, the CRM in Node, so the engine is a separate process. Long audio connections do not work on Vercel.

**Database.** One additive migration, `0009_voice_engine.sql`.

**Main risks.** Customers' speech reaching a service nobody approved; a model inventing prices or promises; documents giving orders to the model; the engine becoming a second way into the CRM. The answers are in [security](VOICE-SECURITY-AND-PRIVACY.md) and [authorization](CRM-TOOL-AUTHORIZATION.md).

**Order of work.** Compare engines, proof of concept, engine and protocol, Playground, actions and checks, cost and overview pages, Android, tests, documents.
