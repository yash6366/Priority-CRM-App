# Playground: talk to an agent

**AI Voice → Playground.** You talk through your computer's microphone. No phone, number or calling provider is involved.

You need permission to test agents, a voice engine that shows **Ready**, and the CRM opened over HTTPS or on `localhost`. Browsers block the microphone otherwise.

## Start

1. Choose the agent, version and language.
2. Choose a fictional customer if the agent should save something. Real customers are not offered.
3. Tick the box that says where your voice goes.
4. **Start talking** and allow the microphone. Use headphones: without them the agent may hear itself.

You can interrupt at any time. **Stop** ends the conversation.

## What the states mean

| State | Meaning |
|---|---|
| Not configured | No voice engine, or no service for speech or language |
| Connecting | Starting |
| Listening | Your turn |
| Processing | Working out an answer |
| Speaking | The agent is talking |
| Interrupted | You spoke, so it stopped |
| Reconnecting | The connection dropped; it keeps trying for ten seconds |
| Failed, Ended | It is over. The reason is shown |

**What happened** shows the services used, the delay of each step, actions in the CRM, and sentences that were held back.

## Afterwards

Click a test under **Earlier tests** for the text, summary, actions, delays and usage. Write down what was misheard, what sounded unnatural and whether it cut you off, then **Save test**. Unsaved tests are deleted after a day. The sound itself is never kept.

## Report as a Kannada speaker

1. Open **Native Speakers** and choose a situation from the list.
2. Talk to Kavya in the Playground in Chrome or Edge. Press Stop at the end.
3. In the review, choose **Report on this conversation**.
4. Correct each line to what you really said. Mark the saved details and give your marks. Save.

Say honestly who spoke: recordings and computer voices are counted apart. To keep results of the demo after it stops, start it with `DEMO_DATA` set to a folder, for example `.dev-data/people`. **Download results** saves a table.

## Kavya's first test

Say these in your own words, with a fictional customer selected:

1. Greet her and say what your business is.
2. Ask how long website design takes. She should answer from the document.
3. Ask for a price that is not in the documents. She must not invent one.
4. Switch to English and back.
5. Interrupt her.
6. Say what you need and your budget.
7. Ask to be called tomorrow at 11.
8. Stop. Check the summary, the customer's record, and the task under **Tasks**.

## If something is wrong

| Problem | Try |
|---|---|
| "Microphone blocked" | Allow it in the browser's address bar, then reload |
| Voice engine not available | Ask the administrator to check that it is running |
| All places in use | Wait; the number of conversations is limited |
| It answers itself | Use headphones |
| It cuts you off | Note it. The waiting time can be raised by a developer |
