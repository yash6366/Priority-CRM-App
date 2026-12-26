# Security and privacy review

Reviewed 25 December 2026 by reading the code and running automated tests. No outside penetration test was done.

## Controls

| Risk | Control |
|---|---|
| One business seeing another's data | Workspace comes from the account; every query is limited to it; database keys and triggers refuse cross-workspace links |
| Staff seeing too much | Permission per action, then lead scope, on the server |
| Stolen provider credentials | AES-GCM encryption bound to the row; never returned, logged or put in the backup |
| Forged status messages | Twilio and Plivo signatures; Exotel results confirmed by API; PBX uses a private address |
| Forged leads | HMAC signature, five-minute limit, repeats ignored |
| Someone joining a live call | One-use random address per call, stored only as a hash |
| Cross-site requests, injection | Exact origin and header check, strict content policy, bound SQL values, no HTML from users |
| Reaching internal servers through a typed address | Public HTTPS only unless allow-listed; checked again on connection; no redirects |
| Harmful uploads | Type and size limits, text only is kept from documents |
| A document or caller giving the AI orders | Passages are treated as data; the model may only ask for a short list of actions, each checked by the CRM ([details](../guides/CRM-TOOL-AUTHORIZATION.md)); amounts not in the source and promises nobody recorded are blocked |
| Voice engine misused or broken into | Private address, shared secret, browser connections refused. It holds no database access, customer list or stored credential; it gets the chosen services' keys for one conversation, in memory |
| Someone else using a Playground conversation | One-use token valid for 60 seconds, tied to the signed-in person; reconnecting needs a new single-use key |
| Paid service used without consent | Off until the owner approves it with a spending limit; any price or key change needs approval again; never switched to automatically |
| Repeat or runaway calling | Unique keys, no redial after an unclear answer, daily, concurrent and spending limits checked under a lock |
| Hidden recordings | Recorded only with a recording consent on file before the call; private storage; expiry date; every download logged |

## Playground

- Only fictional leads can be chosen. Audio is not saved. The text is deleted after a day unless someone saves the test.
- Before the microphone opens, the page says which service receives the voice and asks for agreement.

## Known limits

- The CRM can check amounts and promises in a sentence, not every statement. A model can still say something wrong about a service. Review transcripts.

- PBX status addresses have no signature. Keep the PBX and CRM on a trusted network.
- A Super Admin can see every workspace. Clients should know this.
- Audio and transcripts are not encrypted by the CRM itself. That depends on your database and storage settings.
- Spending limits use your entered price until the provider reports a cost. Set a limit at the provider too.
- Rate limits are per address and endpoint. They do not replace network protection against floods.
- Erasing one person: delete recordings first, then the lead. Finished call rows keep the phone number for billing until you remove them in the database. **There is no one-click erasure yet.**
