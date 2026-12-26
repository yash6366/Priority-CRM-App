# Priority CRM — Live Integration Configuration Checklist

> [!CAUTION]
> Never commit API keys, tokens, private keystores, or customer data to source code or documentation. Store all secrets in Vercel environment variables or `/etc/priority-crm.env` (mode `0600`), and configure channel secrets through the encrypted CRM Channels UI (`CHANNEL_KEY` AES-GCM).

## 1. Meta / WhatsApp Business API
- **Required Environment Variables:**
  - `CRM_EXTERNAL=enabled`
  - `CHANNEL_KEY` (32-byte base64 AES-GCM key for encrypting stored channel tokens)
- **Required Channel Credentials (entered in **Channels → WhatsApp**, encrypted in `channels` table):**
  - WhatsApp Phone Number ID (`asset`)
  - Meta System User Permanent Access Token (`token`)
  - Cloudflare Worker Relay URL (`relay`, `https://*.workers.dev`) & `readKey` (for inbound webhook queue)
- **Verification Status:** `AWAITING LIVE VERIFICATION` (mocked in `tests/main-android.test.mjs`).

## 2. Instagram & Facebook Messaging / Publishing
- **Required Environment Variables:**
  - `CRM_EXTERNAL=enabled`
  - `CHANNEL_KEY`
- **Required Channel Credentials (entered in **Channels → Instagram / Facebook**):**
  - Page ID / Instagram Business Account ID (`asset`)
  - Meta Page Access Token with `pages_messaging`, `instagram_manage_messages`, `instagram_manage_comments`, `pages_read_engagement`, `pages_read_user_content`, `pages_manage_engagement` (`token`)
- **Verification Status:** `AWAITING LIVE VERIFICATION` (mocked in `tests/main-android.test.mjs`).

## 3. Local SIM Calling and Recording
- Android opens the phone's native SIM dialer. The CRM does not capture cellular call audio.
- Call recordings can be attached from a file after everyone has consented. The internal Android build can optionally import matching dialer recordings when the phone exposes them.
- Physical-device verification is required for each target phone and dialer.
## 4. Neon AI Gateway (or OpenAI)
- **Required Environment Variables:**
  - `NEON_AI_GATEWAY_BASE_URL` and `NEON_AI_GATEWAY_TOKEN` (plus optional `NEON_AI_GATEWAY_MODEL`)
  - Or `OPENAI_API_KEY` (required for cloud Whisper audio transcription; `CRM_EXTERNAL=enabled` for OpenAI fallback)
- **Verification Status:** `AWAITING LIVE VERIFICATION` (mocked & failure-tested in `tests/acceptance.test.mjs`).

## 5. S3-Compatible Object Storage
- **Required Environment Variables:**
  - `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, `AWS_ENDPOINT_URL_S3`, `AWS_REGION`
  - Private bucket named `uploads`
- **Verification Status:** `AWAITING LIVE VERIFICATION` (PostgreSQL `media` fallback verified in `tests/main-android.test.mjs`).
