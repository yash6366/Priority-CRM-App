# Compliance checklist for AI calls

The checkboxes in the CRM record what you confirmed. **They are not proof that a call is lawful.**

## Calling rules in India

This is a reading of public sources, not legal advice. **Have a telecom or privacy lawyer confirm it before commercial calling.**

| Topic | What we found | In the CRM |
|---|---|---|
| Registration | Businesses register on an operator's DLT platform; 140 series for promotional calls, 1600 for service and transactional | Checklist item; you enter only authorised numbers |
| Automated calls | Auto-dialler use must be notified to the operator. A September 2026 amendment is reported to treat software-initiated and artificial-voice calls as business calls that must be declared. We did not see the full text or start date | Checklist item |
| Consent | Needed for promotional calls. The same amendment is reported to limit contact based on an enquiry to seven days | Consent with proof is required. **The seven-day limit is not automatic: set "Valid until" when recording consent. Consent from a lead source has no end date.** Automatic calls to a new lead do start within three days or not at all |
| Opt-out | Do not ask again for 90 days | Opting out blocks the number until someone removes it with a reason |
| Hours | 10:00 to 21:00 by default | Fixed limit for real outgoing calls |
| Saying it is an AI | We found no specific TRAI rule | The default greeting says so. If yours does not, the CRM adds it |
| Personal data (DPDP) | Rules notified November 2025; main duties reported from about May 2027 | Consent record, retention, limited access, audit log. You still need a privacy notice, a contact person, and contracts with providers |

Sources: trai.gov.in (TCCCPR 2018; amendments of 12 February 2025 and September 2026; press release 119 of 2026), dpdpa.com enforcement timeline (not a government site).

## A limit of speech recognition that matters here

An agent stops calling someone when it *hears* them ask. In very loud synthetic noise, "ಇನ್ನು ನನಗೆ ಕರೆ ಮಾಡಬೇಡಿ" (do not call me again) was recognised as "ಕರೆ ಮಾಡಬೇಕು" (please call). So:

- review transcripts of short or noisy calls during a pilot;
- give customers another way to opt out, for example a WhatsApp message or a number answered by a person.

## Before going live

- [ ] Lawyer and operator have confirmed the points above
- [ ] Contract with each provider that receives calls or text, including where data is kept
- [ ] Privacy notice mentions AI calls and recording
- [ ] `CHANNEL_KEY` stored safely, separate from database backups
- [ ] Database restore practised
- [ ] Storage bucket is private, with versioning
- [ ] Spending limit also set at the provider
- [ ] Someone is named to watch **Live Calls** and use the emergency stop
- [ ] The language has been tested with recordings or calls from several real speakers
- [ ] A second way to opt out exists and is staffed
