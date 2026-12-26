# Open-source voice framework evaluation

Inspected on 25 December 2026 from shallow clones of the default branches, in a temporary folder outside this repository. No candidate source was copied into Priority CRM. "Source" below means the claim was checked in code or manifests; "README" means it is only the project's own statement.

## What was inspected

| Repository | Commit | Latest release | Licence (LICENSE file) | Stars / forks / open issues and PRs | First commit on GitHub |
|---|---|---|---|---|---|
| dograh-hq/dograh | `348ca64f` (24 Dec 2026) | v1.55.0, 15 Dec 2026 | BSD-2-Clause | 6,468 / 1,694 / 166 | Sep 2025 |
| pipecat-ai/pipecat | `7d96b511` (24 Dec 2026) | v1.19.0, 18 Dec 2026 | BSD-2-Clause | 18,172 / 3,485 / 774 | Dec 2023 |
| livekit/agents | `a1e3c415` (24 Dec 2026) | 1.9.7, 22 Dec 2026 | Apache-2.0, plus a separate model licence | 16,037 / 4,440 / 1,381 | Oct 2023 |
| livekit/sip | `a99e70a7` (23 Dec 2026) | none published | Apache-2.0 | 522 / 291 / 88 | Oct 2023 |
| livekit-examples/agent-starter-python | `2a685503` (17 Dec 2026) | none | MIT | 282 / 244 / 30 | Jun 2025 |
| bolna-ai/bolna | `5c6dfbcd` (25 Dec 2026) | 0.11.139, 25 Dec 2026 | MIT | 868 / 467 / 279 | Aug 2024 |

None is archived. Stars are context only and carried no weight in the decision.

## Findings by project

### Dograh: a complete platform

- **What it is (source):** FastAPI backend, Next.js interface, visual workflow builder, campaigns, knowledge base (pgvector), recordings, telephony providers (ARI, Cloudonix, Exotel, Plivo, Telnyx, Twilio, Vobiz, Vonage, WhatsApp).
- **Voice engine (source):** a git submodule pointing to its own fork of Pipecat. Its Exotel serializer is a re-export of Pipecat's.
- **Footprint (source, `docker-compose.yaml`):** PostgreSQL with pgvector, Redis, MinIO, nginx, coturn, API, UI and a Cloudflare tunnel.
- **Overlap:** it has its own users, organisations, campaigns, telephony settings and storage. Running it beside this CRM would create the second authentication, customer and campaign system the specification forbids.
- **Licensing (source):** core is BSD-2-Clause. `ee` and `cloud` are private submodules; `api/services/enterprise.py` states that enterprise code "is licensed separately". Nothing from those folders is available or used.
- **Defaults to change if ever run (source and README):** telemetry on by default (PostHog), a public `trycloudflare.com` tunnel in the quick start, and open sign-up. Its bundled "no API keys needed" speech stack calls Dograh's hosted service (`services.dograh.com`), so it is not a local model stack.
- **Use here:** reference for platform behaviour only.

### Pipecat: a real-time voice library

- **What it is (source):** a Python library of frame processors. It brings no users, database or interface, so it fits behind an existing CRM.
- **Conversation control (source):** Silero voice activity detection, a bundled end-of-turn model (`smart-turn-v3.2-cpu.onnx`), configurable start and stop strategies, and interruption frames that reach the transport.
- **Transports (source):** WebSocket, small WebRTC, Daily, LiveKit, SIP and local audio. Serializers include Exotel, Twilio, Plivo, Telnyx, Vonage and Genesys.
- **Providers relevant here (source):** Sarvam speech-to-text (`saaras:v4`, streaming, `kn-IN`, code-mix mode) and text-to-speech (`bulbul:v4-flash`), Whisper, OpenAI including Realtime, Gemini, Ollama, ElevenLabs, Piper.
- **Security (OSV database):** four distinct past advisories: file read and unauthenticated sessions in the development runner, unauthenticated control of the telephony `/ws` route in that runner, and unsafe deserialisation in `LivekitFrameSerializer`. OSV lists none against 1.19.0. The CRM's worker uses neither the runner nor that serializer, and has its own authentication.
- **Maintenance (source):** 538 test files, licence and compatibility checks in CI, monthly or faster releases.

### LiveKit Agents: a real-time framework built around LiveKit rooms

- **Strengths (source):** mature session, interruption and tool handling, a Sarvam plugin with Kannada voices, 321 test files.
- **Cost of adoption (source and README):** agents join a LiveKit room, so production needs LiveKit Cloud or a self-hosted LiveKit server, plus the LiveKit client in the browser. No Exotel integration was found in the repository.
- **Licensing (source, `MODEL_LICENSE`):** LiveKit's turn-detection models may only be used with LiveKit Agents. The starter notes that self-hosted use of adaptive interruption past a monthly allowance is billed.
- **Use here:** the alternative if WebRTC rooms or many-party calls become necessary.

### LiveKit SIP: transport only

A Go bridge between SIP trunks and LiveKit rooms. It needs LiveKit server, Redis, a public IP address and an RTP port range (10000–20000 by default). It is not a conversation engine and is only useful with LiveKit.

### LiveKit starter

230 lines of Python showing LiveKit Agents. Its default speech and language models are served by LiveKit Inference, which needs a LiveKit Cloud account. Reference only.

### Bolna: an orchestration package for telephone agents

- **Strengths (source):** Indian focus, Sarvam speech with language switching, and Exotel, Plivo, Twilio, Vobiz, FreeSWITCH and SIP trunk handlers.
- **Concerns (source and README):** conversation logic is concentrated in one 11,596-line file; several exact pins are old (`fastapi==0.109.1`, `uvicorn==0.22.0`, `numpy==1.26.1`); the README says the team is "actively looking for maintainers"; the hosted API and interface are closed source.
- **Use here:** reference for Indian telephony behaviour.

## Comparison

| Question | Dograh | Pipecat | LiveKit Agents | Bolna |
|---|---|---|---|---|
| Streaming speech and interruption (source) | Yes, through Pipecat | Yes | Yes | Yes |
| Kannada through Sarvam (source) | Yes | Yes | Yes | Yes |
| Local models without a hosted service (source) | Through Pipecat | Whisper, Ollama, Piper built in; others by subclass | Through OpenAI-compatible servers | Limited |
| Exotel stream (source) | Yes | Yes | Not found | Yes |
| Browser microphone without extra servers | No, needs coturn and its UI | Yes, WebSocket | No, needs a LiveKit server | Partial |
| Brings its own users and database | Yes | No | No | No (Redis for agents) |
| Extra services to run | About eight containers | One Python process | LiveKit server and one process | Redis and one or two processes |
| Licence concern | Private enterprise modules | None found | Restricted turn models | None found |

## Shortlist

Pipecat is the strongest candidate: it is the only one that adds a real-time conversation engine without a second platform, media server or user system. Dograh is itself built on Pipecat, which supports the choice while making Dograh redundant here. LiveKit Agents remains the alternative.

The practical result is in [VOICE-POC-REPORT.md](VOICE-POC-REPORT.md) and the decision in [VOICE-ENGINE-ADR.md](VOICE-ENGINE-ADR.md).

## Not established by this evaluation

- Behaviour on a real Exotel or SIP call. No call was made.
- Speech quality of any hosted provider. No paid or keyed service was used.
- Dograh, LiveKit and Bolna were inspected, not run.
