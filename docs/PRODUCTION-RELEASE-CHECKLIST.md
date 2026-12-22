# Priority CRM — Production Release Checklist & Runbook

**Target Release:** `v1.1.0` (Android `versionCode = 3`, Web/Server `1.0.0`)  
**Baseline Commit:** `2580760` + Phase 1–3 & Acceptance Verification

---

## 1. Pre-Migration Backup (Mandatory)
Before applying any schema or code changes to production:
1. Sign in as the workspace owner on the current production deployment (`https://prioritycrm.vercel.app`) or connect directly via `pg_dump` using `DATABASE_URL_UNPOOLED`:
   ```bash
   pg_dump "$DATABASE_URL_UNPOOLED" --format=custom --file="backup-pre-0003-$(date +%Y%m%d-%H%M%S).dump"
   ```
2. Export the current workspace JSON backup via **CRM Studio → Configuration → Data & Install → Download Workspace Backup**.

---

## 2. Database Migration `0003_config_studio.sql`
1. Verify [`drizzle/0003_config_studio.sql`](file:///d:/Priority/Priority-CRM/drizzle/0003_config_studio.sql) against a staging branch (e.g. `neon branches create` or PGlite):
   - Creates `automation_runs` (`id`, `rule_id`, `record_id`, `dedupe_key`, `status`, `detail`, `executed_at`) and `automation_runs_time` index.
   - Creates `import_jobs` (`id`, `actor`, `kind`, `filename`, `total_rows`, `imported_rows`, `skipped_rows`, `status`, `created_at`) and `import_jobs_time` index.
2. All statements use `CREATE TABLE IF NOT EXISTS` and `CREATE INDEX IF NOT EXISTS`, making it backward-compatible and idempotent.
3. On server startup, [`server/storage.mjs`](file:///d:/Priority/Priority-CRM/server/storage.mjs) automatically applies unapplied `.sql` files in `drizzle/`.

---

## 3. Environment Variable Checklist
Verify all required variables in Vercel / `/etc/priority-crm.env`:
- [ ] `DATABASE_URL` (Neon pooled connection string)
- [ ] `DATABASE_URL_UNPOOLED` (Neon direct connection string)
- [ ] `CRM_ORIGIN` (`https://prioritycrm.vercel.app` or customer custom domain)
- [ ] `CHANNEL_KEY` (base64-encoded 32-byte AES-GCM key; **keep stable across deploys**)
- [ ] `CRM_OWNER_EMAIL` (owner account email)
- [ ] `NEON_REALTIME_URL` and `NEON_REALTIME_SECRET`
- [ ] `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, `AWS_ENDPOINT_URL_S3`, `AWS_REGION`
- [ ] `NEON_AI_GATEWAY_BASE_URL`, `NEON_AI_GATEWAY_TOKEN`, `NEON_AI_GATEWAY_MODEL` (and/or `OPENAI_API_KEY`)
- [ ] `CRM_EXTERNAL=enabled` (only when live Meta/Exotel channels are authorized)

---

## 4. Production Backend & Web Deployment
1. Run `npm run build` and `npm test` locally to confirm `dist/static/` and `dist/server.mjs` are up to date and all 32 tests pass.
2. Obtain explicit owner authorization.
3. Deploy to Vercel (`vercel --prod`) or update the dedicated host (`/opt/priority-crm/dist/server.mjs` + `systemctl restart priority-crm`).

---

## 5. Android Release Signing & APK/AAB Generation
Never commit `.jks` keystores or passwords to Git.
1. Generate or locate the production upload keystore.
2. Set environment variables or Gradle properties:
   - `CRM_KEYSTORE_PATH`
   - `CRM_KEYSTORE_PASSWORD`
   - `CRM_KEY_ALIAS`
   - `CRM_KEY_PASSWORD`
3. Build signed release artifacts:
   ```powershell
   cd android
   .\gradlew.bat bundleStandardRelease assembleStandardRelease assembleInternalRelease -PcrmBackendUrl=https://prioritycrm.vercel.app
   ```

---

## 6. Rollback Procedure
1. **Application Rollback:** Re-promote the previous Vercel deployment (`vercel rollback`) or restore the previous `dist/server.mjs` artifact on the Linux host.
2. **Database Rollback:** `0003_config_studio.sql` only adds two new tables (`automation_runs`, `import_jobs`) and does not alter existing tables, so the previous backend continues to run cleanly without dropping tables. If full state restoration is needed, restore the pre-migration `pg_dump` file using `pg_restore`.

---

## 7. Post-Deploy Production Smoke-Test Checklist
- [ ] Owner sign-in succeeds; `start` returns `user.userId` and `user.realtimeAvailable`.
- [ ] Neon Realtime updates propagate across two browser tabs without error banners.
- [ ] Sales rep with no explicit `access` override defaults to `own` scope; Manager retains `all` scope.
- [ ] Configuration Studio loads, saves branding/custom fields, and reflects changes on reload.
- [ ] Lead creation, stage transition (`stageHistory`), and CSV export respect permissions.
- [ ] Authorized live channels (WhatsApp/Meta, Exotel, S3 upload/playback, Neon AI Gateway) verified with test account.
