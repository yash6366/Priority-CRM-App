"""Checks Kannada recognition against a fixed list of sentences.

    python evaluation/evaluate.py             the sentences are spoken by the local Kannada voice (synthetic)
    python evaluation/evaluate.py recordings  uses recordings/00.wav, 01.wav, ... read aloud by people

Synthetic speech is clean and always sounds the same, so its result is an upper limit and never
proves that a language is ready for customers. Use recordings of several people for that.
"""

import json
import re
import sys
import unicodedata
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).parents[1]))
import speech  # noqa: E402


def plain(text: str) -> str:
    return " ".join(re.findall(r"[\w\u0c80-\u0cff]+", unicodedata.normalize("NFC", text).replace("\u200c", "").lower()))


def distance(a: str, b: str) -> int:
    row = list(range(len(b) + 1))
    for i, x in enumerate(a, 1):
        last, row[0] = row[0], i
        for j, y in enumerate(b, 1):
            last, row[j] = row[j], min(row[j] + 1, row[j - 1] + 1, last + (x != y))
    return row[-1]


def at_16k(x: np.ndarray, rate: int) -> np.ndarray:
    n = int(len(x) * 16000 / rate)
    return np.interp(np.arange(n) * rate / 16000, np.arange(len(x)), x).astype(np.float32)


def main():
    items = json.loads((Path(__file__).parent / "kannada.json").read_text(encoding="utf8"))
    ears, people = speech.shared("stt-kn", speech.kannada_ears), Path(sys.argv[1]) if len(sys.argv) > 1 else None
    voice = None if people else speech.shared("tts-kn", speech.kannada_voice)
    noise = np.random.default_rng(1)
    clips = []
    for i, item in enumerate(items):
        if people:
            pcm, rate = speech.wav_audio((people / f"{i:02d}.wav").read_bytes())
            clips.append(at_16k(np.frombuffer(pcm, np.int16).astype(np.float32) / 32768, rate))
        else:
            clips.append(at_16k(voice.synthesize(item["text"], voice="male", speed=1.0, seed=7), voice.sample_rate))
    # Steady hiss is easy to ignore. Another person talking nearby is the harder and more usual case.
    for name, db, talking in (("quiet", None, False), ("hiss, 10 dB", 10, False), ("hiss, 3 dB", 3, False), ("hiss, -5 dB", -5, False), ("another speaker, 10 dB", 10, True), ("another speaker, 3 dB", 3, True)):
        wrong = size = kept = facts = 0
        missed = []
        for i, item in enumerate(items):
            x = clips[i]
            if db is not None:
                other = np.resize(clips[(i + 7) % len(clips)], len(x)) if talking else noise.standard_normal(len(x)).astype(np.float32)
                x = x + other * float(np.sqrt(np.mean(x**2) / np.mean(other**2)) / 10 ** (db / 20))
            heard = ears.recognize(np.clip(x, -1, 1), sample_rate=16000)
            heard = plain(heard if isinstance(heard, str) else heard.text)
            meant = plain(item["text"])
            wrong, size = wrong + distance(meant, heard), size + len(meant)
            lost = [m for m in item["must"] if not any(plain(o) in heard or plain(o).replace(" ", "") in heard.replace(" ", "") for o in m.split("|"))]
            facts, kept = facts + len(item["must"]), kept + len(item["must"]) - len(lost)
            if lost:
                missed.append(f"  {item['kind']}: {item['text']} -> {heard}")
        print(f"{name}: important words kept {kept} of {facts}; characters different {wrong / size:.0%} (digits and English in Kannada letters count as different)")
        print("\n".join(missed))


if __name__ == "__main__":
    main()
