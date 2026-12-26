# Automatic calling test report

26 December 2026. All data in automated checks was synthetic or fixture-backed. No customer calls, paid calls, production database changes or deployments were made.

## Results

| Check | Result | What it proves |
|---|---|---|
| `npm test` | **215 passed, 0 failed** | CRM, permissions, lead lifecycle, queues, consent, simulations, provider mocks, conversation rules, recovery and reporting regressions |
| `npm run build` | **Passed** | Web bundle, CRM server and document worker compile from source |
| Android `testStandardDebugUnitTest` and `testInternalDebugUnitTest` | **126 passed, 0 failed** | Both Android variants' unit tests |
| Android `assembleStandardDebug` and `assembleInternalDebug` | **Passed** | Both debug APKs compile and package |
| `node tools/sip-lab-line.mjs` | **14 of 14 passed in 27 seconds** | Isolated local Asterisk SIP/RTP, status, interruption, transfer, bidirectional audio and eight simultaneous calls |
| LiveKit SIP Compose startup | **Services started and reported ready** | LiveKit Server 1.14.1, LiveKit SIP v1.30.0 and Redis; no SIP call was completed because Docker Desktop host networking did not expose port 7880 to Windows |

The standard test command now serializes test files because the voice acceptance cases use one local model service. The earlier parallel run had two local voice timeouts; both passed in isolation and the complete serialized run passed.

## Local Asterisk lab details

The lab used the same CRM Asterisk telephony adapter with two local Asterisk 23 exchanges. A program played non-repeating PCM probes on each side. Similarity measured 0.973 in each direction for the first simultaneous exchange, with 8 ms delivery. Eight concurrent calls had worst similarity 0.975 and latest delivery 21 ms. The PBX reported no RTP packet loss in the measured run.

The checks covered ringing and answer, caller ID, incoming calls, busy, no answer, invalid-number cause, both directions of audio, interruption, transfer, hangup, and concurrency. The raw generated report is under ignored `.dev-data/sip-lab/line-check.json`; it is local test data, not a customer artifact.

## Boundaries

- CRM tests use isolated databases and simulated or mock providers. They do not establish live Meta, WhatsApp, Exotel, Twilio, a commercial SIP trunk, or hosted Neon behavior.
- The Asterisk lab uses real local SIP and RTP but a synthetic telephone endpoint. It does not invoke the CRM's lead queue or the live Priority Voice Engine.
- Android unit tests and debug builds do not establish behavior on a physical phone. The APKs are debug-signed.
- No real customer call, real-world language acceptance, external recording, production deployment, or legal review was performed.
