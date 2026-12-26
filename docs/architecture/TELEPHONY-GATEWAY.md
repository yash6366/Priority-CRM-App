# Telephony gateway

26 December 2026. The CRM owns call policy, consent, queue state and customer data. Telephony adapters own provider-specific dial and media details. The gateway does not make an eligible lead eligible by itself; every queued call is checked again before dialing.

## Current choice

**Asterisk is the primary self-hosted SIP candidate.** The isolated Asterisk 23 lab passed a real local SIP/RTP test on this computer. The test used two Asterisk exchanges and synthetic audio probes, not customer speech or a public telephone network. It did not call the CRM's lead queue or local speech engine.

The LiveKit SIP source and self-hosting model were evaluated separately. Its official Compose stack was started locally: LiveKit Server 1.14.1 and LiveKit SIP v1.30.0 connected to Redis and logged ready. A SIP call was not completed. The official Compose uses host networking, and its `7880` endpoint was not reachable from the Windows host through Docker Desktop, so this startup check does not establish LiveKit audio transport. LiveKit's setup guide also calls for SIP port 5060 and RTP ports 10000–20000 to be reachable from outside for internet-connected telephone endpoints ([setup](https://docs.livekit.io/transport/self-hosting/sip-server/), [official Compose](https://github.com/livekit/sip/blob/main/docker-compose.yaml)). The CRM keeps Pipecat as its conversation engine and Asterisk as the better evidenced local SIP path. There is no second telephony orchestration engine in the product.

## Asterisk proof of concept

Run from the repository root:

```powershell
node tools/sip-lab.mjs up
node tools/sip-lab-line.mjs
node tools/sip-lab.mjs down
```

The lab is isolated in Docker, binds ARI and test listeners to loopback, uses invented credentials and addresses, and connects two private Asterisk exchanges. The customer side is a program, not a person. `tools/sip-lab-line.mjs` exercises the CRM's Asterisk adapter and records `line-check.json` under ignored `.dev-data/sip-lab/`.

**Observed on 26 December 2026: 14 of 14 checks passed in 27 seconds.** The checks covered outbound ringing and answer, incoming calls, caller identity, busy, no answer, invalid-number cause, hangup, AI-side interruption, human transfer, and eight calls at once. Non-repeating PCM probes crossed both directions at the same time with similarity 0.973 and 8 ms measured delivery in the first call. Eight simultaneous calls measured worst similarity 0.975 and latest delivery 21 ms. The exchange reported zero RTP packet loss in this run.

This proves local SIP/RTP transport and the adapter's dial-plan exchange. It does not establish recognition quality, customer qualification, real-world provider compatibility, external numbers, recording policy, or legal authorization. The customer answer is intentionally synthetic.

## Call path

```mermaid
sequenceDiagram
  participant Q as PostgreSQL calling queue
  participant W as CRM worker
  participant A as Asterisk adapter
  participant P as Asterisk PBX
  participant E as Priority Voice Engine
  Q->>W: due job, claimed with lease
  W->>W: check consent, opt-out, hours, limits and shutdown
  W->>A: place with call ID and one-use media token
  A->>P: ARI originate through priority-dial
  P-->>W: ringing, answer or final dial result
  P->>E: answered line over chan_websocket
  E-->>P: speech audio; caller audio streams back
  P->>W: completion and elapsed time
  W->>Q: persist result, qualification and one handover
```

The provider does not receive a customer list. PostgreSQL remains the source of truth for call state and idempotency. A worker restart reconciles an uncertain provider outcome before it can retry.

## Runtime and safeguards

- The Asterisk adapter is optional and has no paid dependency. A trunk or hosted telephone account is not included in the local lab.
- Calls are disabled by default. A live call additionally needs an approved provider, authorised number, recorded consent, allowed time, configured limits and explicit owner approval.
- Asterisk status messages are accepted only on the provider's private callback address. The call media route uses a one-use token.
- The adapter sends the actual customer number through the configured dial string after the CRM starts the call. Asterisk reports ringing and terminal causes from the dial plan.
- The lab has no customer records and writes its generated keys, certificates and call recordings only below ignored `.dev-data/`.

## Remaining proof

- Connect a synthetic lead to automatic assignment, the persistent queue, this Asterisk lab and the local speech engine in one run.
- Reconcile a worker crash after an actual Asterisk originate and prove exactly-once handover.
- Run a separate LiveKit SIP local comparison if its additional Redis and room infrastructure becomes justified.
- Complete a LiveKit SIP call test with a reachable host-network path; container startup alone is not an audio proof.
- Verify with an authorised real SIP provider and a phone owned by the business. No such call was made.
