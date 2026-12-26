# Voice engine: third-party software and models

Nothing from the evaluated repositories was copied into this project. Pipecat is installed as a package. Versions are fixed in `requirements.txt`; each package's licence text is installed with it.

## Main packages

| Package | Licence |
|---|---|
| pipecat-ai 1.19.0 | BSD-2-Clause |
| fastapi, onnxruntime, onnx-asr, faster-whisper, ctranslate2 | MIT |
| numpy, websockets, soundfile, av | BSD-3-Clause (numpy lists further permissive licences) |
| num2words | LGPL, used unmodified as an installed package |

The `av` and `soundfile` packages contain compiled FFmpeg and libsndfile libraries, which have their own LGPL terms. Review these before giving the worker, or a container image of it, to a client.

## Models, downloaded separately by `fetch_models.py`

| Name | Model | Licence and duty |
|---|---|---|
| `tts-kn` | sulabhkatiyar/indic-tiny-tts-kannada | Code MIT; voices CC BY 4.0, so credit is required; romanised data CC BY-SA 4.0; Vocos MIT |
| `stt-kn` | adalat-ai/koyal-kn-120m-1.0-onnx | CC BY 4.0, credit required |
| `whisper-small` | Systran/faster-whisper-small | MIT |
| `llm` | unsloth/gemma-4-E2B-it-qat-GGUF | Apache-2.0 |

Only the male Kannada voice is offered. The model's documentation does not show that the female speaker consented to this use.

llama.cpp (MIT) runs the language model and is installed separately.
