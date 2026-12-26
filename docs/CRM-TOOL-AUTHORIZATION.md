# What an agent may do in the CRM

The language model can only *ask*. `server/aivoice/tools.mjs` decides. The model has no database access and cannot name a customer: every request applies to the one customer in the conversation, in that workspace.

| Action | Setting on the agent | Effect |
|---|---|---|
| Search the knowledge base | always | Only documents attached to this agent |
| Read the customer | Read this customer’s name, service, city and stage | Name, service, company, city, stage. No phone number |
| Read earlier conversations | Read notes from earlier AI calls | Short notes from earlier AI calls |
| Save requirements | Save what the customer needs | A note, and empty fields the agent may fill |
| Mark as qualified | Mark a customer as qualified | Only after requirements were saved |
| Change status | Mark as contacted or not interested | Contacted or not interested. Never won or lost |
| Create a follow-up | Create follow-up tasks, or Schedule a callback | A task for the customer's owner |
| Request an appointment | Request an appointment | A request. A person confirms it |
| Ask for a person | Hand over to a person | Urgent task and notification |
| Record an opt-out | always | Blocks further calls at once |
| End the conversation | always | |

An agent cannot delete anything, send messages, see other customers, change prices or permissions, or run a query.

## Checks on every request

1. The action is switched on for this version of the agent.
2. The details have the expected form and length.
3. A repeated request gets the first answer; nothing is created twice.
4. The request and the result are stored in `voice_tool_calls`, including refusals. You see them in the call's details.

## When changes are written

- **Playground:** immediately, and only to fictional leads.
- **Phone calls:** collected, then written once when the call ends. An opt-out is stored at once.
- **Simulations:** suggested only, except for fictional leads.

## When the model forgets

Small models often say "I will arrange a call" without asking for it. So the CRM also acts by itself, through the same checks:

- A customer's request for a callback, appointment, person or opt-out is recognised by fixed rules.
- A sentence that claims something was arranged is not spoken unless it was recorded.
- If requirements were not saved by the end, they are extracted from the conversation. Numbers the customer never said are dropped. They are marked as AI-generated.
