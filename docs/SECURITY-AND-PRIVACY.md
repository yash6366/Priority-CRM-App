# Priority CRM — Security & Privacy Architecture

## 1. Authentication & Session Management
- Passwords are salted and hashed per account in [`server/accounts.mjs`](file:///d:/Priority/Priority-CRM/server/accounts.mjs).
- Sessions are stored as hashed digests in `sessions` and delivered via `HttpOnly; SameSite=Strict; Secure` cookies.
- Expensive auth endpoints (`setup`, `activate`, `login`, `password`) are rate-limited per client IP in [`server/http.mjs`](file:///d:/Priority/Priority-CRM/server/http.mjs).
- Disabled team members have active sessions immediately revoked upon update.

## 2. Least-Privilege Access Control (RBAC & Scopes)
Enforced server-side in [`server/access.mjs`](file:///d:/Priority/Priority-CRM/server/access.mjs):
- **Scopes:** `own` (assigned records only), `team` (same team + own), `all` (all workspace records).
- **Module Permissions:** `create`, `read`, `edit`, `delete`, `export` across `leads`, `tasks`, `calls`, `inbox`, `social`, `workflows`.
- **Module Enablement:** Modules disabled in Configuration Studio are enforced server-side.
- **Secure Defaults:** Unconfigured `Sales` and `Social media` members default to `own` scope without delete/export privileges; `Manager` and `Owner` retain administrative access.
- **Realtime Isolation:** Sealed Neon Realtime queries are restricted to users with `scope: "all"` and full module read access.

## 3. Data Encryption & Secret Management
- **Channel Credentials:** Meta, Exotel, and integration secrets are encrypted with AES-GCM using `CHANNEL_KEY` (`server/handler.mjs`) and never returned to frontend clients.
- **Android Offline Storage:** Room database is encrypted with SQLCipher (`net.zetetic:sqlcipher-android:4.6.1`) using a 256-bit key wrapped by Android Keystore (`Storage.kt`). Session cookies use AES-GCM via Keystore.
- **Screen Capture Protection:** `FLAG_SECURE` is enabled on all distributed Android builds (`ALLOW_SCREENSHOTS=false`).

## 4. Transport, CSRF, XSS & Input Validation
- Origin & Host header verification + custom `X-Priority: 1` header check on all `POST /api/*` routes.
- Strict Content-Security-Policy (`default-src 'self'`), `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`.
- All inputs validated via `zod` schemas (`server/handler.mjs`) and `validateCustomFields` (`app/config-studio.mjs`).
- Parameterized SQL queries across PostgreSQL and PGlite (`server/storage.mjs`).

## 5. Privacy, Consent & Auditability
- **Recording & AI Consent:** Call recording uploads and AI transcript analysis require explicit user consent flags (`x-confirmed: yes`).
- **Audit Logging:** All mutations, exports, backups, configuration imports, and AI actions are logged in `actions`.
- **Retention & Backups:** Configurable retention policy (`security.retentionDays`) and owner-only JSON workspace backups (`op: "backup"`).
- **Advisory AI Only:** Employee performance insights are strictly advisory and never trigger automated employment decisions.
