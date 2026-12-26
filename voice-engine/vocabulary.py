"""Checks whether a business term fits the sound better than the ordinary words the recogniser wrote.

The recogniser's own words are never changed here. Where part of a sentence sounds close to a term in the agent's
vocabulary, the same acoustic model scores the sentence both ways. A term is suggested only when the sound supports it
almost as well as, or better than, what was written. The CRM keeps both versions and decides what to do with them.
"""

import re
import unicodedata
from functools import lru_cache

import numpy as np

# How much less likely (natural logarithm) the term may be than the words written, for a term to be suggested.
# Measured with evaluation/terms.py: misheard terms score above it, sentences that really say something else below it.
MARGIN = 10.0
CLOSE = 0.5  # Share of letters that may differ before two phrases no longer sound alike.
LETTERS = re.compile(r"[\w\u0900-\u0dff]+")


def plain(text: str) -> str:
    return "".join(LETTERS.findall(unicodedata.normalize("NFC", text).replace("\u200c", "").replace("\u200d", "").lower()))


def apart(a: str, b: str) -> int:
    row = list(range(len(b) + 1))
    for i, x in enumerate(a, 1):
        last, row[0] = row[0], i
        for j, y in enumerate(b, 1):
            last, row[j] = row[j], min(row[j] + 1, row[j - 1] + 1, last + (x != y))
    return row[-1]


def log_softmax(x: np.ndarray) -> np.ndarray:
    x = x - x.max(axis=-1, keepdims=True)
    return x - np.log(np.exp(x).sum(axis=-1, keepdims=True))


class Vocabulary:
    def __init__(self, recogniser, sample_rate: int = 16000):
        self.asr = getattr(recogniser, "asr", recogniser)
        self.recogniser, self.rate = recogniser, sample_rate
        self.ids = {t: i for i, t in self.asr._vocab.items()}
        self.mark = "\u2581" if any(k.startswith("\u2581") for k in self.ids) else " "

    @lru_cache(maxsize=4000)  # noqa: B019
    def _pieces(self, word: str) -> tuple | None:
        """Spells a word the way the recogniser learned it: pieces join in the order of the vocabulary list."""
        parts = list(word)
        while len(parts) > 1:
            rank, at = min((self.ids.get(a + b, 1 << 30), i) for i, (a, b) in enumerate(zip(parts, parts[1:], strict=False)))
            if rank == 1 << 30:
                break
            parts[at : at + 2] = [parts[at] + parts[at + 1]]
        return tuple(self.ids[p] for p in parts) if all(p in self.ids for p in parts) else None

    def _spell(self, text: str) -> tuple | None:
        ways = [self._pieces(self.mark + word) for word in text.split()]
        return tuple(x for w in ways for x in w) if all(ways) else None

    def hear(self, samples: np.ndarray):
        """The recogniser's pieces, the sound frame where each ends, and the sound itself."""
        wave = samples[None].astype(np.float32)
        encoded, sizes = self.asr._encode(*self.asr._preprocessor(wave, np.array([wave.shape[1]], dtype=np.int64)))
        tokens, _, _, ends = next(iter(self.asr._decoding(encoded, sizes)))
        return list(tokens), list(ends), encoded[0][: int(sizes[0])]

    def _step(self, last: int, state, sound: np.ndarray):
        out, _, one, two = self.asr._decoder_joint.run(["outputs", "prednet_lengths", "output_states_1", "output_states_2"], {"encoder_outputs": sound, "targets": [[last]], "target_length": [1], "input_states_1": state[0], "input_states_2": state[1]})
        return out[0, :, 0, :], (one, two)

    def score(self, before: list[int], tokens: list[int], frames: np.ndarray) -> float:
        """The logarithm of the best way to fit `tokens` to these frames, when `before` was already said."""
        size, blank_id, steps = self.asr._vocab_size, self.asr._blank_idx, len(frames)
        sound, state, last = frames.T[None].astype(np.float32), self.asr._create_state(), blank_id
        for t in before:
            _, state = self._step(last, state, sound[:, :, :1])
            last = t
        here = None
        for i in range(len(tokens) + 1):
            out, state = self._step(last, state, sound)
            words, pause = log_softmax(out[:, :size]), log_softmax(out[:, size:])
            longest = pause.shape[1] - 1
            if here is None:
                here = np.full(steps + longest + 1, -1e9)
                here[0] = 0
            quiet = words[:, blank_id, None] + pause
            for t in range(steps):
                if here[t] > -1e8:
                    np.maximum(here[t + 1 : t + longest + 1], here[t] + quiet[t, 1:], out=here[t + 1 : t + longest + 1])
            if i < len(tokens):
                last, after = tokens[i], np.full_like(here, -1e9)
                spoken = words[:, last, None] + pause
                for d in range(longest + 1):
                    np.maximum(after[d : d + steps], here[:steps] + spoken[:, d], out=after[d : d + steps])
                here = after
        return float(here[steps:].max())

    def close(self, text: str, terms: list[str]):
        """Places in the text that sound like a term but are written differently: (written, term, start, end, rewritten)."""
        words, found = text.split(), []
        for term in terms:
            goal, n = plain(term), len(term.split())
            for size in range(max(1, n - 1), n + 2):
                for i in range(len(words) - size + 1):
                    written = plain("".join(words[i : i + size]))
                    if goal in written:
                        continue
                    # A case ending stays: "ಅಡ್ಸ್ಗೆ" is "ಆಡ್ಸ್" and "ಗೆ".
                    for cut in range(0, min(6, len(written) - 2)):
                        stem, ending = (written[:-cut], written[-cut:]) if cut else (written, "")
                        if ending and unicodedata.category(ending[0]).startswith("M"):
                            continue
                        gap = apart(stem, goal) / max(len(goal), 1)
                        if gap <= CLOSE:
                            found.append((gap + cut * 0.02, i, i + size, term, ending))
        return sorted(found)

    def suggest(self, samples: np.ndarray, words: list[dict], tries: int = 4, margin: float = MARGIN):
        """Returns the recogniser's text and the terms that fit the sound nearly as well as what was written.

        `words` is [{"name", "say": [spellings]}]. Each result: heard, name, text (the sentence with the term), fit.
        """
        tokens, ends, frames = self.hear(samples)
        text = "".join(self.asr._vocab[t] for t in tokens).strip()
        known = {plain(s): w["name"] for w in words for s in w["say"]}
        places = [p for p in self.close(text, [s for w in words for s in w["say"]]) if self._free(text, p, known)]
        best: dict = {}
        base: dict = {}
        tried, parts, stops = set(), text.split(), ".,?!"
        starts = [i for i, t in enumerate(tokens) if self.asr._vocab[t].startswith(self.mark) or i == 0] + [len(tokens)]
        if len(starts) != len(parts) + 1:
            return text, []
        for gap, a, b, term, ending in places:
            name = known[plain(term)]
            tail = parts[b - 1][len(parts[b - 1].rstrip(stops)) :]
            new = unicodedata.normalize("NFC", term).replace("\u200c", "") + ending + tail
            line = " ".join([*parts[:a], new, *parts[b:]])
            # Only the doubtful words and the one after them are compared; the rest of the sentence is the same.
            spelled, begin, stop = self._spell(" ".join([new, *parts[b : b + 1]])), starts[a], starts[min(b + 1, len(parts))]
            if line in tried or not spelled:
                continue
            if len(tried) == tries:
                break
            tried.add(line)
            sound = frames[ends[begin - 1] if begin else 0 : ends[stop - 1] if stop < len(tokens) else len(frames)]
            if (begin, stop) not in base:
                base[begin, stop] = self.score(tokens[:begin], tokens[begin:stop], sound)
            fit = round(self.score(tokens[:begin], list(spelled), sound) - base[begin, stop], 1)
            if fit > -margin and fit > best.get(name, {"fit": -1e9})["fit"]:
                best[name] = {"heard": " ".join(parts[a:b]).rstrip(stops), "name": name, "text": line, "fit": fit}
        # Two terms for the same place in the sentence: only the better one.
        kept: list = []
        for o in sorted(best.values(), key=lambda o: -o["fit"]):
            if not any(set(o["heard"].split()) & set(k["heard"].split()) for k in kept):
                kept.append(o)
        return text, kept[:3]

    @staticmethod
    def _free(text: str, place: tuple, known: dict) -> bool:
        """False where a term was already recognised: Jayanagar is never doubted in favour of Vijayanagar."""
        _, a, b, term, _ = place
        written, words, name = plain("".join(text.split()[a:b])), text.split(), known[plain(term)]
        whole = plain(text)
        if any(s in whole for s, n in known.items() if n == name):
            return False
        return not any(s in written for s, n in known.items() if n != name and len(s) > 3) and bool(words)
