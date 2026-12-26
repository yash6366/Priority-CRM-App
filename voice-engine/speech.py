"""Builds the speech recogniser, language model and voice chosen by the CRM.

Local models are loaded once and shared by every conversation. Hosted services are created
only when the CRM sends one, which it does only after the owner has approved that connection.
"""

import asyncio
import os
import re
import sys
import threading
from collections.abc import AsyncGenerator
from pathlib import Path

import aiohttp
import numpy as np
from loguru import logger

from pipecat.frames.frames import ErrorFrame, Frame, TranscriptionFrame
from pipecat.services.settings import STTSettings, TTSSettings
from pipecat.services.stt_service import SegmentedSTTService
from pipecat.services.tts_service import TTSService
from pipecat.transcriptions.language import Language
from pipecat.utils.time import time_now_iso8601

MODELS = Path(os.environ.get("ENGINE_MODELS", "models")).resolve()
THREADS = int(os.environ.get("ENGINE_THREADS", "4"))
_loaded, _lock = {}, threading.RLock()  # Loading one model may load another that it needs.


class NotReady(Exception):
    """A setup problem whose message is safe to show in the CRM."""


def shared(name, load):
    with _lock:
        if name not in _loaded:
            logger.info("loading {}", name)
            _loaded[name] = load()
        return _loaded[name]


def folder(name: str, needs: str) -> Path:
    path = MODELS / name
    if not (path / needs).exists():
        raise NotReady(f"The model files for {name} are not installed on the voice engine.")
    return path


def kannada_ears():
    import onnx_asr
    import onnxruntime

    options = onnxruntime.SessionOptions()
    options.intra_op_num_threads = THREADS
    return onnx_asr.load_model("nemo-conformer-tdt", folder("stt-kn", "vocab.txt"), quantization="int8", sess_options=options, providers=["CPUExecutionProvider"])


def listener():
    from vocabulary import Vocabulary

    return Vocabulary(shared("stt-kn", kannada_ears))


# How the Kannada voice should say English words it otherwise gets wrong. Checked by listening back with the recogniser.
SPOKEN = {"sure": "ಶೂರ್", "wrong": "ರಾಂಗ್", "callback": "ಕಾಲ್ ಬ್ಯಾಕ್", "call back": "ಕಾಲ್ ಬ್ಯಾಕ್", "ads": "ಆ್ಯಡ್ಸ್", "priority": "ಪ್ರಯಾರಿಟಿ", "agency": "ಏಜೆನ್ಸಿ"}


def spoken_form(text: str, own: dict[str, str] | None = None) -> str:
    """The text as the Kannada voice should read it. Only sound changes; the transcript keeps the original."""
    says = {k.lower(): v for k, v in {**SPOKEN, **(own or {})}.items() if k and v}
    names = "|".join(re.escape(k) for k in sorted(says, key=len, reverse=True))
    text = re.sub(rf"(?<![A-Za-z])({names})(?![A-Za-z])", lambda m: says[m[1].lower()], text, flags=re.I)
    # A phone number is read in two halves with a breath between them, digit by digit.
    return re.sub(r"(?<!\d)(\d{5})[ -]?(\d{5})(?!\d)", lambda m: " ".join(m[1]) + ", " + " ".join(m[2]), text)


def whisper_ears():
    from faster_whisper import WhisperModel

    return WhisperModel(str(folder("whisper-small", "model.bin")), device="cpu", compute_type="int8", cpu_threads=THREADS)


# The recordings behind the female voice are quieter and slower: loudness and pace that match the male one.
KANNADA_VOICES = {"male": (1.0, 1.0), "female": (2.7, 1.25)}


def kannada_speech(model, text: str, voice: str = "male", speed: float = 1.0) -> bytes:
    if voice not in KANNADA_VOICES:
        raise NotReady("The Kannada voice must be male or female.")
    gain, pace = KANNADA_VOICES[voice]
    wave = model.synthesize(text, voice=voice, speed=speed * pace, seed=1)
    return (np.clip(wave * gain, -1, 1) * 32767).astype(np.int16).tobytes()


def kannada_voice():
    path = folder("tts-kn", "onnx/vocoder.onnx")
    if str(path) not in sys.path:
        sys.path.append(str(path))
    from indic_tiny_tts.export.onnx_infer import TinyTTSOnnx

    return TinyTTSOnnx(path, threads=THREADS)


LOCAL = {("stt", "engine_kannada"): ("stt-kn", "vocab.txt"), ("stt", "engine_whisper"): ("whisper-small", "model.bin"), ("tts", "engine_kannada"): ("tts-kn", "onnx/vocoder.onnx")}


def installed() -> dict:
    return {f"{kind}:{name}": (MODELS / path / needs).exists() for (kind, name), (path, needs) in LOCAL.items()}


def warm() -> None:
    """Loads installed local models and runs each once."""
    for (kind, name), load in {("stt", "engine_kannada"): kannada_ears, ("tts", "engine_kannada"): kannada_voice}.items():
        if installed()[f"{kind}:{name}"]:
            model = shared(LOCAL[(kind, name)][0], load)
            if kind == "stt":
                model.recognize(np.zeros(16000, dtype=np.float32), sample_rate=16000)
                shared("vocabulary", listener)
            else:
                model.synthesize("ನಮಸ್ಕಾರ.", voice="male", seed=1)


class LocalSTT(SegmentedSTTService):
    """Transcribes each finished piece of speech in a thread, so audio keeps flowing."""

    def __init__(self, listen, language: Language, model: str):
        super().__init__(sample_rate=16000, settings=STTSettings(model=model, language=language))
        self._listen, self._language = listen, language
        self.likely: list[dict] = []  # Business terms that fit the sound of this turn; taken by TurnGate.

    def can_generate_metrics(self) -> bool:
        return True

    @property
    def wants_wav_segments(self) -> bool:
        return False

    @property
    def segment_sample_rate(self) -> int:
        return 16000

    async def run_stt(self, audio: bytes) -> AsyncGenerator[Frame | None, None]:
        try:
            await self.start_processing_metrics()
            samples = np.frombuffer(audio, dtype=np.int16).astype(np.float32) / 32768.0
            text, language = await asyncio.to_thread(self._listen, samples)
            await self.stop_processing_metrics()
        except Exception as e:
            logger.exception("recognition failed")
            yield ErrorFrame(error=f"Speech recognition failed: {type(e).__name__}")
            return
        if text.strip():
            yield TranscriptionFrame(text.strip(), self._user_id, time_now_iso8601(), language or self._language)


class SampleTTS(TTSService):
    """Speaks one sentence at a time from a function or web service that returns whole audio."""

    def __init__(self, speak, model: str, voice: str = ""):
        super().__init__(push_start_frame=True, push_stop_frames=True, settings=TTSSettings(model=model, voice=voice, language=None))
        self._speak = speak

    def can_generate_metrics(self) -> bool:
        return True

    async def run_tts(self, text: str, context_id: str) -> AsyncGenerator[Frame | None, None]:
        try:
            await self.start_tts_usage_metrics(text)
            pcm, rate = await self._speak(text)
            await self.stop_ttfb_metrics()

            async def pieces():
                step = rate // 5 * 2
                for i in range(0, len(pcm), step):
                    yield pcm[i : i + step]

            async for frame in self._stream_audio_frames_from_iterator(pieces(), in_sample_rate=rate, context_id=context_id):
                yield frame
        except Exception as e:
            logger.exception("speech failed")
            yield ErrorFrame(error=f"Speech output failed: {type(e).__name__}")


def wav_audio(data: bytes) -> tuple[bytes, int]:
    if data[:4] != b"RIFF" or data[8:12] != b"WAVE":
        raise ValueError("not WAV")
    at, rate = 12, 0
    while at + 8 <= len(data):
        name, size = data[at : at + 4], int.from_bytes(data[at + 4 : at + 8], "little")
        body = data[at + 8 : at + 8 + size]
        if name == b"fmt ":
            if body[:4] != b"\x01\x00\x01\x00" or body[14:16] != b"\x10\x00":
                raise ValueError("not 16-bit mono")
            rate = int.from_bytes(body[4:8], "little")
        elif name == b"data" and rate:
            return body[: len(body) & ~1], rate
        at += 8 + size + size % 2
    raise ValueError("incomplete WAV")


async def post(url: str, key: str, body: dict) -> bytes:
    headers = {"Authorization": "Bearer " + key} if key else {}
    async with aiohttp.ClientSession(timeout=aiohttp.ClientTimeout(total=15)) as web:
        async with web.post(url, json=body, headers=headers, allow_redirects=False) as r:
            if r.status != 200:
                raise RuntimeError(f"HTTP {r.status}")
            return await r.content.read(8_000_000)


def regional(code: str) -> Language:
    return Language(code + "-IN")


async def make_stt(p: dict, setup: dict):
    kind, c, code = p["type"], p.get("config", {}), setup["language"]
    if kind == "engine_kannada":
        model = await asyncio.to_thread(shared, "stt-kn", kannada_ears)
        words = [w for w in setup.get("vocabulary", []) if w.get("name") and w.get("say")]
        ears = await asyncio.to_thread(shared, "vocabulary", listener) if words else None

        def hear(samples):
            if ears:
                try:
                    text, options = ears.suggest(samples, words)
                    service.likely += options
                    return text, None
                except Exception:
                    logger.exception("the vocabulary check failed; plain recognition is used")
            return model.recognize(samples, sample_rate=16000), None

        service = LocalSTT(hear, Language.KN, "koyal-kn-120m")
        return service
    if kind == "engine_whisper":
        model = await asyncio.to_thread(shared, "whisper-small", whisper_ears)
        terms = ", ".join(setup.get("terms", []))[:400] or None

        def listen(samples):
            # With several agent languages the model decides which one it heard.
            parts, info = model.transcribe(samples, language=code if len(setup["languages"]) == 1 else None, beam_size=1, condition_on_previous_text=False, initial_prompt=terms)
            text = " ".join(x.text.strip() for x in parts if x.no_speech_prob < 0.6 and x.compression_ratio < 2.4)
            try:
                return text, Language(info.language)
            except ValueError:
                return text, None

        return LocalSTT(listen, Language(code), "faster-whisper-small")
    if kind == "openai_compatible":
        from pipecat.services.openai.stt import OpenAISTTService

        return OpenAISTTService(api_key=p.get("key") or "none", base_url=c["url"], settings=OpenAISTTService.Settings(model=c["model"], language=Language(code)))
    if kind == "sarvam":
        from pipecat.services.sarvam.stt import SarvamRealtimeSTTService as S

        only = len(setup["languages"]) == 1
        return S(api_key=p["key"], endpointing="manual", settings=S.Settings(model=c["model"], mode=c["mode"], language=regional(code) if only else None, keyterms=setup.get("terms") or None))
    raise NotReady("The voice engine does not know this speech recognition type.")


async def make_llm(p: dict, setup: dict):
    from pipecat.services.openai.llm import OpenAILLMService

    c = p.get("config", {})
    if p["type"] not in ("ollama", "openai_compatible", "own_model", "gemini"):
        raise NotReady("The voice engine does not know this language model type.")
    settings = OpenAILLMService.Settings(model=c.get("model") or "default", temperature=0.3, system_instruction=setup["prompt"])
    if p["type"] in ("ollama", "own_model"):
        settings.max_tokens = 220
    return OpenAILLMService(api_key=p.get("key") or "none", base_url=c["url"], settings=settings, retry_timeout_secs=15.0)


async def make_tts(p: dict, setup: dict):
    kind, c, code = p["type"], p.get("config", {}), setup["language"]
    voice, speed = setup.get("voice", {}).get("name") or "", float(setup.get("voice", {}).get("speed") or 1)
    if kind == "engine_kannada":
        model = await asyncio.to_thread(shared, "tts-kn", kannada_voice)

        async def speak(text):
            return await asyncio.to_thread(kannada_speech, model, spoken_form(text, setup.get("pronounce")), c.get("voice") or "male", speed), model.sample_rate

        return SampleTTS(speak, "indic-tiny-tts-kannada", c.get("voice") or "male")
    if kind == "wav_server":

        async def speak(text):
            return wav_audio(await post(c["url"], p.get("key", ""), {"text": text, "language": code, "voice": voice, "speed": speed}))

        return SampleTTS(speak, "wav_server", voice)
    if kind == "openai_compatible":

        async def speak(text):
            data = await post(c["url"] + "/audio/speech", p.get("key", ""), {"model": c["model"], "voice": voice or c["voice"], "input": text, "speed": speed, "response_format": "pcm"})
            return data[: len(data) & ~1], 24000

        return SampleTTS(speak, c["model"], voice or c["voice"])
    if kind == "sarvam":
        from pipecat.services.sarvam.tts import SarvamTTSService as S

        return S(api_key=p["key"], settings=S.Settings(model=c["model"], voice=voice or c["voice"], language=regional(code), pace=speed))
    if kind == "elevenlabs":
        from pipecat.services.elevenlabs.tts import ElevenLabsTTSService as E

        return E(api_key=p["key"], settings=E.Settings(model=c["model"], voice=voice or c["voice"], language=Language(code), speed=min(1.2, max(0.7, speed))))
    raise NotReady("The voice engine does not know this speech output type.")


async def build(setup: dict):
    p = setup["providers"]
    # Models load side by side; a missing one stops the conversation before it starts.
    return await asyncio.gather(make_stt(p["stt"], setup), make_llm(p["llm"], setup), make_tts(p["tts"], setup))
