# Feature acceptance matrix

26 December 2026. This records evidence, not an implementation percentage. Test results using fictional data, mocks or local synthetic audio are labelled accordingly.

| Area | Automated evidence | Runtime evidence | State and limit |
|---|---|---|---|
| Business membership and permissions | `businesses.test.mjs`, `access.test.mjs`, `business-upgrade.test.mjs` | Isolated database fixtures | Passed; hosted database and independent attack test remain open |
| Business data isolation | Business, upgrade, recording and lead-journey tests | Isolated databases | Passed in application and database constraints; PostgreSQL row-level security is not enabled |
| Lead intake and duplicates | `lead-journey.test.mjs`, `auto-calling.test.mjs`, provider tests | Signed webhook fixtures and isolated databases | Passed with synthetic Meta, WhatsApp, website and manual inputs; no live Meta connection |
| Automatic assignment and persistent queue | `auto-calling.test.mjs`, `voice-automation.test.mjs`, `lead-journey.test.mjs` | Worker/restart fixtures | Passed; no production worker deployment |
| Consent, opt-out and emergency controls | `auto-calling.test.mjs`, `ai-voice-telephony.test.mjs` | Simulated providers | Passed in tests; real external calling not exercised |
| Provider callbacks and uncertainty | `ai-voice-telephony.test.mjs` | Mocked Exotel, Twilio and PBX APIs | Passed against test doubles; no provider account used |
| Asterisk telephone audio | `tools/sip-lab-line.mjs` | Two local Asterisk 23 exchanges and synthetic PCM | 14/14 passed, including bidirectional audio and eight simultaneous calls |
| Local AI conversation and evidence checks | `voice-engine.test.mjs`, `voice-acceptance.test.mjs`, `voice-evidence.test.mjs` | Local model-backed test cases plus scripted engine fixtures | Passed; no human telephone speaker and no CRM-to-Asterisk-to-engine call tested as one flow |
| Human handover and follow-up | `lead-journey.test.mjs`, `voice-automation.test.mjs` | Isolated database fixtures | Passed; exactly-once task and assignment behavior covered by tests |
| Android sync and storage | `ai-voice-android.test.mjs`, `main-android.test.mjs`, Android unit tests | Standard and internal debug builds | Passed; no physical-device acceptance in this run |
| Web and server build | Full Node tests and `npm run build` | Local build | Passed; authenticated browser CRUD was not driven in this run |
| LiveKit SIP | Source review and architecture notes | Official Compose stack started and services reported ready; Windows host could not reach host-network port 7880, so no SIP call or audio check ran | Startup only; transport not proven |
| External telephone service and customer call | None | Not run | Requires an authorised provider, number, compliance review and owner-approved test |

## Score

The previous report's 99-check implementation score was 77%. This continuation did not mark all 99 checks again, so that number is historical and must not be read as a current percentage. The verifiable current counts are 215/215 Node tests, both Android unit-test tasks and builds passed, and 14/14 local Asterisk line checks.
