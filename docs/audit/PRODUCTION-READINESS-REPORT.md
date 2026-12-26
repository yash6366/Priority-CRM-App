# Production readiness

26 December 2026, commit `db5e653` on `main`. **59% built, 36% proved.**

## Release decisions

| Release | Decision | Conditions |
|---|---|---|
| **Core CRM, internal pilot** | **Yes, with limits** | Keep the default stages. No automation rules. Check every member's access after changing it. Take a separate database backup |
| **Android for employees** | **Small trial only** | Standard version, 2 or 3 people, good connection, automatic recording import off, team editing on the web only. A signed version is needed first |
| **Local AI Playground** | **Yes** | Staff only, invented customers. Good time to have native speakers test |
| **AI calling customers by itself** | **No** | V-1 and V-2 fixed, native speakers accept it, provider and number, always-on server, legal check, then one approved test call |

## Checklist

| Item | State |
|---|---|
| Build can be repeated | Yes, identical output |
| Database changes | 14 work on an empty test database. **The last one, 0013, is not on the live database** and runs there with the next release |
| Live website | Serves the pushed version `0722fcd`, one commit behind this audit |
| Always-on server | Files and guide exist (`ops/`), never installed |
| Timer and live voice on the present host | **Missing (O-2)** |
| Protective headers on the live page | **Missing (O-1)** |
| Restore a backup | **Missing (D17).** Whether the database host keeps its own backups was not checked |
| Watching and alarms | Status screen for the AI only |
| Android signing key | **Missing (O-3)** |
| Android build on this computer | Java setting points to a missing folder |
| Restart of the computer | AI start at sign-in is set up but not yet tried with a real restart |
| Tool for client copies, `npm run client` | Broken (D20); not needed for internal use |
| `start.sh`, `Start-Windows.cmd` | Ignore `.env.local` (D25), so the server may start with other settings |

Nothing was deployed and no live data was read or changed. Only the public page and its files were fetched.
