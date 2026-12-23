# Priority CRM — Production Release Checklist & Runbook

**Target Release:** `v1.1.0` (Android `versionCode = 4`, `versionName = 1.1.0`; Web/Server `1.0.0`)
**Working-tree verification:** 23 Dec 2026  
**Deployment status:** Not deployed. Obtain owner authorization before any production action.

## 1. Pre-migration backup

Before applying schema or code changes:

1. Create a database backup using `DATABASE_URL_UNPOOLED`:
   ```bash
   pg_dump "$DATABASE_URL_UNPOOLED" --format=custom --file="backup-pre-release-$(date +%Y%m%d-%H%M%S).dump"
   ```
2. Export the owner-only workspace JSON backup from CRM Studio. This does not include binary media.

## 2. Database migrations

Review and apply all unapplied migrations in order, including `0006_android_sync_journal.sql`. Startup applies unapplied `.sql` files in `drizzle/`.

- 0003 creates automation history and import job tables.
- 0004 creates the PostgreSQL shared fixed-window `rate_limits` table and index. All instances must use the same database for shared limits.
- 0005 creates the maintenance lease table used to coordinate retention sweeps.
- 0006 creates the metadata-only record change journal and sync cursor secret storage for Android incremental synchronization. It does not copy record payloads into the journal.

These migrations add tables/indexes and do not rewrite existing records. Keep the tables on application rollback; the old application can ignore them. Restore the pre-migration database backup only for a deliberate full data rollback.

## 3. Environment and proxy settings

Verify deployment secrets and configuration:

- `DATABASE_URL` and `DATABASE_URL_UNPOOLED`
- `CRM_ORIGIN`
- `CHANNEL_KEY` (stable base64-encoded 32-byte AES-GCM key)
- `CRM_OWNER_EMAIL`
- `NEON_REALTIME_URL` and `NEON_REALTIME_SECRET`
- S3-compatible storage credentials and endpoint, if enabled
- AI provider credentials, only when authorized
- `CRM_EXTERNAL=enabled` only when live Meta channels are approved
- `CRM_TRUST_PROXY_HEADERS=enabled` only behind a trusted reverse proxy configured to overwrite `X-Real-IP`; leave disabled for direct dedicated-host exposure. Vercel proxy handling is enabled by the platform environment.
- Set `security.retentionDays` in workspace configuration to the approved retention period (30–3650 days; default 365).

## 4. Backend and web verification/deployment

Run from the current release tree:

```bash
npm run build
npm test
```

Current working-tree evidence: production build passed and Node suite passed 38/38 on 23 Dec 2026. Android build and device limits are in `ANDROID-QA.md` and `FINAL-ACCEPTANCE-REPORT.md`.

After review, obtain explicit owner authorization, then deploy to Vercel or update the dedicated host. No deployment was performed for this change.

## 5. Android signing and device acceptance

Never commit keystores or passwords. Configure `CRM_KEYSTORE_PATH`, `CRM_KEYSTORE_PASSWORD`, `CRM_KEY_ALIAS` and `CRM_KEY_PASSWORD`, then build the approved release variant. Release tasks fail without these credentials. `-PcrmAllowUnsignedRelease=true` is for local, non-distributable QA only. Verify on physical single-SIM and dual-SIM phones: native dialer behavior, authorized call history, recording import where the dialer exposes files, consent and retention behavior, sync and account switching. Do not promise recording support on unsupported dialers.

## 6. Rollback

Re-promote the previous app deployment or restore the previous dedicated-host artifact. Leave additive migration tables in place so the earlier application can continue. Use the pre-migration `pg_dump` only for a deliberate database restore; restoring it can discard subsequent writes.

## 7. Post-deploy smoke checks

- Owner sign-in and session revocation work.
- Sales and Social users retain least-privilege scope; disabled modules are inaccessible through direct APIs.
- Workflow definitions require workflow read access; work items respect record scope.
- Call review endpoints enforce listen, transcript, AI-review and download permissions; sensitive access appears in audit records.
- Concurrent authentication requests across instances share rate limits.
- Retention sweep removes expired review metadata and associated media.
- Leads, configuration, sync and core CRM continue to work when recording is unavailable.
- Only approved live integrations are tested with authorized test accounts.
