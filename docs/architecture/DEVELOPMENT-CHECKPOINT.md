# Development checkpoint

26 December 2026. This checkpoint resumes the existing Priority CRM implementation on `main`; it does not restart the project. The inspected base was commit `28b8984` (`Remove dead code, duplicates and what does not belong to an own CRM`), with 15 local commits ahead of `origin/main` before this task. Existing user edits were preserved.

## Verified in this continuation

- `npm run build` completed successfully and regenerated the committed `dist/` assets from the current source.
- `npm test` completed with 215 tests passed and no failures after test files were serialized. Local voice tests share a model server and can time out if separate test files compete for it.
- Both Android variants (`standard` and `internal`) passed their unit-test tasks and built debug APKs using a JDK 17 downloaded into ignored `.dev-data/`. No system-wide Java setting was changed.
- The isolated Asterisk 23 lab passed all 14 checks. It used two local PBX containers and synthetic audio probes; see [telephony gateway](TELEPHONY-GATEWAY.md).
- The Asterisk adapter regression assertion now checks the local dial-plan entry and configured trunk dial string.
- The old open-source voice evaluation was preserved under `docs/voice/` as part of the documentation reorganization.

## Architecture checkpoint

The repository has one React application, one Kotlin Android application, one Node CRM and durable PostgreSQL worker, and a separate Pipecat speech service. The business and membership model, business-scoped APIs, durable lead lifecycle, consent-aware queue, provider adapters, and exactly-once handover are present and covered by the passing automated suite.

Automatic calling remains off by default. Real calling remains gated by provider, number, consent, allowed hours, limits, and explicit owner approval. No paid provider or production service was activated.

The Asterisk line proof establishes real local SIP/RTP transport and audio handling. It does not yet prove a single lead moving through the real queue, Asterisk and the live local AI engine. LiveKit Server, LiveKit SIP and Redis started and reported ready under the official Compose file, but the Windows host could not reach the host-network endpoint and no SIP call was completed. Those are separate open items; details are in [remaining live blockers](../audit/REMAINING-LIVE-BLOCKERS.md).

## Next architecture-dependent work

1. Connect a synthetic lead, durable queue worker, local Asterisk line and Priority Voice Engine in one end-to-end test. Verify qualification, one human handover and exactly one follow-up.
2. Reconcile Asterisk status after worker restart and verify no duplicate call or handover.
3. Run a LiveKit SIP comparison only as a separate local proof; do not add it as a second production transport without evidence that it meets a need Asterisk does not.
4. Complete native-speaker and physical Android checks when people and devices are available.

The full evidence matrix and test output are in `docs/audit/`. Scores from the previous 99-check audit have not been recomputed; the older 77% implementation figure is historical and is not a new score for this checkpoint.
