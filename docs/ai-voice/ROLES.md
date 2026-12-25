# Roles and permissions

These are the defaults. The Super Admin changes them in **CRM Studio → Configuration → Roles → AI Voice permissions**. The server checks every request; hiding a button is only a convenience.

| Permission | Super Admin | Business Owner | Manager | Team Leader | Sales Executive | Telecaller | Accounts | Client |
|---|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|
| Open AI Voice and see calls | Yes | Yes | Yes | Yes | Yes | Yes | Yes | Yes |
| Create and edit agents | Yes | Yes | Yes | — | — | — | — | — |
| Test agents | Yes | Yes | Yes | Yes | — | — | — | — |
| Publish, restore and archive agents | Yes | Yes | Yes | — | — | — | — | — |
| Manage the knowledge base | Yes | Yes | Yes | — | — | — | — | — |
| Queue and cancel calls | Yes | Yes | Yes | Yes | Yes | Yes | — | — |
| Create and run campaigns | Yes | Yes | Yes | Yes | — | — | — | — |
| Record consent and do-not-call | Yes | Yes | Yes | Yes | Yes | Yes | — | — |
| Read transcripts and summaries | Yes | Yes | Yes | Yes | Yes | — | — | — |
| Listen to recordings | Yes | Yes | Yes | Yes | — | — | — | — |
| Upload, download and delete recordings | Yes | Yes | Yes | — | — | — | — | — |
| View and export analytics | Yes | Yes | Yes | Yes | — | — | Yes | Yes |
| View usage and invoices | Yes | Yes | Yes | — | — | — | Yes | Yes |
| Edit invoices and payments | Yes | Yes | — | — | — | — | Yes | — |
| Manage providers, numbers and workspace settings | Yes | Yes | — | — | — | — | — | — |

"Sales" has the same defaults as Sales Executive. Any other role, including Social media and new custom roles, starts with no AI Voice access.

Rules that a permission cannot change:

- **Scope still applies.** Someone limited to their own or team leads sees only those customers' calls, recordings and appointments.
- **Only the Super Admin** creates client workspaces, sets plans and limits, and blocks a provider everywhere.
- **Only the Super Admin or a Business Owner** approves a provider's spending or real calling, sees private webhook addresses, or imports a Priority Voice backup.
- **One workspace per person.** It comes from their account. A workspace sent by the browser is ignored unless the sender is the Super Admin.
- The AI agent is not a user. It can only request appointments and callbacks, hand over, and fill in empty lead fields that the agent's settings allow.
