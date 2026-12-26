# AI Voice automation: what was built, tested and still blocks real calls

26 December 2026. For Priority Ads Agency's own use. **No real call was made, no paid service was switched on, and automatic calling is off until the owner turns it on.**

Most of the queue existed already: work kept in PostgreSQL, leases, one waiting call per number, bounded retries, consent and spending checks under a lock. This work closed the gaps.

## 1. The local AI looks after itself

`tools/voice-service.mjs`. Commands are in the [development guide](VOICE-ENGINE-DEVELOPMENT.md#run-everything-together).

| Asked for | How it works now |
|---|---|
| Starts with Windows | `startup install <settings file>` sets it up, `startup` shows it, `startup uninstall` removes it. At sign-in, not before |
| Loading, warm-up, readiness | Each part is "Ready" only after it answered a real request |
| Watching and recovery | A part that stops is started again, more slowly each time. After six failures in ten minutes it is tried every ten minutes |
| The manager itself fails | Windows starts it again within five minutes. New |
| No second copy | A second start ends before it starts anything. Copies left by a crash are ended first |
| A stop lasts | "Stop" and "off" are remembered through a crash and a restart. New |
| The CRM server too | Optional: `VOICE_CRM_ENV=<file>` keeps the CRM server, which starts the calls, running as well. New, off by default |
| Development and production apart | `VOICE_PROFILE`: separate ports, logs, startup task and secret. One refuses the other's secret. New |

## 2. What starts a call

Each event has its own switch, agent, retries, daily limit, and simulation or real. New: **appointment reminder**, and the workflow action **"Let the AI call"** in CRM Studio, which makes a follow-up marked for the AI.

A reminder goes only to appointments a person confirmed, once, a set time before. The agent asks whether the customer is coming. It never changes the appointment: a "no" becomes a request for a person, an unclear answer is reported as unclear. It has wording in English, Kannada, mixed Kannada and Hindi. **That wording was written by AI and no native speaker has checked it.**

## 3. The queue

New: **Pause and Continue** (events still join the queue), **Try again** for one call, and **calling limits** on the same page.

- "Try again" is for calls on hold, failed or not answered, at most six tries in all. A call whose fate is unknown is never repeated: a person looks at the provider's record first.
- Right before every try, under one lock: switches, consent, do-not-call list, hours, limits, money, provider, and the proof below.
- A failure in one part of the work no longer stops the others.

## 4. Telephone, and proof before real calls

Any of the five provider types works; Exotel is one of them. No browser or phone app has to stay open. New rule, which no approval replaces:

1. **Conversations by microphone first.** Kannada: the native speakers' acceptance. Other languages: at least one person's test, and nothing invented in the latest one.
2. **Then one test telephone.** The owner enters its number under Settings, First test call. No other number can be called, or answered by the AI.
3. **Only a fully passed test call opens the rest**, including automatic calls and campaigns.

If AI Voice was already making real calls before this change, they stop until both proofs are recorded.

## 5. After each call

Unchanged: permitted transcript and summary, details only with the customer's own words behind them, a task, a notice to the owner of the lead, opt-outs at once. New: reminder answers appear under Appointments.

## 6. The founder's page

AI Voice, Automatic Calling. New "Now" section: AI engine, background worker, each provider and why it cannot call, calls in progress, due, scheduled, on hold, to check, next call, money, and today's results. Simulations and real calls are counted apart. The background worker writes a sign of life to the database; if it is silent for a minute the page says so.

**Emergency stop** switches off automatic and real calls, ends calls in progress, pauses real campaigns and holds waiting calls. New: a call that was just being placed is ended too. If the provider does not confirm, the owner is told to end it by hand.

## 7. What was tested

| Check | How | Result |
|---|---|---|
| All automated tests, with fictional people and pretend providers | 166 Node tests, 14 Python engine tests | All passed |
| Service recovery | Killed the real manager with the three real models loaded | Back by itself after 33 seconds, all parts ready about 10 seconds later, no second copy |
| A stop lasts | Stopped it, then ran the command Windows uses | Stayed off until a person said "on" |
| Scheduled calls, pause, continue | In the browser: two simulated calls came due while paused | None ran. After Continue both ran and finished |
| Emergency stop, limits | In the browser | Limit saved. After the stop, automatic calling was off and the scheduled call went on hold instead of running |
| Duplicates, consent, CRM updates, retries, uncertain calls, stop while placing | Automated tests | Passed |
| Database change on an older database | Automated test in a separate in-memory database | Passed |
| **Restart of the computer** | **Not tested.** Needs you to restart it | Open |
| The new page with the real voice engine connected | In the browser | Engine and worker shown as working |
| **Real telephone call** | **Not done** | Blocked, see below |

## 8. What still blocks real calls

1. **Native Kannada speakers.** At least five, every situation tried by two. None has tested yet.
2. **A computer or server that stays on** with this CRM, the voice engine and a public HTTPS address. **The live site runs on Vercel, which has no background worker and cannot hold a call.** Nothing there starts by itself.
3. **A phone provider and number**, with its paid plan approved by the owner.
4. **The [compliance checklist](VOICE-COMPLIANCE-CHECKLIST.md)**, confirmed by the operator or a lawyer.
5. **One authorised test call**: the owner's approval, a named telephone, and its owner's agreement. This could not be done without points 1 to 4.
6. **One real restart of this computer.** The AI starts at sign-in; if nobody signs in to Windows, it does not run.

## 9. Before this goes live

It adds one database change, `0013_voice_automation.sql`: additive, applied by itself at the first request. Push to `main` only after the owner agrees.
