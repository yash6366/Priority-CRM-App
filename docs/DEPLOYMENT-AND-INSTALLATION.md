# Priority CRM — Deployment & Independent Installation Guide

## 1. Deployment Model: Build Once, Deploy Independently
Priority CRM uses a **single core codebase** (`D:\Priority\Priority-CRM`) deployed as **isolated, single-organization installations**. Each customer installation maintains its own:
- Neon PostgreSQL database (`DATABASE_URL` / `DATABASE_URL_UNPOOLED`)
- Backend deployment (Vercel or Node.js 24 + systemd + Caddy)
- S3-compatible object storage bucket (`AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, `AWS_ENDPOINT_URL_S3`, `AWS_REGION`)
- Channel encryption key (`CHANNEL_KEY`, 32-byte base64)
- Integration credentials (Meta/WhatsApp/Instagram/Facebook, Neon AI Gateway / OpenAI)
- Independent owner account (`CRM_OWNER_EMAIL`) and custom domain (`CRM_ORIGIN`)

Customer installations never depend on centralized multi-tenant access by Priority Ads Agency.

---

## 2. Database Setup & Migrations
Run all SQL migrations in [`drizzle/`](file:///d:/Priority/Priority-CRM/drizzle/) in order:
1. `0000_blue_khan.sql` — Core `records`, `channels`, `actions`, `call_reviews`, `media` tables
2. `0001_old_inhumans.sql` — a table for one-time codes; `0017_temporary_passwords.sql` removes it again
3. `0002_accounts.sql` — `accounts`, `sessions`, `access` tables
4. `0003_config_studio.sql` — `automation_runs` and `import_jobs` tables
5. `0004_shared_rate_limits.sql` — shared rate limits
6. `0005_recording_retention.sql` — recording retention
7. `0006_android_sync_journal.sql` and `0007_sync_commit_order.sql` — Android sync
8. `0008_ai_voice.sql`, `0009_voice_engine.sql` and `0010_automatic_calling.sql` — AI Voice (see [the AI Voice guide](VOICE-DEPLOYMENT-GUIDE.md))

Migrations are automatically applied at startup by [`server/storage.mjs`](file:///d:/Priority/Priority-CRM/server/storage.mjs) when connecting to PostgreSQL.

---

## 3. Environment Configuration
Copy [`.env.example`](file:///d:/Priority/Priority-CRM/.env.example) and configure:
- `PORT=4310`, `CRM_BIND=127.0.0.1`, `CRM_ORIGIN=https://crm.yourcompany.com`
- `DATABASE_URL` (pooled) and `DATABASE_URL_UNPOOLED` (direct)
- `CHANNEL_KEY` — generate with `node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"`
- `CRM_EXTERNAL=enabled` (only when live Meta integrations are authorized)
- `NEON_AI_GATEWAY_BASE_URL`, `NEON_AI_GATEWAY_TOKEN`, `NEON_AI_GATEWAY_MODEL` (or `OPENAI_API_KEY`)
- `NEON_REALTIME_URL`, `NEON_REALTIME_SECRET`
- `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, `AWS_ENDPOINT_URL_S3`, `AWS_REGION`

---

## 4. Build & Run
### Vercel Deployment
[`vercel.json`](file:///d:/Priority/Priority-CRM/vercel.json) builds `dist/static` via `npm run build` and routes `/api/*` to [`api/[...path].mjs`](file:///d:/Priority/Priority-CRM/api/%5B...path%5D.mjs).

### Dedicated Linux Host (systemd + Caddy)
1. Run `npm ci && npm run build`.
2. Install [`ops/priority-crm.service`](file:///d:/Priority/Priority-CRM/ops/priority-crm.service) and [`ops/Caddyfile`](file:///d:/Priority/Priority-CRM/ops/Caddyfile).
3. Start the service: `systemctl enable --now priority-crm`.

---

## 5. Android Production Release Signing
Configure release signing in [`android/app/build.gradle.kts`](file:///d:/Priority/Priority-CRM/android/app/build.gradle.kts) via environment variables or Gradle properties (never commit keystores or passwords):
- `CRM_KEYSTORE_PATH` / `-PcrmKeystorePath=...`
- `CRM_KEYSTORE_PASSWORD` / `-PcrmKeystorePassword=...`
- `CRM_KEY_ALIAS` / `-PcrmKeyAlias=...`
- `CRM_KEY_PASSWORD` / `-PcrmKeyPassword=...`

Build signed APKs:
```powershell
cd android
.\gradlew.bat assembleStandardRelease assembleInternalRelease -PcrmBackendUrl=https://crm.yourcompany.com
```

---

## 6. Exporting & Importing Installation Configuration
To replicate a configured setup (branding, modules, custom fields, pipelines, roles, dashboards, automations) to a new customer installation:
1. Open **CRM Studio → Configuration → Data & Install → Export Installation Config**.
2. On the new installation, sign in as the new owner and click **Import Installation Config**.
