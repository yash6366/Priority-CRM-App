# Priority Voice — Private functional MVP
Existing Priority Voice project upgraded to a server-backed Worker. Original campaign simulation and multilingual script builder are retained.

## Deployed architecture
- ChatGPT Sites native identity, owner-private audience; all API routes require trusted platform identity.
- D1 workspace records scoped by tenant UUID and authenticated owner. Optimistic revisions prevent silent cross-device overwrite. Owner can create multiple separate workspaces. This does not provide client logins, team roles or delegated sharing yet.
- D1 recording metadata, audit events and provider test requests. R2 audio is private and downloads/deletes require tenant ownership. Upload needs explicit recording-consent evidence and per-file confirmation. No automatic recording, transcription or audio capture.
- CRM contact entry and bulk name/phone import, pipeline stages, consent evidence, suppression. Simulations remain fictional and do not dial CRM contact numbers.
- Subscription estimate, manual INR invoice ledger, campaign reports and CSV export. No payment collection or tax-compliant invoicing.
- Existing browser-local simulation can be imported on first use when no cloud workspace exists. A failed import leaves old browser data intact.

## Development and verification
`npm run build` embeds client assets, copies D1 schema and creates Worker entry. `npm test` runs Node tests against actual SQLite schema with D1/R2 interface doubles, plus simulation core tests. Hosted D1/R2 provisioning occurs during deployment; local tests do not establish live provider or physical telephone performance.

## Live integration blockers
No paid providers configured or enabled; Exotel is not used. The Twilio adapter is limited to a one-number, non-recorded outbound connectivity test. It is disabled unless all runtime secrets are configured and the owner explicitly approves both setup and each test:
- TWILIO_ACCOUNT_SID
- TWILIO_AUTH_TOKEN
- TWILIO_FROM (approved caller ID)
- PV_APPROVED_TEST_NUMBER (consenting test destination only)
- PV_LIVE_TEST_APPROVED=true

The approved number must have documented call consent in the selected CRM workspace and must not be suppressed. A test requires explicit confirmation; it is a fixed disclosure, not a conversation. Check the provider dashboard if its result is unknown. No paid calls are made by automated tests.

For a sale-ready product, add properly signed provider webhooks on a separately approved callback ingress (the private Site is not public), verified real-time audio transport and AI model integration, validated Kannada/Hindi/English voice quality, per-tenant provider credentials/routing, robust campaign scheduling, do-not-call enforcement against real phone numbers, configurable consent/retention and deletion workflows, role-based team invitations, tenant onboarding, billing/payment/tax integration, and full end-to-end provider, security and compliance testing. Configure services only after the owner approves actual costs and required credentials. No integrations with Meta, Google, payment providers or calendars are connected in this version.
