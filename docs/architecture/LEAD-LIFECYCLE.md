# Life of a lead

## One way in

Manual entry, imported list, Meta lead form, WhatsApp, Instagram, Facebook, website form, missed call and other sources all pass `server/leads/intake.mjs` or leave the same enquiry note.

1. The signature of the source is checked.
2. The business is the one the connection is linked to.
3. The outside number of the enquiry is noted. If it is already there, nothing happens.
4. A known phone number **in the same business** adds an enquiry to that customer. Otherwise a new lead is made.
5. Follow-up work is written down in the same transaction.

If Meta reports a form but does not hand over its content, the enquiry stays as "pending" and is fetched again later.

**An enquiry is not permission to be called.** A new lead starts with permission "Unknown". Without a recorded consent the AI does not call.

## Five separate statuses

| Status | Values | Set by |
|---|---|---|
| Sales stage | The business's own stages | People, or the rule after a call |
| AI state | The 15 below | Worked out from facts |
| Call | none, queued, active, ended | The queue |
| Assignment | unassigned, assigned, accepted, contacted | The handover |
| Permission | Unknown, Opted in, Opted out | People, or the customer's words |

## AI states

```mermaid
stateDiagram-v2
  [*] --> new
  new --> eligibility: a rule applies, no consent
  eligibility --> pending: consent recorded
  pending --> assigned: queued now
  pending --> scheduled: queued for later
  scheduled --> assigned
  assigned --> calling
  calling --> completed
  calling --> qualified
  calling --> callback
  calling --> no_answer
  calling --> not_interested
  calling --> opted_out
  calling --> human_review: failed or unclear
  no_answer --> scheduled: retry allowed
  qualified --> handed_over: a person is found
  new --> invalid_number
```

The picture shows the usual way. In truth a state is always computed afresh by `deriveState` in `app/lead-lifecycle.mjs`. "Opted out" wins over everything.

On the Lead desk every state belongs to exactly one view: not called yet, with the AI, needs a person, called, do not call. A test proves that no lead can be missing from all of them.

## What stops a call

Opted out or on the do-not-call list; no consent; outside the allowed hours; an open call to the same number; too many tries; business, agent or provider switched off; spending limit; an earlier call whose end is unknown. The last one is never dialled again by the machine. A person decides.

Background: `server/aivoice/gates.mjs`, checked when queued and once more right before dialling.
