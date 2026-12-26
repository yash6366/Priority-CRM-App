# Priority CRM

The CRM of Priority Ads Agency for its own businesses: web, Android, and an AI voice engine that runs on the company's own computer. Internal software, not for sale.

| Folder | What it is |
|---|---|
| `app/` | Web app (React), and the rules shared by web and server |
| `server/`, `api/` | The CRM server. `api/` is the entry for Vercel |
| `android/` | Phone app (Kotlin): `standard` and `internal`, which can follow calls |
| `voice-engine/` | Speech recognition and speech (Python). Never reads the CRM's database |
| `drizzle/` | Database steps, applied in order at the start |
| `tools/` | Build, development, practice servers, manager of the local AI |
| `ops/` | Service files and container examples |
| `tests/` | Server tests. Android and voice engine keep theirs in their own folders |
| `dist/` | Built by `npm run build` and committed, because Vercel uses it |

## Commands

| Command | Does |
|---|---|
| `npm run dev` | Development server |
| `npm run build` | Builds `dist/`. Needed after every change in `app/`, `server/` or `public/` |
| `npm test` | All server tests, with made-up data in memory |
| `npm start`, `npm run worker` | The CRM and its background work |
| `npm run backup`, `npm run restore` | Complete encrypted backup and its way back |
| `npm run recover` | Temporary password for a locked-out Super Admin |

`npm start`, `worker`, `backup`, `restore`, `recover` and `dev` read `.env.local` and so may use the real database. The tests never do.

## Read next

- [How the parts work together](docs/architecture/SYSTEM-ARCHITECTURE.md) and [where the code is](docs/architecture/REPOSITORY-STRUCTURE.md)
- [Roles, businesses and passwords](docs/architecture/MULTI-BUSINESS-SECURITY.md)
- [Database](docs/architecture/DATABASE-DESIGN.md) · [Putting it live](docs/architecture/DEPLOYMENT.md) · [What is still open](docs/architecture/REFACTORING-REPORT.md)
- [Employee calls and recordings](docs/architecture/CALL-RECORDING.md) · [AI Voice](docs/ai-voice/README.md)
