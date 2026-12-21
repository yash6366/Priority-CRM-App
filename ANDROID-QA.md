# Android Edition verification and release gates

Base: supplied Priority-CRM-main (React + Node + PostgreSQL/Vercel).
No production credentials, external live accounts or customer data were used.

## Passed in this environment
- npm ci and npm run build: production React web and Node bundles built.
- npm test: **12/12** passed using isolated PGlite PostgreSQL and mocked provider/model calls. Covered migrations, native authenticated HTTP contract, offline writes/revision conflict, recording consent and 4 MB cap, fingerprint, playback, workflow updates, staff disable, integration gates, offline social drafts, mock WhatsApp templates, Facebook publishing and duplicate-send protection, mock optional OpenAI gate/consent, local AI adapter validation, Kannada text, concurrency/error recovery.
- Standalone Kotlin smoke: **15 assertions** passed (HTTPS origins, phone numbers, recording extension/limit, Indian phone matching, assigned task reminder rules).
- Api.kt, Phone.kt and Rules.kt compiled against Android API 35 with extracted data models and temporary BuildConfig test constant; this is not full application compilation.
- Original web file paths preserved; native logo and typography derive from supplied web assets.

## Not verified
- Full Android Gradle build did not finish dependency resolution. No APK, Compose rendering, Room/WorkManager runtime, instrumentation or device test is claimed.
- No live Neon, Meta, Exotel, OpenAI API or Whisper/Ollama model call. Local model adapter and optional provider calls were mocked. The real local AI engine runs on a dedicated Node server, not on the Android handset or Vercel.
- No claim of universal automatic SIM recording or automatic recording access.

## Physical device acceptance checklist (required before client release)
- Install standard and internal signed test builds; verify branded native screens, small/large displays, rotation and accessibility.
- Confirm login, role enforcement, logout, revocation and expired sessions, including while disconnected.
- Toggle airplane mode; create/edit leads, workflows, tasks and social drafts; kill/restart app; restore network; verify outbox, duplicate protection, stale revision and retry.
- Verify notification consent, due-task reminders, cancellation, doze and duplicate suppression.
- Dial a real authorised test number with SIM 1/SIM 2. Test incoming/outgoing/missed call history with granted/denied permissions and caller identification on Android 10+ internal build with role granted/denied.
- Obtain recording consent; import allowed dialer recordings using file picker; test invalid file, over-limit file, retry, playback, deletion/retention. Verify actual hardware/dialer recording limitations for every supported handset.
- Run multilingual Whisper/Ollama with downloaded models on dedicated server; test factual summaries, Kannada/English/Hindi, failure recovery, CPU/RAM limits. Review AI drafts before use.
- Only after offline sign-off, configure authorised sandbox/test provider accounts for WhatsApp, Instagram, Facebook, Exotel or OpenAI; confirm roles, opt-in, template/window rules, publishing and error handling. Keep external integrations disabled when not needed.
- Backup and restore independent client database and configuration; verify signing-key custody and deployment security.
