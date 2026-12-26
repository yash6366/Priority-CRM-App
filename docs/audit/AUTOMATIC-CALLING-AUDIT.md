# Automatic calling and telephony audit

26 December 2026, commit `db5e653` on `main`. Fictional data only.

**Status: SIMULATION ONLY. No real call has ever been made, none was made in this audit, and real calling is locked.**

| Part | Built | Proof | Status |
|---|---|---|---|
| New lead, follow-up, callback, missed call and workflow rule can start a call | Yes | Tests with imitation providers | SIMULATION ONLY |
| Appointment reminders | Yes | Tests | SIMULATION ONLY |
| Queue: one call per person, retries, legal hours, no second call when the result is unclear | Yes | Tests of the real rules | SIMULATION ONLY |
| Consent, do-not-call, daily and spending limits, emergency stop | Yes | Tests of the real rules | SIMULATION ONLY |
| Pause and try again | Yes | Tests | SIMULATION ONLY |
| Exotel, Twilio, Asterisk, FreeSWITCH connections | Yes | Imitation servers | IMPLEMENTED BUT UNVERIFIED |
| Sound over a telephone line | Yes | Imitation stream | IMPLEMENTED BUT UNVERIFIED |
| Incoming calls | Yes | Imitation | IMPLEMENTED BUT UNVERIFIED |
| Real call from start to CRM result | Locked | None | BLOCKED: provider, number, public address, legal check and approval missing |
| Staff phone's SIM as the AI's line | No | Android only opens the dialler | NOT IMPLEMENTED, by design |

## Exotel is optional

- The spoken conversations ran with **no telephone provider set up and outside AI switched off**. The Playground needs neither.
- Tests show that switching Exotel off stops its calls, keeps history and leaves the CRM working, and that another provider or your own Asterisk can be used.
- A fallback is used only if the owner named it. No case was found of a silent move to a paid service.

## Locks before a real call

Off by default: AI Voice in a new installation, automatic calling, and every trigger. A real call also needs an approved provider and number, a tested language, recorded proof from native speakers, the first-test-call record, the owner's typed approval, consent and permitted hours. The proof from people is typed in by staff (S-18), so the owner should check it personally.

## Findings that matter here

- **S-01 (P2):** a task can cause an AI call by someone who has no right to start calls, if the owner switched on "Follow-up becomes due".
- **D1 (P1):** every edit of a lead counts as a stage change. A rule "stage changed, then AI call" would create many call tasks. **Do not use such a rule until D1 is fixed.**
- **V-1 and V-2 (P1):** see the voice report.
- **O-2 (P2):** the present host runs no timer and no live sound. Automatic calling cannot run on the live website. It needs a computer or server that stays on.
- **S-16 (P3):** Exotel and Asterisk messages are protected by a secret address, not a signature.

This is not legal advice. Calling rules in India must be checked by a qualified person.
