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
| A document or caller giving the AI orders | Passages are treated as data; the model has no tools; figures not in the source are rejected; actions come from fixed rules |
| Repeat or runaway calling | Unique keys, no redial after an unclear answer, daily, concurrent and spending limits checked under a lock |
| Hidden recordings | Recorded only with a recording consent on file before the call; private storage; expiry date; every download logged |

## Known limits

- PBX status addresses have no signature. Keep the PBX and CRM on a trusted network.
- A Super Admin can see every workspace. Clients should know this.
- Audio and transcripts are not encrypted by the CRM itself. That depends on your database and storage settings.
- Spending limits use your entered price until the provider reports a cost. Set a limit at the provider too.
- Rate limits are per address and endpoint. They do not replace network protection against floods.
- Erasing one person: delete recordings first, then the lead. Finished call rows keep the phone number for billing until you remove them in the database. **There is no one-click erasure yet.**

## Calling rules in India

This is a reading of public sources, not legal advice. **Have a telecom or privacy lawyer confirm it before commercial calling.**

| Topic | What we found | In the CRM |
|---|---|---|
| Registration | Businesses register on an operator's DLT platform; 140 series for promotional calls, 1600 for service and transactional | Checklist item; you enter only authorised numbers |
| Automated calls | Auto-dialler use must be notified to the operator. A September 2026 amendment is reported to treat software-initiated and artificial-voice calls as business calls that must be declared. We did not see the full text or start date | Checklist item |
| Consent | Needed for promotional calls. The same amendment is reported to limit contact based on an enquiry to seven days | Consent with proof is required. **The seven-day limit is not automatic: set "Valid until" when recording consent. Consent from a signed lead source has no end date** |
| Opt-out | Do not ask again for 90 days | Opting out blocks the number until someone removes it with a reason |
| Hours | 10:00 to 21:00 by default | Fixed limit for real outgoing calls |
| Saying it is an AI | We found no specific TRAI rule | The default greeting says so. Keep it |
| Personal data (DPDP) | Rules notified November 2025; main duties reported from about May 2027 | Consent record, retention, limited access, audit log. You still need a privacy notice, a contact person, and contracts with providers |

Sources: trai.gov.in (TCCCPR 2018; amendments of 12 February 2025 and September 2026; press release 119 of 2026), dpdpa.com enforcement timeline (not a government site).

## Before going live

- [ ] Lawyer and operator have confirmed the points above
- [ ] Contract with each provider that receives calls or text, including where data is kept
- [ ] Privacy notice mentions AI calls and recording
- [ ] `CHANNEL_KEY` stored safely, separate from database backups
- [ ] Database restore practised
- [ ] Storage bucket is private, with versioning
- [ ] Spending limit also set at the provider
- [ ] Someone is named to watch **Live Calls** and use the emergency stop
