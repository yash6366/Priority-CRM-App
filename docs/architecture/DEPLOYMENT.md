# Deployment

Nothing in this restructuring has been released. The web address still runs the older version.

## Two ways to run

| | Vercel (today) | One always-on server |
|---|---|---|
| Web app, CRM, Android sync | ✓ | ✓ |
| Lead webhooks | ✓ | ✓ |
| Retries and reminders | When somebody uses the CRM, or the worker runs elsewhere | ✓ worker |
| Talking to the AI, real calls | – | ✓ |

Both use the same database and may run together.

## Programs

| Start | Purpose | Stops cleanly |
|---|---|---|
| `node dist/server.mjs` | CRM | Yes, ends open requests first |
| `node dist/server.mjs work` | Worker | Yes, finishes its job. A lost job is taken up again |
| `node tools/voice-service.mjs start` | Local models | Yes |

Examples: `ops/priority-crm.service`, `ops/priority-crm-worker.service`, `ops/Caddyfile`, `ops/compose.yaml`. The container files were checked for form only. **No image has been built**, because that downloads a base image.

## Health

- `GET /api/health/live`: the program runs.
- `GET /api/health/ready`: the database answers.
- AI Voice shows when a worker was last seen, and failed background work can be repeated on the Lead desk.
- Logs contain codes and technical messages, no conversation and no customer. They are plain text, not yet structured.
- No outside monitoring is set up. A free or paid service needs the owner's choice.

## Backup

```
npm run backup -- D:\Backups\crm-2026-12-26.pcrm
npm run restore -- D:\Backups\crm-2026-12-26.pcrm
```

- Needs `BACKUP_PASSWORD` (12 characters or more). Without it the file is worthless. Keep it apart from the file.
- Contains all tables and small recordings. Recordings in outside file storage and the models are **not** inside.
- Restores only into an empty database and only as a whole. Sign-ins must be repeated.
- `CHANNEL_KEY` is needed as well to read stored provider passwords. Keep it apart too.

## Release, only with the owner's yes

1. All tests pass. `npm run build`; `dist/` is committed.
2. Backup, and restore it once on the side. See [moving the data](DATABASE-DESIGN.md#moving-the-live-data).
3. Push `main`. Vercel builds and releases it.
4. Look at the page headers once; sign in as each role; add one lead; sync one phone.
5. Open each member that was edited with the old form and check the rights.
6. Install the new Android version on one phone first.
7. Restart the local AI once, so its manager has the new check.
