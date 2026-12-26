# Remaining work, in order

26 December 2026, commit `db5e653` on `main`. Only corrections and checks. No new features are proposed. "Owner" means a decision or an action only the agency can take.

## 1. Before more staff use it

| Step | Findings | Done when |
|---|---|---|
| Access editor starts from the person's present rights and saves all of them; Android sends access only when it was edited | S-03/D2, A3 | Changing one box changes one right, on web and Android |
| Rules cannot block saving or loading; the target must be a real member | D4 | A bad rule shows an error on the rule, and the CRM still opens |
| "Stage changed" fires only when it changed | D1 | Editing a city creates nothing |
| Stages read from the settings everywhere; mark which stage means won or lost | D3, A12 | A preset with other stages shows every lead and the right totals |
| Android keeps every save while busy | A1 | Ten notes during a hanging sync all arrive once |
| Recording must match number and time, or ask the person | A2 | A voice memo and a missed call are never attached |
| Removing a field or using a preset keeps old values | D7 | Values return when the field returns |

## 2. Before the CRM is relied on every day

- Passwords of 10 or more characters and a limit per account (S-04). Record sign-ins and access changes (S-06).
- Task and AI summary respect the lead and module rights (S-01, S-02).
- Read documents outside the main thread with a time limit (S-05).
- Page headers in `vercel.json` (O-1).
- Complete backup, a restore, and one rehearsal (D17).
- Notices for reassignment and tasks (D12), staff import (D10), WhatsApp duplicates (D11), old leads with new required fields (D8).
- Android: A4 to A11 and A14, then the lint error.
- **Owner:** Android signing key, kept safely in two places.
- The other P2 and P3 items in the detailed reports, and correct the documents that promise too much.

## 3. Before the AI speaks to customers

1. Services only from the business list; timeline only from a sentence about starting (V-1).
2. Fixed answers for discounts, guarantees and "I don't know" (V-2, V-4). Every "I will tell the team" creates a task (V-3).
3. Measure replies again on mains power (V-5).
4. **Owner:** five native Kannada speakers use the Native Speakers screen.
5. **Owner:** IISc's answer about the female voice, or use the male voice.
6. Restart the computer once and see the AI return.

## 4. Before the AI calls by itself

1. Always-on server with a public secure address (O-2).
2. **Owner:** one provider, a number, and a check of Indian calling rules by a qualified person.
3. **Owner:** approve one test call to a team member's own phone, then complete the nine checks on the First test call screen.
4. A few calls to people who agreed, watched live, before any campaign.

## Decisions for the owner

English and Hindi voices; several pipelines; push messages on Android; timed social posts. They are missing or only saved as a setting. They are not needed for the steps above.
