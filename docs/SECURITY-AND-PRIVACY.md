# Priority CRM Security and Privacy

## Authentication and transport

- Passwords use salted scrypt hashes. Session tokens are stored as SHA-256 digests and delivered in `HttpOnly`, `SameSite=Strict` cookies; HTTPS deployments also set `Secure`.
- Login, activation, setup and password changes use a PostgreSQL-backed fixed-window limiter (`rate_limits` migration 0004), so limits are shared by Vercel instances and dedicated-host processes. Dedicated hosts use the socket address unless a trusted proxy is explicitly enabled. Caddy is configured to replace `X-Real-IP`; never enable proxy-header trust for a directly exposed server.
- API POSTs require the configured Origin and `X-Priority: 1`. The server limits request sizes and sets CSP, frame, MIME-sniffing and referrer protections.

## Access control

- `server/access.mjs` applies server-side module permissions and `own`, `team` or `all` record scope to web and Android API requests.
- Unconfigured Sales and Social media users default to own scope and least privilege. Call review capabilities are separately opt-in: `listen`, `transcript`, `aiReview` and `download`. Managers and owners have those capabilities by default; owners can configure member and custom-role permissions in Team/Configuration Studio.
- Workflow definitions require the workflows module to be enabled and readable. Operational work items also follow record scope.
- Call review requests must reference an in-scope call. The server independently gates recording playback, transcript visibility/editing, AI review, and download. Sensitive transcript views, AI insight views, playback and downloads are audited. UI controls do not replace these checks.

## Recording and AI privacy

- Priority CRM does not intercept or record cellular audio. Android opens the system dialer, which handles SIM selection where available. Recording import works only when a supported dialer exposes an audio file and the user grants access.
- Dial actions use Android `ACTION_DIAL`; the employee must review and place the call in the system dialer. CRM cannot guarantee SIM1/SIM2 chooser availability. Outbound calls from leads are disabled for opted-out or archived records and require employee authorization; free dial pad calls also require authorization confirmation.
- The application asks for confirmation and authorization before it imports or uploads a recording or stores a transcript. AI transcription and analysis require a separate confirmation and the `aiReview` permission. Kannada, Hindi and English transcription remain supported by configured providers.
- Android Room, queued recording files, secure preferences and playback/download cache copies are encrypted with a data key wrapped by Android Keystore. Decrypted upload data is held in a short-lived app-private cache file and removed after upload or at the next sync-worker start. Playback decrypts into process memory. A user-authorized download is written to the destination they choose and is outside app-controlled retention after export.
- The internal Android flavor may read call metadata only after the employee grants Android call-log permission. It matches history to CRM leads. This is separate from recording consent. Consent markers and recording asset deduplication are stored in per-workspace/per-employee encrypted preferences.
- `security.retentionDays` governs server call-review rows (transcripts, AI output and recording metadata) and associated media. A shared once-per-day maintenance sweep applies on API traffic. Android persists the last server-authorized policy and schedules local cleanup without network constraints; WorkManager may defer jobs under Android battery restrictions, so cleanup timing is not guaranteed while the OS suspends the app.

## Storage and audit

- Integration credentials use AES-GCM with `CHANNEL_KEY`. Uploads use server-mediated S3-compatible storage when configured, otherwise PostgreSQL media storage.
- The server validates API data with Zod and parameterized SQL. Audit events cover mutations, exports, backups, configuration imports, AI processing, and sensitive call-review reads.
- Workspace JSON backups are owner-only. They do not replace a database and media backup plan.
- Employee insight output is advisory and does not make automated employment decisions.

## Verification limits

Current automated results and unverified device/provider items are recorded in [ANDROID-QA.md](../ANDROID-QA.md), [FEATURE-ACCEPTANCE-MATRIX.md](FEATURE-ACCEPTANCE-MATRIX.md), and [FINAL-ACCEPTANCE-REPORT.md](FINAL-ACCEPTANCE-REPORT.md). The latest dialer/consent edits await rebuild. Physical SIM selection and dialer recording availability vary by device and have not been confirmed on physical phones in this session.
