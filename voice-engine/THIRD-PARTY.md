# Voice engine: third-party software and models

Nothing from the evaluated repositories was copied into this project. Pipecat is installed as a package. Versions are fixed in `requirements.txt`; each package's licence text is installed with it.

## Main packages

| Package | Licence |
|---|---|
| pipecat-ai 1.19.0 | BSD-2-Clause |
| fastapi, onnxruntime, onnx-asr, faster-whisper, ctranslate2 | MIT |
| numpy, websockets, soundfile, av | BSD-3-Clause (numpy lists further permissive licences) |
| num2words | LGPL, used unmodified as an installed package |
| certifi, tqdm | MPL-2.0 (tqdm also MIT), used unmodified |
| sarvamai | States no licence in its package data. Used only when Sarvam is chosen; check before passing the worker on |

The `av` and `soundfile` packages contain compiled FFmpeg and libsndfile libraries, which have their own LGPL terms. Review these before giving the worker, or a container image of it, to a client.

## Models, downloaded separately by `fetch_models.py`

| Name | Model | Licence and duty |
|---|---|---|
| `tts-kn` | sulabhkatiyar/indic-tiny-tts-kannada | Code MIT; voices CC BY 4.0, so credit is required; romanised data CC BY-SA 4.0; Vocos MIT |
| `stt-kn` | adalat-ai/koyal-kn-120m-1.0-onnx | CC BY 4.0, credit required |
| `whisper-small` | Systran/faster-whisper-small | MIT |
| `llm` | unsloth/gemma-4-E2B-it-qat-GGUF | Apache-2.0 |
| `embed` | gpustack/bge-m3-GGUF, from BAAI/bge-m3 | MIT |

### The two Kannada voices

| Voice | Recordings | What is documented |
|---|---|---|
| male (default) | AI4Bharat Rasa | CC BY 4.0. The Rasa paper (arxiv.org/abs/2407.14056) says its artists were paid and signed consent for research and commercial use, including AI voices |
| female | SYSPIN / LIMMITS, IISc Bangalore, SPIRE Lab | CC BY 4.0. The SYSPIN terms (2 December 2022) say IISc owns and licenses the recordings. IISc describes professional voice artists. **We found no published statement about the speaker's signed consent.** Ask contact.syspin@iisc.ac.in before using it with customers |

Credit for both: indic-tiny-tts-kannada by sulabhkatiyar; AI4Bharat Rasa; SYSPIN corpus, Indian Institute of Science, Bangalore. The engine makes the female voice louder and faster than the original.

llama.cpp (MIT) runs the language model and the search model and is installed separately. Its download contains the OpenMP licence but not its own MIT text; add that before passing the program on.
