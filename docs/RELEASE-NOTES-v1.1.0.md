# Priority CRM — Release Notes (`v1.1.0`)

**Release Date:** 22 Dec 2026  
**Web/Server Version:** `1.0.0` (`dist/server.mjs`, `dist/static/`)  
**Android Version:** `versionCode = 3`, `versionName = "1.0"` (`standard` & `internal` flavors)

---

## Highlights
1. **Production Readiness & Security:**
   - Fixed web Neon Realtime sync (`user.userId` + `realtimeAvailable` + scope-aware subscription).
   - Replaced unrestricted legacy member defaults with least-privilege `own` scope for `Sales`/`Social media` while preserving `Owner` and `Manager` access.
   - Added release signing configuration and ProGuard/R8 rules for Android (`standard` and `internal` flavors).
2. **Universal Configuration Studio & 7 Industry Presets:**
   - Customizable branding (`companyName`, `appName`, `accent`, `logoUrl`, `faviconUrl`, `loginTagline`, light/dark theme) with public `GET /api/branding`.
   - Module enablement & dependency enforcement across web, backend, and Android.
   - 12 custom lead field types, custom pipeline stages with mandatory stage fields & `stageHistory`, custom roles with backend RBAC enforcement, customizable dashboard widgets, and loop-safe workflow automations (`automation_runs`).
   - 7 industry presets (*Digital Marketing Agency*, *Education & Admissions*, *Real Estate*, *Healthcare & Clinics*, *Interior Design*, *Retail & Distribution*, *General Service Business*).
   - Installation config export/import, CSV import history (`import_jobs`), and workspace JSON backups.
3. **Approved AI Features:**
   - Customer conversation summaries, editable follow-up suggestions, multilingual transcript translation (preserving original Kannada/Hindi/English text), call analysis, and advisory-only employee performance insights.

## Database Migrations Required
- Apply [`drizzle/0003_config_studio.sql`](file:///d:/Priority/Priority-CRM/drizzle/0003_config_studio.sql) (`CREATE TABLE IF NOT EXISTS automation_runs`, `import_jobs`).

## Known Limitations & Pending Actions
- Live external integrations (WhatsApp, Instagram, Facebook, Exotel, Neon AI Gateway, S3) await authorized live credential verification.
- Physical Android device testing (`22111317I`) was only partially completed; full emulator QA (`14/14` instrumentation tests) passed on `Medium_Phone_API_36.1`.
- Production Android release APKs/AABs require a production keystore (`CRM_KEYSTORE_PATH`).
