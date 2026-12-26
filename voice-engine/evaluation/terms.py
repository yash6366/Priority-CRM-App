"""Checks the business vocabulary: are misheard terms found, and are other sentences left alone?

    python evaluation/terms.py [quiet|phone] [folder]   sentences spoken by the local voice (synthetic)

`phone` sends the sound through a telephone band first. With a folder of recordings of people talking about other
things (16-bit or float WAV), it also counts how often a term would be suggested wrongly.
"""

import json
import subprocess
import sys
import time
from pathlib import Path

import numpy as np

sys.path[:0] = [str(Path(__file__).parents[1]), str(Path(__file__).parent)]
import speech  # noqa: E402
from evaluate import at_16k  # noqa: E402
from vocabulary import Vocabulary, plain  # noqa: E402

ROOT = Path(__file__).parents[2]


def words() -> list[dict]:
    code = f'import({json.dumps((ROOT / "app/voice-vocabulary.mjs").as_uri())}).then(m=>console.log(JSON.stringify(m.VOCABULARY)))'
    return json.loads(subprocess.run(["node", "-e", code], capture_output=True, encoding="utf8", check=True).stdout)


def phone(x: np.ndarray) -> np.ndarray:
    """300 to 3400 Hz, 8 kHz, 8-bit mu-law: what a telephone line leaves of a voice."""
    f = np.fft.rfft(x)
    hz = np.fft.rfftfreq(len(x), 1 / 16000)
    f[(hz < 300) | (hz > 3400)] = 0
    y = np.clip(np.fft.irfft(f, len(x))[::2], -1, 1)
    code = np.round(np.sign(y) * np.log1p(255 * np.abs(y)) / np.log(256) * 127) / 127
    y = np.sign(code) * (256 ** np.abs(code) - 1) / 255
    return np.interp(np.arange(len(x)) / 2, np.arange(len(y)), y).astype(np.float32)


def recording(path: Path) -> np.ndarray:
    data = path.read_bytes()
    if data[20:22] == b"\x03\x00":  # float samples
        at = data.index(b"data")
        return np.frombuffer(data[at + 8 : at + 8 + (len(data) - at - 8) // 4 * 4], np.float32)
    pcm, rate = speech.wav_audio(data)
    return at_16k(np.frombuffer(pcm, np.int16).astype(np.float32) / 32768, rate)


def main():
    line = phone if "phone" in sys.argv[1:] else (lambda x: x)
    folder = next((Path(a) for a in sys.argv[1:] if Path(a).is_dir()), None)
    listed, vocabulary, voice = words(), Vocabulary(speech.shared("stt-kn", speech.kannada_ears)), speech.shared("tts-kn", speech.kannada_voice)
    data = json.loads((Path(__file__).parent / "terms.json").read_text(encoding="utf8"))
    heard = found = missed = alarms = 0
    ms = []

    def spoken(text):
        for name, (gain, pace) in speech.KANNADA_VOICES.items():
            yield name, line(at_16k(np.clip(voice.synthesize(text, voice=name, speed=pace, seed=5) * gain, -1, 1), voice.sample_rate))

    for name, text in data["say"]:
        ways = [plain(s) for w in listed if w["name"] == name for s in w["say"]]
        for who, x in spoken(text):
            began = time.perf_counter()
            got, options = vocabulary.suggest(x, listed)
            ms.append((time.perf_counter() - began) * 1000)
            if any(w in plain(got) for w in ways):
                heard += 1
            elif any(o["name"] == name for o in options):
                found += 1
            else:
                missed += 1
                print("not found:", name, who, "|", got, options)
            for o in options:
                if o["name"] != name:
                    print("wrong term:", name, who, "|", got, o)
                    alarms += 1
    print(f"terms: {heard} recognised at once, {found} more found by sound, {missed} not found, of {heard + found + missed}; median {np.median(ms):.0f} ms")
    wrong = total = 0
    for text in data["leave"]:
        for who, x in spoken(text):
            got, options = vocabulary.suggest(x, listed)
            total += 1
            wrong += bool(options)
            for o in options:
                print("would ask:", who, "|", got, "->", o["name"], o["fit"])
    print(f"other sentences: {wrong} of {total} would lead to a question; wrong terms in the first list: {alarms}")
    if folder:
        clips = sorted(folder.glob("kn_*.wav")) or sorted(folder.glob("*.wav"))
        wrong, slow = 0, []
        for path in clips:
            began = time.perf_counter()
            got, options = vocabulary.suggest(line(recording(path)), listed)
            slow.append((time.perf_counter() - began) * 1000)
            wrong += bool(options)
            for o in options:
                print("would ask:", path.name, "|", o["heard"], "->", o["name"], o["fit"])
        print(f"people: {wrong} of {len(clips)} recordings would lead to a question; median {np.median(slow):.0f} ms")


main()
