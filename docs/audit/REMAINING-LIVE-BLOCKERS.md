# Remaining live blockers

26 December 2026. These items need resources or evidence not supplied by the current local synthetic test environment.

1. **One actual CRM-to-SIP-to-AI flow:** the line lab proves Asterisk SIP/RTP, and CRM tests prove the queue and local AI separately. A synthetic lead has not yet been run through the durable worker, Asterisk and the live speech engine together.
2. **LiveKit SIP call comparison:** the official LiveKit Server, SIP and Redis stack started and reported ready, but the Windows host could not reach its host-network endpoint and no SIP call or audio was tested. Asterisk remains the proven local transport; no LiveKit dependency was added.
3. **Human speech acceptance:** native Kannada speakers have not accepted conversational accuracy, interruption, naturalness, latency or disclosure wording on the phone path.
4. **External telephone provider:** no real provider account, authorised number or external call was used. External testing needs provider credentials and number authorization, the compliance check, a strict spending cap and explicit owner approval.
5. **Android device acceptance:** both debug APKs built and unit tests passed. Physical single-SIM and dual-SIM behavior, native call history, encrypted offline handover and release signing remain unverified.
6. **Hosted database and release:** database migration tests used isolated databases. Hosted Neon behavior, a production backup/restore, deployment, live page headers and post-release role checks remain unverified.
7. **Database row-level security:** server authorization and database business constraints are tested; PostgreSQL RLS is not enabled. Enabling it safely still requires a least-privilege database role, request-scoped transactions and real connection-pool testing.

Automatic calling remains off by default. No production data was changed and no paid service was activated.
