# Provider guide

Every calling provider is optional, Exotel included. With none connected, agents, campaigns, documents, reports and simulation still work.

**None of these connections has been used with a real account.** They were built from the official documentation listed at the end and tested against mocks. Do the "first real test" below before relying on any of them.

## What each one can do here

| | Exotel | Twilio | Plivo | Asterisk | FreeSWITCH | SIP trunk | Android SIM |
|---|:-:|:-:|:-:|:-:|:-:|:-:|:-:|
| Outgoing AI calls | Yes¹ | Yes | Yes | Yes | Yes | via PBX | No |
| Incoming AI calls | Yes¹ | Yes | Yes | Yes | Yes | via PBX | No |
| Signed status messages | No² | Yes | Yes | No² | No² | No² | — |
| Result lookup | Yes | Yes | Yes | Only "still active?" | Only "still active?" | via PBX | — |
| Recording import | Yes | Yes | Upload by hand | Upload by hand | Upload by hand | Upload by hand | Upload by hand |
| Live transfer to a person | No³ | Yes | Yes | No³ | No³ | No³ | — |
| Customer can interrupt | Yes | Yes | Yes | Yes | No⁴ | as PBX | — |

1. Needs the Voicebot applet, which Exotel enables per account. Not every account has it.
2. Uses a long private address instead. Exotel results are also confirmed through its Call Details API.
3. Your team gets an urgent task and notification instead.
4. `mod_audio_stream` has no documented command to stop a reply that is playing.

Android does not give apps the audio of a mobile call, so an AI agent cannot talk on a SIM call. The Android app only tracks permitted calls and lets staff add consented recordings.

## Steps for any provider

1. The administrator sets `CRM_EXTERNAL=enabled`, an HTTPS `CRM_ORIGIN` and `CHANNEL_KEY`, and runs the dedicated server.
2. **AI Voice → Integrations → Calling → Add.** Enter the credentials and your cost per minute.
3. **Test connection.** This reads account details and never places a call.
4. **Approve** (owner), with a monthly spending limit. Changing the price or credentials later needs approval again. Then **Switch on**.
5. **Phone Numbers → Add number.** Tick "authorised" only if the provider approved it for this business and use.
6. Add speech recognition and speech output the same way. Test them and approve them.
7. **Settings → General:** choose the defaults. Fallbacks are used only if listed there and approved.
8. **Settings → Languages:** have a fluent speaker test each language and record the result.
9. **Settings → Real calls:** complete the checklist and approve.

**First real test:** call one phone you own, with recorded consent, a ₹50 limit and one call at a time. Check audio in both directions, interruption, hang-up, final status, duration and cost before calling anyone else.

An agent or a campaign can name its own provider and number. Otherwise the workspace default is used.

## Switching one off

**Integrations → Switch off** stops new work at once. Waiting calls go on hold or move to approved fallbacks, as set on the connection. Active calls finish or are ended. History, recordings and leads stay. You can also delete the saved credentials. The Super Admin can block a provider in every workspace under **Settings → Provider access**.

**Settings → Real calls → Switch off all real calls now** is the emergency stop for a workspace.

## Exotel

- Account SID, API key and token, and region (Mumbai or Singapore), from the Exotel dashboard.
- In App Bazaar, make a flow with the Voicebot applet. Paste in the **Voicebot stream address** from Integrations. Enter the flow ID in the CRM.
- For incoming calls, assign that flow to your ExoPhone.
- Keep recording off in the flow unless every caller has agreed. The flow controls it, not only the CRM.
- Check on the first test: that `Calls/connect.json` returns JSON on your account, and that the stream is 16-bit PCM at 8 kHz. Exotel's pages disagree on the audio format.

## Twilio

- Account SID and auth token. Set the number's voice webhook to the **Incoming call address** (POST).
- Calling Indian numbers depends on your account, caller ID and local rules. Confirm with Twilio first.

## Plivo

- Auth ID and token. Set the application's answer URL to the **Incoming call address** (POST).

## Asterisk (20.16, 21.11, 22.6, 23.0 or newer)

You need ARI, `chan_websocket` and an authorised trunk from a licensed operator. Add a private server's `host:port` to `CRM_VOICE_PRIVATE_HOSTS`.

`websocket_client.conf` (check the field names for your version):

```ini
[priority]
type = websocket_client
connection_type = per_call_config
uri = wss://crm.example.com/api/media/voice
protocols = media
```

`extensions.conf`. Replace the address with the **Status address** from Integrations:

```ini
[globals]
CRM=https://crm.example.com/api/hooks/voice/PROVIDER/KEY

[priority-ai]                       ; outgoing: runs when the customer answers
exten => s,1,Set(CHANNEL(hangup_handler_push)=priority-end,s,1)
 same => n,Set(X=${CURL(${PRIORITY_STATUS_URL},call=${PRIORITY_CALL_ID}&id=${UNIQUEID}&status=answered)})
 same => n,Dial(WebSocket/priority/c(slin)v(call=${PRIORITY_CALL_ID},token=${PRIORITY_MEDIA_TOKEN}))
 same => n,Hangup()

[priority-in]                       ; incoming: send your number here
exten => _X.,1,Set(R=${CURL(${CRM}/answer,id=${UNIQUEID}&from=${URIENCODE(${CALLERID(num)})}&to=${EXTEN}&direction=inbound)})
 same => n,GotoIf($["${R}"=""]?closed)
 same => n,Set(PRIORITY_CALL_ID=${CUT(R,\,,1)})
 same => n,Set(PRIORITY_STATUS_URL=${CRM})
 same => n,Set(CHANNEL(hangup_handler_push)=priority-end,s,1)
 same => n,Answer()
 same => n,Dial(WebSocket/priority/c(slin)v(call=${PRIORITY_CALL_ID},token=${CUT(R,\,,2)}))
 same => n(closed),Hangup()

[priority-end]
exten => s,1,Set(X=${CURL(${PRIORITY_STATUS_URL},call=${PRIORITY_CALL_ID}&id=${UNIQUEID}&status=completed&seconds=${CDR(billsec)})})
 same => n,Return()
```

`slin` must be 16-bit, 8 kHz. This dial plan has not been run on a PBX. If nobody answers, the CRM notices within about three minutes that the channel is gone.

## FreeSWITCH

You need `mod_xml_rpc` on a private network or behind TLS, `mod_curl`, a gateway, and an audio module such as `mod_audio_stream`. Its community edition is AGPL-3.0; check that the licence suits you.

- The CRM starts the call and sends the answered call to the extension named in the connection (`priority_ai`).
- That extension must run `uuid_audio_stream ${uuid} start ${priority_media_url} mono 8k`, post `status=answered` and `status=completed&seconds=…` with `call=${priority_call_id}&id=${uuid}` to `${priority_status_url}`, and keep the call open.
- The module writes each reply to a file and raises `mod_audio_stream::play`. **You need a small script that plays that file to the caller.** It is not included.
- For incoming calls, post `id`, `from`, `to` and `direction=inbound` to the **Incoming call address**. The reply is the audio address, or empty if nobody answers.

Of all the options this needs the most work of your own. Prefer Asterisk for a self-hosted setup.

## SIP trunk

Choose the trunk name and the Asterisk or FreeSWITCH connection that carries it. A trunk alone has no call control.

## Speech and language services

| Kind | Options |
|---|---|
| Speech recognition | Whisper on the CRM server, or any service with an OpenAI-style `/audio/transcriptions` address |
| Language model (optional) | Ollama on your server, or any OpenAI-style `/chat/completions` service |
| Speech output | Any OpenAI-style `/audio/speech` service, or your own server returning 16-bit mono WAV |

- With no language model, agents use the built-in dialogue rules. They ask the set questions and quote documents.
- With one, it only rephrases passages that were found. Replies containing a figure that is not in the source are thrown away.
- Whisper on a CPU is likely too slow for natural conversation. Measure it on your server; every call shows its reply times.
- A cloud service receives customers' speech or words. Approving it is the owner's decision.

## Sources

- Exotel: developer.exotel.com/docs/voice-v1/overview, /api-reference/connect-to-flow, /api-reference/status-callback, /api-reference/call-details, /docs/agentstream/stream-voicebot-applet
- Twilio: www.twilio.com/docs/voice/api/call-resource, /docs/usage/webhooks/webhooks-security, /docs/voice/media-streams/websocket-messages
- Plivo: plivo.com/docs/voice/api/call/make-a-call, www.plivo.com/docs/voice/concepts/signature-validation, docs.plivo.com/docs/voice-agents/audio-streaming
- Asterisk: docs.asterisk.org/Configuration/Channel-Drivers/WebSocket, ARI channels
- FreeSWITCH: developer.signalwire.com/freeswitch (mod_xml_rpc), github.com/amigniter/mod_audio_stream
