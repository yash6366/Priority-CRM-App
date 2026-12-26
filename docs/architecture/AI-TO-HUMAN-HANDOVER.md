# From the AI to a person

A handover begins when a call ends with **qualified**, **wants an appointment** or **asked for a person**. A wished callback becomes a task with its time instead.

```mermaid
sequenceDiagram
  participant C as Call ends
  participant D as Database, one transaction
  participant P as Person
  C->>D: save result, facts, summary
  C->>D: lock the business
  C->>D: handover with key call:<id>, only if new
  C->>D: choose the person, own the lead, task, notice, stage
  D-->>P: notice and task
  P->>D: accept, then contact, then close
```

All of it is saved, or nothing. A repeated message from a provider finds the key and changes nothing.

## Who gets the customer

1. The person named in the agent.
2. The customer's own salesperson.
3. The rule of the business (AI Voice → Settings):

| Rule | Meaning |
|---|---|
| Own salesperson, otherwise the named person | Default for the agency |
| Take turns | Default for a new business |
| Fewest open customers | |
| By hand | Everybody waits for assignment, unless the agent names a person. Step 2 is left out |

Only active people of the same business who may read leads. Left out: anyone marked away, over their limit, outside the chosen team, or who listed other languages or services. An empty list means "any". Business Admins are not in the rotation.

**Nobody fits:** the customer stands at the top of the Lead desk as "Waiting for a person", with the reason, and the admins get a notice. Nothing is hidden.

## What the person sees

Kept apart on purpose:

- **What the customer said:** each fact with the sentence it comes from.
- **To be checked:** said unclearly, or not a service of the business.
- **Suggestions of the AI:** marked, never written into the lead.
- Summary, open questions, the time they asked for in their own words, and the conversation for those allowed to read it.
- **Simulated conversation** on every practice call.

"Accepted", "contacted" and "closed" are set by people. Logging a call or sending a message counts as contacted. Two people pressing at once: the second is told to refresh.

An appointment is always a **request**. The AI never says it is confirmed. A person confirms.
