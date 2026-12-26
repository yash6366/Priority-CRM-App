"""The one connection between the CRM and a voice session.

Binary messages are 16-bit mono PCM: 16 kHz from the caller, 24 kHz to the caller.
Text messages are JSON. The CRM answers requests made with `ask`, so this worker never
holds database access or CRM credentials.
"""

import asyncio
import json
import uuid

from pipecat.frames.frames import (
    CancelFrame,
    EndFrame,
    Frame,
    InputAudioRawFrame,
    InterruptionFrame,
    OutputAudioRawFrame,
    OutputTransportMessageFrame,
    OutputTransportMessageUrgentFrame,
)
from pipecat.serializers.base_serializer import FrameSerializer

RATE_IN, RATE_OUT = 16000, 24000


class Channel(FrameSerializer):
    def __init__(self, on_message, finished):
        super().__init__(FrameSerializer.InputParams(audio_in_sample_rate=RATE_IN, audio_out_sample_rate=RATE_OUT))
        self._on_message, self._finished = on_message, finished

    async def serialize(self, frame: Frame) -> list[str | bytes]:
        if isinstance(frame, InterruptionFrame):
            await self._reset_audio_out()
            return [json.dumps({"type": "clear"})]
        if isinstance(frame, (EndFrame, CancelFrame)):
            return [json.dumps(m) for m in self._finished()]
        if isinstance(frame, OutputAudioRawFrame):
            data = await self._resample_audio_out(frame)
            return [data] if data else []
        if isinstance(frame, (OutputTransportMessageFrame, OutputTransportMessageUrgentFrame)):
            return [] if self.should_ignore_frame(frame) else [json.dumps(frame.message, ensure_ascii=False)]
        return []

    async def deserialize(self, data: str | bytes) -> list[Frame]:
        if isinstance(data, bytes):
            data = data[: len(data) & ~1]
            audio = await self._resample_audio_in(data) if data else b""
            return [InputAudioRawFrame(audio=audio, num_channels=1, sample_rate=self._sample_rate)] if audio else []
        try:
            message = json.loads(data)
        except ValueError:
            return []
        if isinstance(message, dict):
            await self._on_message(message)
        return []


class Requests:
    """Questions for the CRM, answered over the same connection."""

    def __init__(self, send, timeout=8.0):
        self._send, self._timeout, self._waiting = send, timeout, {}

    async def ask(self, kind: str, **data) -> dict:
        key = uuid.uuid4().hex
        future = asyncio.get_running_loop().create_future()
        self._waiting[key] = future
        try:
            await self._send({"type": kind, "request": key, **data})
            return await asyncio.wait_for(future, self._timeout)
        finally:
            self._waiting.pop(key, None)

    def answer(self, message: dict) -> None:
        future = self._waiting.get(message.get("request"))
        if future and not future.done():
            future.set_result(message.get("result") or {})

    def close(self) -> None:
        for future in self._waiting.values():
            if not future.done():
                future.cancel()
