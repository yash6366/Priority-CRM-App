# Install, upgrade and deploy

## Try it on your computer

Needs Node 24. Uses fictional data in memory and contacts nobody.

```powershell
npm ci
```

```powershell
npm run build
```

```powershell
node tools/demo.mjs
```

Open http://localhost:4390. The sign-in is printed in the terminal. Set `DEMO_EMPTY=1` to start without the sample agent and leads.

## Run your own copy

1. Copy `.env.example` to `.env.local` and fill in `DATABASE_URL`, `CRM_ORIGIN` and `CHANNEL_KEY`. Never commit this file.
2. `npm run build`, then start the server as described in [DEPLOYMENT-AND-INSTALLATION.md](../operations/DEPLOYMENT-AND-INSTALLATION.md).
3. Sign in as the owner. **CRM Studio → Configuration → Modules**, switch on **AI Voice**, save.

Keep `CHANNEL_KEY` safe and unchanged. Without it, stored provider credentials cannot be read.

## Upgrade an existing CRM

1. **Back up the database** (`pg_dump` with the direct connection string).
2. Try the upgrade on a copy first. On Neon, use a branch.
3. Deploy. The server applies each new file in `drizzle/` once. The latest is `0013_voice_automation.sql`.
4. Check that leads, tasks and sign-in work. AI Voice stays off until you switch it on.

To go back, deploy the previous version. It ignores the new tables. Do not drop them if you want to keep consent and call history.

## Which hosting

| | Serverless (Vercel) | Dedicated Node server |
|---|---|---|
| CRM, agents, documents, reports | Yes | Yes |
| Simulated campaigns | Yes, with a scheduler (see [API.md](./ai-voice/API.md)) | Yes, automatic |
| Automatic calling | No. Nothing runs in the background, unless you add a scheduler for simulations | Yes, automatic |
| Playground and real AI calls | No. It cannot hold live audio | Yes, with the voice engine |

Both can use the same database.

For real calls on a dedicated server:

- Use HTTPS. The Caddy file in `ops/` also passes WebSocket connections.
- **Run one process.** Live audio stays in the process that accepted it, so "end call" works only there.
- Restart when no calls are active. A restart drops live audio; the conversation so far is saved.
- Leave access logs off for `/api/hooks/` and `/api/media/`. Those addresses contain private keys. The supplied Caddy file does not log requests.

## The voice engine

A second, private process. The CRM works without it; only the Playground and AI phone conversations need it. Nothing here has been deployed to a server yet, and the Docker image has not been built.

With Docker, on the same server as the CRM:

1. Put the speech models in `voice-engine/models` (see [VOICE-ENGINE-DEVELOPMENT.md](./VOICE-ENGINE-DEVELOPMENT.md)). Hosted services need no models.
2. Choose a random secret of at least 32 characters. Set it as `CRM_VOICE_ENGINE_TOKEN` for both the CRM and Docker.
3. `docker compose -f voice-engine/compose.yaml up -d`, and join the CRM to the `voice` network.
4. Set `CRM_VOICE_ENGINE_URL=http://voice-engine:8765` for the CRM and restart it.
5. **AI Voice → Overview → Service health** should show the engine as Ready.

- **Never publish the engine's port.** Only the CRM should reach it. If they are on different machines, put a private network or TLS between them.
- `ENGINE_SESSIONS` is how many conversations may run at once. The default is 2. Local models were measured with one; test before raising it.
- Memory measured: about 0.8 GB, or 2.1 GB with Whisper loaded, without the language model.
- Health check: `GET /health` with the same secret.
- To update or go back: finish active conversations, then start the other image. It keeps no data, so there is nothing to back up except `models/`.
- To switch it off, remove `CRM_VOICE_ENGINE_URL` and restart the CRM.

## Settings in `.env.local`

| Name | Meaning |
|---|---|
| `CRM_EXTERNAL` | `enabled` allows the CRM to contact outside services |
| `CRM_ORIGIN` | Public HTTPS address; providers call back to it |
| `CHANNEL_KEY` | 32 random bytes, base64. Encrypts provider credentials |
| `CRM_VOICE_PRIVATE_HOSTS` | Private servers the CRM may contact, for example `10.0.0.5:8089,127.0.0.1:11434` |
| `CRM_VOICE_ENGINE_URL` | Private address of the voice engine, for example `http://127.0.0.1:8765` |
| `CRM_VOICE_ENGINE_TOKEN` | Shared secret with the engine, 32 or more random characters |
| `CRM_JOB_SECRET` | 32 or more random characters, only for an external scheduler |
| `CRM_LOCAL_AI`, `CRM_WHISPER_*` | Whisper on this server |
| `AWS_*` | Private storage for recordings |

Provider credentials are entered in the CRM, not here.

## Backup and recovery

- **CRM Studio → Configuration → Data & Install → backup** includes AI Voice records, without credentials and without audio.
- That file is a readable copy. There is no button that restores it. For real recovery use PostgreSQL backups and versioning on the storage bucket.
- After restoring a database, use the same `CHANNEL_KEY`, or enter provider credentials again.

## Client workspaces

One installation holds all your businesses: **Businesses**. Limits for each: **AI Voice → Settings → Limits per business**. Leads, staff, agents, documents, numbers, credentials, and limits are separate. Pipeline stages, custom fields, roles, CRM logo and linked social accounts are shared by the installation. A client who needs those separate, or their own domain, should get their own installation.
