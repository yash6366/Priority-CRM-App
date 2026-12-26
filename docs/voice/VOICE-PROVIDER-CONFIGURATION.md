# Speech and language services

**AI Voice → Provider Management.** A conversation needs three: recognition (speech to text), a language model, and speech output.

| Service | Kind | Kannada | Paid | Tested here with the real service |
|---|---|:-:|:-:|---|
| Kannada recognition in the voice engine | Recognition | Yes | No | Yes, synthetic speech only |
| Whisper in the voice engine | Recognition | Poor | No | Yes. English only; it returned nothing for Kannada in our test |
| Sarvam AI | Recognition, speech | Yes | Yes | **No** |
| ElevenLabs | Speech | Check their list | Yes | **No** |
| OpenAI-compatible service | All, and knowledge search | Depends | Yes | **No** |
| Google Gemini | Language model | Yes | Yes | **No** |
| Own model server (llama.cpp, vLLM), Ollama | Language model | Depends on the model | No | llama.cpp only |
| Kannada voice in the voice engine | Speech | Yes, male | No | Yes |
| Own speech server (WAV) | Speech | Depends | No | **No** |
| Own embedding server (llama.cpp with bge-m3) | Knowledge search | Kannada, Hindi and English measured | No | Yes, on this computer |
| Ollama or OpenAI-compatible embeddings | Knowledge search | Depends | Second only | **No** |

## Connect one

1. **Add**, choose the service, enter its details. Keys are encrypted and never shown again.
2. Enter its **price** if it charges: per minute heard, per 1,000 characters, or per million tokens. Take it from your own contract; the CRM has no price list.
3. **Test connection.** For some services the page says it can only be proven by a short Playground conversation.
4. For a paid service: **Approve**, with a monthly limit. Only the owner or a Business Owner can. **Then switch it on.** Changing the price, address or key needs approval again.
5. Choose the default under **Settings → General**, or per agent under **Agent Builder → Providers**.

Outside services also need `CRM_EXTERNAL=enabled` on the server and **Outside AI services** switched on under Overview. Services on your own servers need neither, but a private address must be in `CRM_VOICE_PRIVATE_HOSTS`.

## Spending

- **Usage and Costs** shows measured usage times your price. It is an estimate, not the provider's bill.
- Limits: per service, per workspace per day and month, and per agent per day. A new conversation does not start if it would pass one.
- Set a limit at the provider too.

## Choosing for Kannada

- The local voice can be male or female: **Provider Management → Voice → Edit → Voice**. Both are free. [Read what is documented about the female one](../../voice-engine/THIRD-PARTY.md#the-two-kannada-voices) before customers hear it.
- Kannada people mix in English. Local recognition writes it in Kannada letters. The knowledge search understands common words like "Instagram" and "budget" written that way, but rarer names can be missed.
- Nobody has yet judged any of these voices with real customers. Listen first, and record your judgement under **Settings → Languages**.
