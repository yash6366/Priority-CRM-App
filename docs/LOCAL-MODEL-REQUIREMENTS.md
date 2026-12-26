# Local model requirements

Measured 26 December 2026.

## Installed and working

| Purpose | Model and fixed version | Size | Licence | Runs on |
|---|---|---:|---|---|
| Kannada recognition | adalat-ai/koyal-kn-120m-1.0-onnx, `6ec535a` | 201 MB | CC BY 4.0, credit required | Processor |
| Kannada voice | sulabhkatiyar/indic-tiny-tts-kannada, `94eeabb` | 96 MB | Code MIT; voices CC BY 4.0, credit required | Processor |
| Reasoning | Gemma 4 E2B, unsloth QAT Q4_K_XL, `66a399f` | 2,620 MB | Apache-2.0 | Graphics card, with part in memory |
| Other recognition | Systran/faster-whisper-small, `536b066` | 486 MB | MIT | Processor. Usable for English; poor for Hindi; unusable for Kannada |
| Voice activity | Silero VAD, included with Pipecat 1.19.0 | 2 MB | See the package | Processor |
| End of sentence | Smart Turn 3.2, included with Pipecat | 9 MB | See the package | Processor |

Model server: llama.cpp build 13712. Third-party duties, including the open question about the female voice's recorded consent, are in `voice-engine/THIRD-PARTY.md`.

Downloads are fixed to these versions and checked by `voice-engine/fetch_models.py`.

**These files are in a temporary folder, not in a permanent place.** Install them permanently before relying on them:

```powershell
python voice-engine/fetch_models.py D:/Priority/voice-models tts-kn stt-kn whisper-small llm
```

## Missing

| Purpose | Candidate | Published | Note |
|---|---|---|---|
| Search by meaning | BAAI/bge-m3 | MIT, open download | 4.6 GB for all files; a single format is smaller. Runs in Ollama, which is not installed |
| Search by meaning, smaller | intfloat/multilingual-e5-small | MIT, open download | 2.3 GB for all formats; one is much smaller |
| Hindi and other Indian languages, recognition | ai4bharat/indic-conformer-600m-multilingual | MIT, but access must be requested | 2.6 GB. No code for it yet |
| Hindi voice | ai4bharat/IndicF5 | MIT, but access must be requested | 1.4 GB. No code for it yet; can be tried through the "own speech server" connection |
| English voice | Not chosen | | |

None of these was installed or tested. Sizes and licences are what the publisher's page listed that day.

## This computer

| | |
|---|---|
| Processor | AMD Ryzen 7 7445HS, 6 cores, 12 threads |
| Memory | 16 GB |
| Graphics | NVIDIA RTX 4050 Laptop, 6 GB |
| Free storage | C: 58 GB, D: 48 GB |
| System | Windows 11 Home (Insider Preview) |

## Measured

| | |
|---|---:|
| Load Kannada recognition | 1.1 to 1.6 s |
| Load Kannada voice | 0.8 s |
| Load Whisper small | 2.0 s |
| Load the language model | about 9 s |
| Kannada recognition of a long sentence (about 14 s) | 0.57 s, 19 times faster than speech |
| Whisper small, English | 2.6 s a sentence, 3.4 times faster than speech |
| Whisper small, Hindi | 4.5 s a sentence |
| Voice, short sentences | 0.09 to 0.23 s |
| Language model | reads 138 and writes 96 tokens a second |

Highest use:

| | One conversation | Up to three at once |
|---|---:|---:|
| Voice engine memory | 1.2 GB | 1.7 GB |
| Language model memory | 2.8 GB | 2.9 GB |
| CRM memory | 0.4 GB | 0.4 GB |
| Voice engine processor | 6.8 threads | 7.9 threads |
| Graphics memory, all programs | 1.5 GB | 1.5 GB |
| Graphics processor | 94% | 100% |

These are short peaks. The laptop was running two other demos and normal programs at the time.

## Recommended

| Use | Hardware | Basis |
|---|---|---|
| One conversation, for testing | 6 cores, 16 GB memory, 4 GB NVIDIA card, 10 GB free storage | Close to what was measured |
| Up to three at once | This computer's level, 6 GB card | Measured with short conversations only |
| Daily use, or a larger language model | 8 or more cores, 32 GB memory, 12 GB card or larger | **Estimate, not measured** |

Running the language model without a graphics card was not tested.
