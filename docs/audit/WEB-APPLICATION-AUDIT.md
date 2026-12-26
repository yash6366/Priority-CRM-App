# Web application audit

26 December 2026, commit `db5e653` on `main`. Fictional data only. Tested in the built-in browser against a temporary demo. **82% built, 77% proved.**

Screens: [dashboard](screenshots/web-dashboard-light.jpg), [dark](screenshots/web-dashboard-dark.jpg), [AI Voice](screenshots/web-ai-voice-dark.jpg), [phone width](screenshots/web-ai-voice-phone-width.jpg), [locked out by a rule](screenshots/web-locked-out-by-rule.jpg).

## Used by clicking or typing

| Check | Result |
|---|---|
| Wrong password | Refused |
| All 13 pages | Open, no script errors, no sideways scrolling |
| Main dialogs: lead, import, task, call, post, quick reply, profile, four channels, member | Open |
| New lead, edit, stage, value, task, note | Saved and still there after reload; stage history kept |
| Same telephone number again | Refused |
| Dashboard figures | Changed with the data |
| App name, tagline, colour, widget off, module off, module renamed, custom field, required stage field | Work and stay after reload. The server refuses a switched-off module even for the owner |
| Sales employee limited to own records | Saw only their lead. Editing others' leads, deleting, settings, own role, and backup were refused |
| 375-pixel width | Fits |
| Light and dark theme | Both work, and the choice is kept in the browser |

Not used: a screen reader, other browsers, real channels, and most AI Voice forms.

## Findings

| ID | Level | Finding |
|---|---|---|
| D2 / S-03 | P1 | Changing one box of a member's access gives full rights everywhere else |
| D3 | P1 | Leads in your own stages vanish from the board, filter and reports |
| D4 | P1 | A rule aimed at an e-mail address can lock everybody out |
| D5 | P2 | "Assign owner" and "Set stage" rules made on the web do nothing |
| D13 | P2 | A logo by web address is blocked |
| D18 | P2 | Social media staff get an error from "Mark read" |
| W-1 | P3 | Two fields in Import, the lead choice in the task form, Studio module boxes and several icon buttons have no name for screen readers. "Live data" has low contrast in dark theme (2.8, wanted 4.5) |
| D22, D26 | P3 | Some notes are wrong and some buttons show without the right to use them |

Setting "default theme" changes only the sign-in page. Details, evidence and corrections: [FULL-CODEBASE-AUDIT.md](FULL-CODEBASE-AUDIT.md).
