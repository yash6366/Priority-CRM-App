# Deploying Priority CRM to Vercel

1. Import this repository into Vercel and choose **Other** as the Framework Preset.
2. Keep the Build Command as `npm run build` and the Output Directory as `dist/static`.
3. Add these Environment Variables to Preview and Production:
   - `DATABASE_URL`: pooled Neon Postgres connection string.
   - `CHANNEL_KEY`: optional during owner setup; required only when connecting social or calling providers. Use base64 encoding of 32 random bytes, and keep it unchanged after connecting providers.
   - `CRM_EXTERNAL`: set to `enabled` only when external integrations should be available.
   - `OPENAI_API_KEY`: optional; needed for call transcription and AI summaries.
4. Redeploy after adding the variables. Vercel does not read the local `.env` file.

The Node function uses Vercel's request host as the app origin so production and
preview URLs work without a hard-coded `CRM_ORIGIN`. Files are stored in Neon
Postgres. The upload limit is 4 MB to stay below Vercel's default 4.5 MB function
request-body limit.

Set the Function Region close to the Neon database region to reduce database
latency. The first account created against an empty database becomes the
workspace owner. Create it immediately after deployment; setup is disabled once
the owner account exists.

If you plan to connect external channels, generate `CHANNEL_KEY` locally and
paste it directly into Vercel Project Settings (do not commit it):

```powershell
node -e "console.log(require('node:crypto').randomBytes(32).toString('base64'))"
node -e "console.log(require('node:crypto').randomBytes(32).toString('base64url'))"
```

Use the generated value for `CHANNEL_KEY` only when connecting external
channels.

## Android companion
Use the deployed HTTPS origin (no path) on the Android sign-in screen. Android
uses the same authenticated /api/auth, /api/crm and /api/voice endpoints,
with the same 4 MB file limit. Local Whisper/Ollama is supported only on the
dedicated Node runtime; Vercel's function deliberately does not expose that
capability. Native social drafts, manual confirmed publishing and replies use the same APIs; provider account configuration remains on the web. Optional native OpenAI review is available only when cloud AI is configured and the user explicitly confirms cloud processing.
See ANDROID-HANDOVER.md.
