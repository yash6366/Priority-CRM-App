# Decision: Pipecat as the voice engine

- **Status:** accepted for development. Final selection and live readiness are pending a microphone test by a person and an authorised test call.
- **Date:** 25 December 2026
- **Evidence:** [evaluation](VOICE-OPEN-SOURCE-EVALUATION.md), [proof of concept](VOICE-POC-REPORT.md)

## Decision

One orchestration framework: **Pipecat 1.19.0** (BSD-2-Clause), in a separate Python worker, `voice-engine/`. The Node CRM stays in charge. Browser and phone audio both pass through the CRM to the worker over one private connection.

The worker holds no database access, customer list or stored credential. It asks the CRM about every customer turn, every sentence before it is spoken, and every action. Credentials for the chosen providers are passed for one conversation and kept in memory only.

## Why

- It was the only candidate that adds real-time conversation without a second user system, database or media server.
- Local and hosted services can be exchanged one by one.
- It ran a Kannada conversation on local models with interruption, and failed safely.

## Alternatives

| Option | Why not |
|---|---|
| Dograh | A complete platform with its own users, database and interface, built on Pipecat. It would duplicate the CRM |
| LiveKit Agents and LiveKit SIP | Sound, but needs a LiveKit server, and its turn models carry a separate licence. First choice if direct SIP or many simultaneous calls are needed |
| Bolna | Useful Indian telephony reference; old pinned packages and a request for maintainers |
| Extending the Node code alone | Would mean rebuilding turn-taking and interruption |

Dograh, LiveKit and Bolna were read, not run, so the comparison of speech quality or speed is not part of this decision.

## Related decisions

- **OpenAI Realtime is not implemented.** Speech-to-speech models speak before the CRM can check the sentence, and it could not be tested without a paid account.
- **Knowledge vectors are stored as ordinary PostgreSQL arrays** and compared in the CRM. An agent has at most 3,000 passages, so the pgvector extension is not needed.
- **The campaign queue stays in PostgreSQL.** It already has leases, retry limits, idempotency and a "check with the provider" state. Redis and BullMQ would add a second store that has to agree with the database.
- **Transport is a WebSocket, not WebRTC.** It needs no extra server. On a poor mobile connection WebRTC would cope better with lost packets.

## Consequences

- A second process must run. Without it the Playground and AI phone conversations report "not set up"; the rest of the CRM is unaffected.
- The worker cannot run on Vercel. It needs a server that stays on.
- Pipecat changes quickly. The version is pinned and upgrades need the worker tests and a listening test.

## When to reconsider

Direct SIP trunks, more than a handful of simultaneous calls per server, or a failed listening test.
