# Automatic calling

26 December 2026. The AI agent can start a call by itself when something happens in the CRM. **Everything is off at first. No real call has been made.**

Open **AI Voice → Automatic Calling**.

## What can start a call

| Event | When exactly |
|---|---|
| New lead added in the CRM | A person adds one lead. Imported lists never start calls |
| Meta lead received | A Facebook or Instagram lead form sends a lead through a Meta source |
| Website enquiry received | A website lead source sends an enquiry, also from an existing customer |
| Follow-up becomes due | The task was marked "Let the AI call", or you chose every follow-up |
| Customer asked for a callback | In an earlier AI call. At the time they gave |
| Appointment reminder | Before an appointment a person confirmed. You choose how long before |
| Calling campaign started | Real campaigns only. A person still starts each one |
| Missed call | An incoming call is logged as missed, or a known customer rings and no agent can answer |

CRM Studio workflow rules can also ask for a call with the action "Let the AI call". It makes a follow-up marked for the AI, so "Follow-up becomes due" must be on.

Each event has its own switch, agent, waiting time, retries, time between tries, daily maximum, and choice of simulation or real call.

## What has to be true before a call

Checked when the event happens **and again right before every try**:

1. The main switch and that event's switch are on.
2. The customer has recorded consent for this number and is not on the do-not-call list.
3. The agent is published and switched on.
4. It is within calling hours. Real calls never leave 10:00 to 21:00 India time.
5. Workspace, provider and event limits allow it: calls a day, calls at once, money.
6. The provider is approved, tested and on (real calls).
7. The follow-up is still open and was not moved.
8. The customer was not called in the last 12 hours. You can change this. Callbacks they asked for and appointment reminders are exempt.

9. People have proved it (real calls): conversations by microphone, then one test call. See the [automation report](VOICE-AUTOMATION-REPORT.md#4-telephone-and-proof-before-real-calls).

**Pause** holds everything in its place until you press Continue.

If consent comes after the lead, the call is queued then, up to three days after the lead arrived. A first try that is more than three days late is dropped. Leads that may not be called are listed with the reason.

A customer who asks for a callback three times in a week is passed to a person.

## Real calls

Only the owner can choose "Real call", only when the [setup for real calls](VOICE-TELEPHONY-GUIDE.md#steps-for-any-provider) is complete, and only by typing `CALL AUTOMATICALLY`. Anyone who manages settings can switch it off.

**Emergency stop** switches off automatic calling and all real calls, ends calls in progress, pauses real campaigns and puts waiting calls on hold. The owner must then approve real calls again.

## During and after the call

- The agent says it is an AI. If a custom greeting leaves that out, the CRM adds it. This cannot be switched off.
- If the call is recorded, which needs its own consent, the agent says so first.
- After the call the transcript, summary, needs and result are saved, the lead is updated, a task is made and its owner is notified.
- An appointment is only a request until a person confirms it.
- A follow-up closes when the customer was reached. If nobody answered after the last try, its owner is told.

## Meta lead forms

1. **Provider Management → Lead sources → Add source**, type "Meta lead form". Enter your Meta app secret and Page access token. They are encrypted and never shown again.
2. Copy the address and verify token into the Meta app under Webhooks → Page, and subscribe to `leadgen`. The Page must also be subscribed to the app.
3. For consent, add an optional box to the form's custom disclaimer. Enter its key and its exact wording in the source. **Without that, leads arrive but are not called.** Sending the form is not consent.

Meta needs a public HTTPS address and the `leads_retrieval` permission, which may need Meta's app review.

## What was tested

| Check | Result |
|---|---|
| Rules, limits, consent, duplicates, retries, stop, permissions, Meta and website leads | Automated tests with scripted providers and an in-memory database |
| New lead → Exotel connection → two-way audio → CRM update | Automated test with a simulated Exotel, using its documented messages |
| The same, with the real local speech engine and language model at phone quality | One run, synthetic caller, mixed Kannada and English. Four replies measured: 2.3 to 3.1 seconds after the caller stopped. Need, city and an 11:00 callback were saved. No price was invented, but the agent did not say it did not know the price |
| The page itself | Browser: a new lead was called in simulation without pressing anything |

**Not tested:** a real phone line, a real Exotel or Meta account, a person speaking, several calls at once, real recording.

## What still blocks real calls

1. A person completes [Kavya's test](VOICE-PLAYGROUND-GUIDE.md#kavyas-first-test) with a microphone.
2. A Kannada speaker checks the new AI and recording sentences in each language you use. They were written by AI.
3. A server that stays on, with HTTPS, running this CRM and the voice engine.
4. An Exotel account with AgentStream enabled and an ExoPhone, or another provider.
5. The [compliance checklist](VOICE-COMPLIANCE-CHECKLIST.md), confirmed by the operator or a lawyer.
6. The owner's approvals and spending limits, then one supervised call to a named phone that you own.
7. Your real services and prices in the knowledge base.
