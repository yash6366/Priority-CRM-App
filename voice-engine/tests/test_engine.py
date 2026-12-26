"""Rules, protocol and failure handling of the worker. Speech and model services are replaced by simple stand-ins."""

import asyncio
import json
import os
import struct
import sys
import threading
import time
from pathlib import Path

import numpy as np
import pytest

os.environ["ENGINE_TOKEN"] = TOKEN = "test-token-0123456789-0123456789-abcdef"
os.environ["ENGINE_MODELS"] = str(Path(__file__).parent / "no-models")
sys.path.insert(0, str(Path(__file__).parents[1]))

import main  # noqa: E402
import session  # noqa: E402
import speech  # noqa: E402
from channel import Requests  # noqa: E402
from conversation import ReplyGuard, TurnGate  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402
from pipecat.frames.frames import LLMContextFrame, LLMFullResponseEndFrame, LLMFullResponseStartFrame, LLMTextFrame, TTSSpeakFrame  # noqa: E402
from pipecat.processors.aggregators.llm_context import LLMContext  # noqa: E402
from pipecat.processors.frame_processor import FrameDirection, FrameProcessor  # noqa: E402
from starlette.websockets import WebSocketDisconnect  # noqa: E402

AUTH = {"Authorization": "Bearer " + TOKEN}


class Answers:
    def __init__(self, **by_kind):
        self.asked, self.by_kind = [], by_kind

    async def ask(self, kind, **data):
        self.asked.append((kind, data))
        a = self.by_kind[kind]
        a = a(data) if callable(a) else a
        if isinstance(a, Exception):
            raise a
        return a


async def through(processor, frames, monkeypatch):
    out = []

    async def push(frame, direction=FrameDirection.DOWNSTREAM):
        out.append(frame)

    async def nothing(self, frame, direction):
        pass

    monkeypatch.setattr(FrameProcessor, "process_frame", nothing)
    processor.push_frame = push
    for f in frames:
        await processor.process_frame(f, FrameDirection.DOWNSTREAM)
    return out


def reply(*words):
    return [LLMFullResponseStartFrame(), *[LLMTextFrame(w) for w in words], LLMFullResponseEndFrame()]


async def test_every_sentence_is_checked_before_it_is_spoken(monkeypatch):
    a = Answers(check={"ok": True})
    out = await through(ReplyGuard(a), reply("ಸರಿ, ಅರ್ಥ ಆಯ್ತು. ", "It takes 1", ".5 weeks. ", "Anything else?"), monkeypatch)
    assert [d["text"] for _, d in a.asked] == ["ಸರಿ, ಅರ್ಥ ಆಯ್ತು.", "It takes 1.5 weeks.", "Anything else?"]
    assert len([f for f in out if isinstance(f, LLMTextFrame)]) == 3


async def test_a_refused_sentence_ends_the_reply(monkeypatch):
    a = Answers(check=lambda d: {"ok": False, "say": "The team will confirm."} if "5000" in d["text"] else {"ok": True})
    out = await through(ReplyGuard(a), reply("Yes. It is 5000. ", "Shall I book it? "), monkeypatch)
    assert "".join(f.text for f in out if isinstance(f, LLMTextFrame)).strip() == "Yes. The team will confirm."


async def test_nothing_is_spoken_when_the_crm_does_not_answer(monkeypatch):
    out = await through(ReplyGuard(Answers(check=TimeoutError())), reply("It is free. "), monkeypatch)
    assert not [f for f in out if isinstance(f, LLMTextFrame)]
    ended = []
    gate = TurnGate(Answers(turn=TimeoutError()), "Sorry, goodbye.", ended.append)
    out = await through(gate, [LLMContextFrame(LLMContext(messages=[{"role": "user", "content": "hello"}]))], monkeypatch)
    assert isinstance(out[0], TTSSpeakFrame) and out[0].text == "Sorry, goodbye."
    assert not [f for f in out if isinstance(f, LLMContextFrame)] and ended


async def test_reference_passages_are_replaced_every_turn(monkeypatch):
    a = Answers(turn=lambda d: {"reference": "about " + d["text"]})
    context = LLMContext(messages=[{"role": "user", "content": "one"}])
    gate = TurnGate(a, "", lambda _: None)
    await through(gate, [LLMContextFrame(context)], monkeypatch)
    context.add_message({"role": "assistant", "content": "ok"})
    context.add_message({"role": "user", "content": "two"})
    await through(gate, [LLMContextFrame(context)], monkeypatch)
    text = json.dumps(context.get_messages())
    assert "about two" in text and "about one" not in text


async def test_questions_time_out_and_late_answers_are_ignored():
    sent = []

    async def send(m):
        sent.append(m)

    r = Requests(send, timeout=0.05)
    with pytest.raises(TimeoutError):
        await r.ask("turn", text="x")
    r.answer({"request": sent[0]["request"], "result": {"say": "late"}})
    job = asyncio.create_task(r.ask("turn", text="y"))
    await asyncio.sleep(0)
    r.answer({"request": "someone else", "result": {}})
    r.answer({"request": sent[1]["request"], "result": {"ok": True}})
    assert await job == {"ok": True}


def wav(rate=16000, bits=16, channels=1):
    data = b"\x01\x02" * 10
    return b"RIFF" + struct.pack("<I", 36 + len(data)) + b"WAVEfmt " + struct.pack("<IHHIIHH", 16, 1, channels, rate, rate * 2, 2, bits) + b"data" + struct.pack("<I", len(data)) + data


def test_the_quiet_slow_female_voice_is_matched_to_the_male_one():
    asked = []

    class Model:
        def synthesize(self, text, voice, speed, seed):
            asked.append((voice, speed))
            return np.full(4, 0.1, dtype=np.float32)

    male = np.frombuffer(speech.kannada_speech(Model(), "x"), np.int16)
    female = np.frombuffer(speech.kannada_speech(Model(), "x", "female", 1.2), np.int16)
    assert asked == [("male", 1.0), ("female", 1.5)]
    assert male[0] == 3276 and female[0] == 8847
    with pytest.raises(speech.NotReady):
        speech.kannada_speech(Model(), "x", "someone")


def test_only_plain_wav_is_accepted():
    assert speech.wav_audio(wav()) == (b"\x01\x02" * 10, 16000)
    for bad in (b"", b"RIFFxxxxWAVE", wav(channels=2), wav(bits=8), b"<html>"):
        with pytest.raises(ValueError):
            speech.wav_audio(bad)


def test_only_the_crm_may_connect():
    with TestClient(main.app) as c:
        assert c.get("/health").status_code == 401
        assert c.get("/health", headers=AUTH).json()["installed"] == {"stt:engine_kannada": False, "stt:engine_whisper": False, "tts:engine_kannada": False}
        for headers in ({}, {"Authorization": "Bearer wrong"}, {**AUTH, "Origin": "https://crm.example"}):
            with pytest.raises(WebSocketDisconnect), c.websocket_connect("/session", headers=headers):
                pass
        assert c.get("/docs").status_code == 404


def setup(**x):
    p = {"type": "wav_server", "config": {"url": "http://127.0.0.1:9"}}
    return {"v": 1, "prompt": "p", "greeting": "Hello.", "language": "en", "languages": ["en"], "unavailable": "Sorry.", "voice": {}, "terms": [], "limits": {"seconds": 20, "silence": 0}, "tools": [], "providers": {"stt": {"type": "engine_kannada"}, "llm": {"type": "own_model", "config": {"url": "http://127.0.0.1:9/v1"}}, "tts": p}, **x}


def test_a_missing_model_is_explained_and_secrets_are_not_repeated():
    with TestClient(main.app) as c, c.websocket_connect("/session", headers=AUTH) as ws:
        s = setup()
        s["providers"]["llm"]["key"] = "secret-key"
        ws.send_text(json.dumps(s))
        m = ws.receive_text()
        assert "not installed" in m and "secret-key" not in m
    assert not main.active
    with TestClient(main.app) as c, c.websocket_connect("/session", headers=AUTH) as ws:
        ws.send_text("[]")
        assert json.loads(ws.receive_text())["message"] == "The voice engine could not start this conversation."


def collect(ws, done, seconds=20):
    events, sound, end = [], 0, time.time() + seconds
    while time.time() < end:
        m = ws.receive()
        if m["type"] == "websocket.close":
            break
        if m.get("bytes"):
            sound += len(m["bytes"])
        else:
            events.append(json.loads(m["text"]))
            if done(events[-1]):
                break
    return events, sound


def with_voice(monkeypatch, speak):
    async def make_tts(p, s):
        return speech.SampleTTS(speak, "stand-in")

    async def make_stt(p, s):
        return speech.LocalSTT(lambda x: ("", None), speech.Language.EN, "stand-in")

    monkeypatch.setattr(speech, "make_tts", make_tts)
    monkeypatch.setattr(speech, "make_stt", make_stt)


def test_greeting_usage_and_clean_end(monkeypatch):
    async def speak(text):
        return np.full(12000, 2000, dtype=np.int16).tobytes(), 24000

    with_voice(monkeypatch, speak)
    with TestClient(main.app) as c, c.websocket_connect("/session", headers=AUTH) as ws:
        ws.send_text(json.dumps(setup()))
        events, sound = collect(ws, lambda e: e.get("state") == "speaking")
        with c.websocket_connect("/session", headers=AUTH) as busy, pytest.raises(WebSocketDisconnect) as full:
            busy.receive_text()
        assert full.value.code == 4429
        ws.send_text('{"type":"stop"}')
        more, s2 = collect(ws, lambda e: e["type"] == "ended")
        assert any(e["type"] == "transcript" and e["text"] == "Hello." for e in events)
        assert sound + s2 > 0
        assert more[-1]["reason"] == "stopped"
        assert next(e for e in more if e["type"] == "usage")["usage"]["ttsCharacters"] == 6
    for _ in range(100):
        if not main.active:
            break
        time.sleep(0.05)
    assert not main.active


def test_a_broken_voice_ends_the_conversation(monkeypatch):
    async def speak(text):
        raise RuntimeError("HTTP 401 with secret-key")

    with_voice(monkeypatch, speak)
    with TestClient(main.app) as c, c.websocket_connect("/session", headers=AUTH) as ws:
        ws.send_text(json.dumps(setup()))
        events, _ = collect(ws, lambda e: e["type"] == "ended")
        assert events[-1]["reason"] == "Speech output failed"
        assert "secret-key" not in json.dumps(events)




def test_loading_one_model_may_load_another():
    speech._loaded.pop("outer", None), speech._loaded.pop("inner", None)
    done = []
    t = threading.Thread(target=lambda: done.append(speech.shared("outer", lambda: speech.shared("inner", lambda: 1) + 1)), daemon=True)
    t.start(), t.join(5)
    assert done == [2]


def test_nothing_people_say_reaches_the_log(capfd, monkeypatch):
    async def speak(text):
        return np.full(12000, 2000, dtype=np.int16).tobytes(), 24000

    with_voice(monkeypatch, speak)
    with TestClient(main.app) as c, c.websocket_connect("/session", headers=AUTH) as ws:
        ws.send_text(json.dumps(setup(prompt="a private instruction", greeting="A private greeting.")))
        collect(ws, lambda e: e.get("state") == "speaking")
        ws.send_text('{"type":"stop"}')
        collect(ws, lambda e: e["type"] == "ended")
    out = "".join(capfd.readouterr())
    assert "private" not in out and "could not" not in out


def test_only_the_sound_changes_and_a_finished_sentence_is_known():
    assert speech.spoken_form("Sure, Facebook ads ಮಾಡ್ತೀವಿ.") == "ಶೂರ್, Facebook ಆ್ಯಡ್ಸ್ ಮಾಡ್ತೀವಿ."
    assert speech.spoken_form("Gowri Silks", {"Gowri Silks": "ಗೌರಿ ಸಿಲ್ಕ್ಸ್"}) == "ಗೌರಿ ಸಿಲ್ಕ್ಸ್"
    assert speech.spoken_form("98450 12345") == "9 8 4 5 0, 1 2 3 4 5"
    assert "ads" in speech.spoken_form("downloads")
    assert session.finished("ನನಗೆ website ಬೇಕು.") and not session.finished("ನನಗೆ website") and not session.finished("ನನ್ನ budget ಮತ್ತು.")


# ---- finished recordings ----


def test_recordings_need_the_secret_and_wait_for_conversations(monkeypatch):
    import recording

    async def done(data, language, occupied):
        return {"segments": [], "bytes": len(data), "language": language}

    monkeypatch.setattr(recording, "write_down", done)
    web = TestClient(main.app)
    assert web.post("/transcribe", content=b"x").status_code == 401
    assert web.post("/transcribe", content=b"x", headers={**AUTH, "Origin": "https://crm.test"}).status_code == 401
    assert web.post("/transcribe?language=kn", content=b"xyz", headers=AUTH).json() == {"segments": [], "bytes": 3, "language": "kn"}
    monkeypatch.setattr(recording, "LIMIT", 2)
    assert web.post("/transcribe", content=b"xyz", headers=AUTH).status_code == 422
    main.active.add("a conversation")
    try:
        assert web.post("/transcribe", content=b"x", headers=AUTH).status_code == 429
    finally:
        main.active.clear()


def test_a_damaged_recording_is_refused_and_a_good_one_is_cut_at_the_pauses(monkeypatch):
    import io
    import wave

    import recording

    with pytest.raises(recording.Unreadable):
        recording.decode(b"this is not a sound file at all")
    file = io.BytesIO()
    with wave.open(file, "wb") as w:
        w.setnchannels(2), w.setsampwidth(2), w.setframerate(8000)
        w.writeframes(np.zeros(8000 * 2 * 3, dtype=np.int16).tobytes())
    samples = recording.decode(file.getvalue())
    assert abs(len(samples) / 16000 - 3) < 0.05
    assert recording.split(samples) == []  # Silence is not sent to a recogniser, which would invent words.
    monkeypatch.setattr(recording, "split", lambda s: [(0, 16000), (16000, 48000)])
    monkeypatch.setattr(recording, "choose", lambda s, language: "kn")
    monkeypatch.setattr(recording, "ears", lambda language: ("test", lambda s: "one" if len(s) == 16000 else " "))
    waits = iter([True, False, False])
    out = asyncio.run(recording.write_down(file.getvalue(), "auto", lambda: next(waits)))
    assert out["segments"] == [{"from": 0.0, "to": 1.0, "text": "one"}] and out["language"] == "kn"
