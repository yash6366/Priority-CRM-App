"""Writes down finished recordings with the local recognisers. Nothing is stored and nothing leaves this computer.

Both people of a telephone call are usually in one track, so the result does not say who spoke.
"""

import asyncio
import io

import numpy as np

import speech

LIMIT = 20_000_000  # The same limit as in the CRM.
LONGEST = 2 * 60 * 60
RATE = 16000
busy = asyncio.Lock()


class Unreadable(Exception):
    """The file itself is the problem, so trying again does not help. The message is safe to show."""


def decode(data: bytes) -> np.ndarray:
    import av

    try:
        parts, seconds = [], 0.0
        with av.open(io.BytesIO(data), mode="r") as box:
            if not box.streams.audio:
                raise Unreadable("This file contains no sound.")
            to = av.AudioResampler(format="s16", layout="mono", rate=RATE)
            for frame in box.decode(audio=0):
                for piece in to.resample(frame):
                    parts.append(piece.to_ndarray().reshape(-1))
                    seconds += piece.samples / RATE
                if seconds > LONGEST:
                    raise Unreadable("The recording is longer than two hours.")
            parts += [p.to_ndarray().reshape(-1) for p in to.resample(None)]
    except av.error.FFmpegError:
        raise Unreadable("This sound file is damaged or of an unknown kind.") from None
    if not parts or sum(map(len, parts)) < RATE // 2:
        raise Unreadable("The recording is too short.")
    return np.concatenate(parts).astype(np.float32) / 32768.0


def split(samples: np.ndarray) -> list[tuple[int, int]]:
    """Where somebody speaks, in pieces the recognisers can take."""
    from faster_whisper.vad import VadOptions, get_speech_timestamps

    found = get_speech_timestamps(samples, VadOptions(max_speech_duration_s=20, min_silence_duration_ms=600, speech_pad_ms=200))
    return [(f["start"], f["end"]) for f in found]


def choose(samples: np.ndarray, language: str) -> str:
    """`auto` listens once: English calls go to Whisper, everything else to the Kannada recogniser."""
    there = speech.installed()
    if language == "auto":
        if not there["stt:engine_whisper"] or not there["stt:engine_kannada"]:
            return "kn" if there["stt:engine_kannada"] else "en"
        heard, _, _ = speech.shared("whisper-small", speech.whisper_ears).detect_language(samples[: RATE * 60], language_detection_segments=2)
        return "en" if heard == "en" else "kn"
    return language


def ears(language: str):
    if language == "kn":
        model = speech.shared("stt-kn", speech.kannada_ears)
        return "koyal-kn-120m", lambda s: model.recognize(s, sample_rate=RATE)
    model = speech.shared("whisper-small", speech.whisper_ears)

    def listen(s):
        parts, _ = model.transcribe(s, language=language, beam_size=1, condition_on_previous_text=False)
        return " ".join(x.text.strip() for x in parts if x.no_speech_prob < 0.6 and x.compression_ratio < 2.4)

    return "faster-whisper-small", listen


async def write_down(data: bytes, language: str, occupied) -> dict:
    if language not in ("auto", "kn", "en"):
        raise Unreadable("This language is not supported for recordings.")
    samples = await asyncio.to_thread(decode, data)
    pieces = await asyncio.to_thread(split, samples)
    if pieces:
        first = pieces[0][0]
        language = await asyncio.to_thread(choose, samples[first:], language)
    name, listen = await asyncio.to_thread(ears, language)
    out = []
    for start, end in pieces:
        # A customer on the line needs the processor more than this does.
        while occupied():
            await asyncio.sleep(1)
        text = (await asyncio.to_thread(listen, samples[start:end])).strip()
        if text:
            out.append({"from": round(start / RATE, 2), "to": round(end / RATE, 2), "text": text})
    return {"segments": out, "seconds": round(len(samples) / RATE, 1), "language": language, "model": name}
