# Provider contracts

How to add a service without touching agents, campaigns or screens.

## Speech and language services

Described once in `aiAdapters` in `server/aivoice/ai.mjs`, grouped as `stt`, `llm`, `tts` and `embedding`.

| Property | Meaning |
|---|---|
| `label`, `fields`, `note` | What the settings form shows. A field marked secret is encrypted and never sent back |
| `paid` | Needs the owner's approval and a spending limit |
| `live` | Usable in a spoken conversation through the voice engine |
| `batch` | Usable without the engine, one request at a time |
| `languages` | Languages it handles; empty means it decides |
| `ready` | Whether it can run on this installation |
| `chat`, `transcribe`, `speak`, `embed` | The request itself, for use outside a conversation |

For live use, add the same type to `make_stt`, `make_llm` or `make_tts` in `voice-engine/speech.py`. A service that speaks the OpenAI format needs no code.

Rules:

- All outside requests go through `server/aivoice/net.mjs`: HTTPS, or a private host the administrator listed, no redirects, a time limit.
- Report usage in seconds, characters or tokens. The CRM multiplies it by the price the owner entered. Say "estimate" unless the service confirmed the cost.
- Errors shown to people must not contain the service's reply; it can hold keys or customer text.
- **An adapter that compiles is not a working service.** It stays "Not tested" until a connection test, and unproven for a language until someone has listened to it.

## Calling providers

Described in `server/aivoice/telephony.mjs`: `place`, `lookup`, `hangup`, `answer`, `status`, `transfer`, and capability flags. A provider without a capability says so, and the CRM offers the alternative, for example a task instead of a live transfer.

- `place` returns *accepted*, *refused* or *unclear*. Unclear is never retried automatically.
- Status messages must be verified: a signature, a lookup, or at least a private address.
- Phone audio reaches the voice engine through the same protocol as the Playground, so an engine change does not touch telephony.

## Fallback

A fallback is used only if the owner listed it, it is approved, switched on and within its limits. For conversations it is chosen before the conversation starts. If a service fails in the middle, the caller hears an apology and the team gets the record; the service is not changed mid-sentence.
