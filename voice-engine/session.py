"""Runs one conversation from start message to clean shutdown."""

import asyncio
import re
import time

from fastapi import WebSocket
from loguru import logger

from channel import RATE_IN, RATE_OUT, Channel, Requests
from conversation import ReplyGuard, TurnGate
from pipecat.adapters.llm.schemas.function_schema import FunctionSchema
from pipecat.adapters.llm.schemas.tools_schema import ToolsSchema
from pipecat.audio.turn.smart_turn.base_smart_turn import SmartTurnParams
from pipecat.audio.turn.smart_turn.local_smart_turn_v3 import LocalSmartTurnAnalyzerV3
from pipecat.audio.vad.silero import SileroVADAnalyzer
from pipecat.audio.vad.vad_analyzer import VADParams
from pipecat.frames.frames import (
    BotStartedSpeakingFrame,
    BotStoppedSpeakingFrame,
    EndFrame,
    ErrorFrame,
    InterimTranscriptionFrame,
    InterruptionFrame,
    MetricsFrame,
    OutputTransportMessageUrgentFrame,
    TranscriptionFrame,
    TTSSpeakFrame,
    TTSTextFrame,
    UserStartedSpeakingFrame,
    UserStoppedSpeakingFrame,
)
from pipecat.metrics.metrics import LLMUsageMetricsData, STTUsageMetricsData, TTSUsageMetricsData
from pipecat.observers.base_observer import BaseObserver, FramePushed
from pipecat.observers.user_bot_latency_observer import UserBotLatencyObserver
from pipecat.pipeline.pipeline import Pipeline
from pipecat.pipeline.worker import PipelineParams, PipelineWorker
from pipecat.processors.aggregators.llm_context import LLMContext
from pipecat.processors.aggregators.llm_response_universal import LLMContextAggregatorPair, LLMUserAggregatorParams
from pipecat.transports.websocket.fastapi import FastAPIWebsocketParams, FastAPIWebsocketTransport
from pipecat.turns.user_stop import TurnAnalyzerUserTurnStopStrategy
from pipecat.turns.user_turn_strategies import UserTurnStrategies
from pipecat.workers.runner import WorkerRunner


# Seconds of silence that end a turn when the sentence sounds unfinished. The turn model was not trained on
# Kannada and rarely recognises a finished sentence, so this usually decides. Shorter cuts people off mid-thought.
PATIENCE = 0.9

# The wait when the recogniser wrote a finished sentence.
SHORT = 0.5
UNFINISHED = re.compile(r"(ಮತ್ತೆ|ಮತ್ತು|ಆಮೇಲೆ|ಅಂದ್ರೆ|ಅಂದರೆ|ಆದ್ರೆ|ಆದರೆ|ಅಥವಾ|ಯಾಕಂದ್ರೆ|ಏನಂದ್ರೆ|\b(and|but|or|so|because|the|my|for))\W*$", re.I)


def finished(text: str) -> bool:
    text = text.strip()
    return text.endswith((".", "?", "!")) and not UNFINISHED.search(text)


class PatientStop(TurnAnalyzerUserTurnStopStrategy):
    """Ends a turn after PATIENCE seconds of silence, or SHORT once the words form a finished sentence."""

    _early: asyncio.Task | None = None

    async def _drop(self):
        if self._early:
            task, self._early = self._early, None
            await self.task_manager.cancel_task(task)

    async def _discard_pending_end_of_turn(self):
        await self._drop()
        await super()._discard_pending_end_of_turn()

    async def _handle_vad_user_stopped_speaking(self, frame):
        self._silent = time.monotonic() - frame.stop_secs
        await super()._handle_vad_user_stopped_speaking(frame)

    async def _handle_transcription(self, frame):
        await super()._handle_transcription(frame)
        if self._vad_stopped and not self._vad_user_speaking and not self._turn_complete and self._text and frame.finalized and finished(frame.text) and not self._early:
            self._early = self.task_manager.create_task(self._soon(max(0.0, self._silent + SHORT - time.monotonic())), f"{self}::early")

    async def _soon(self, wait: float):
        await asyncio.sleep(wait)
        self._early = None
        if not self._vad_user_speaking and self._text:
            self._turn_complete = True
            await self._maybe_report_user_turn_stopped()


NAMES = {"stt": "Speech recognition", "llm": "The language model", "tts": "Speech output", "engine": "The voice engine"}


class Reporter(BaseObserver):
    """Turns pipeline activity into the states, transcripts and usage shown in the CRM."""

    def __init__(self, send):
        super().__init__()
        self._send, self._seen, self.speaking, self._state = send, set(), False, ""
        self.kinds, self.on_failure = {}, None
        self.usage = {"sttSeconds": 0.0, "llmIn": 0, "llmOut": 0, "ttsCharacters": 0}

    async def _show(self, state: str, at: int):
        if state != self._state:
            self._state = state
            await self._send({"type": "state", "state": state, "at": at})

    async def on_push_frame(self, data: FramePushed):
        frame = data.frame
        if not data.first_push or frame.id in self._seen:
            return
        kinds = (BotStartedSpeakingFrame, BotStoppedSpeakingFrame, UserStartedSpeakingFrame, UserStoppedSpeakingFrame, InterruptionFrame, TranscriptionFrame, InterimTranscriptionFrame, TTSTextFrame, MetricsFrame, ErrorFrame)
        if not isinstance(frame, kinds):
            return
        self._seen.add(frame.id)
        at = int(time.time() * 1000)
        if isinstance(frame, BotStartedSpeakingFrame):
            self.speaking = True
            await self._show("speaking", at)
        elif isinstance(frame, BotStoppedSpeakingFrame):
            self.speaking = False
            await self._show("listening", at)
        elif isinstance(frame, InterruptionFrame):
            if self.speaking:
                await self._show("interrupted", at)
        elif isinstance(frame, UserStartedSpeakingFrame):
            await self._show("listening", at)
        elif isinstance(frame, UserStoppedSpeakingFrame):
            await self._show("processing", at)
        elif isinstance(frame, (TranscriptionFrame, InterimTranscriptionFrame)):
            final = isinstance(frame, TranscriptionFrame)
            await self._send({"type": "transcript", "who": "customer", "text": frame.text.strip(), "final": final, "language": str(frame.language or ""), "at": at})
        elif isinstance(frame, TTSTextFrame):
            await self._send({"type": "transcript", "who": "agent", "text": frame.text.strip(), "final": True, "at": at})
        elif isinstance(frame, MetricsFrame):
            for m in frame.data:
                if isinstance(m, LLMUsageMetricsData):
                    self.usage["llmIn"] += m.value.prompt_tokens
                    self.usage["llmOut"] += m.value.completion_tokens
                elif isinstance(m, TTSUsageMetricsData):
                    self.usage["ttsCharacters"] += m.value
                elif isinstance(m, STTUsageMetricsData):
                    self.usage["sttSeconds"] += m.value.audio_seconds
        elif isinstance(frame, ErrorFrame):
            kind = self.kinds.get(getattr(frame, "processor", None), "engine")
            # Provider error texts can repeat request details, so only the kind of failure leaves the worker.
            await self._send({"type": "provider", "status": "error", "service": kind, "message": NAMES[kind] + " failed.", "at": at})
            if self.on_failure:
                await self.on_failure(kind)


async def run(websocket: WebSocket, setup: dict, services) -> str:
    began = time.monotonic()
    reason = "closed"
    ready = asyncio.Event()
    worker: PipelineWorker | None = None

    async def send(message: dict):
        if worker and ready.is_set():
            await worker.queue_frame(OutputTransportMessageUrgentFrame(message))

    requests = Requests(send)

    async def on_message(message: dict):
        nonlocal reason
        if message.get("type") == "answer":
            requests.answer(message)
        elif message.get("type") == "stop" and worker:
            reason = "stopped"
            await worker.cancel()

    def finished() -> list[dict]:
        usage = {k: round(v, 2) for k, v in reporter.usage.items()}
        return [{"type": "usage", "usage": usage}, {"type": "ended", "reason": reason}]

    transport = FastAPIWebsocketTransport(
        websocket=websocket,
        params=FastAPIWebsocketParams(
            audio_in_enabled=True, audio_out_enabled=True, audio_out_end_silence_secs=0,
            serializer=Channel(on_message, finished), session_timeout=int(setup["limits"]["seconds"]),
        ),
    )
    stt, llm, tts = services

    def tool(spec):
        async def handler(params):
            try:
                result = await requests.ask("tool", name=spec["name"], call=params.tool_call_id, arguments=dict(params.arguments))
            except TimeoutError:
                result = {"ok": False, "error": "The CRM did not answer. Tell the customer this was not saved."}
            await params.result_callback(result)
        p = spec["parameters"]
        return FunctionSchema(name=spec["name"], description=spec["description"], properties=p.get("properties", {}), required=p.get("required", []), handler=handler)

    context = LLMContext(messages=[], tools=ToolsSchema(standard_tools=[tool(t) for t in setup.get("tools", [])]))
    vad = SileroVADAnalyzer(params=VADParams(**setup.get("vad", {})))
    user, assistant = LLMContextAggregatorPair(context, user_params=LLMUserAggregatorParams(vad_analyzer=vad, user_turn_strategies=UserTurnStrategies(stop=[PatientStop(turn_analyzer=LocalSmartTurnAnalyzerV3(params=SmartTurnParams(stop_secs=PATIENCE)))]), user_idle_timeout=float(setup["limits"].get("silence", 0))))
    reporter, latency = Reporter(send), UserBotLatencyObserver()

    @latency.event_handler("on_latency_breakdown")
    async def on_latency(_observer, b):
        await send({"type": "latency", "totalMs": round(b.total_secs * 1000), "from": str(getattr(b.measured_from, "value", b.measured_from)), "parts": [{"key": c.key, "label": c.label, "ms": round(c.duration_secs * 1000)} for c in b.contributions]})

    @user.event_handler("on_user_turn_idle")
    async def on_idle(_aggregator):
        nonlocal reason
        verdict = await requests.ask("idle")
        if verdict.get("say"):
            await worker.queue_frame(TTSSpeakFrame(verdict["say"]))
        if verdict.get("end"):
            reason = "silence"
            await worker.end(reason="silence")

    failures = {"stt": 0}
    reporter.kinds = {stt: "stt", llm: "llm", tts: "tts"}

    async def failed(kind: str):
        """Nobody is left listening to silence: one missed sentence is forgiven, a lost model or voice is not."""
        nonlocal reason
        if kind == "engine" or reason != "closed":
            return
        if kind == "stt":
            failures["stt"] += 1
            if failures["stt"] < 2:
                return
        reason = NAMES[kind] + " failed"
        if kind != "tts":
            await worker.queue_frame(TTSSpeakFrame(setup["unavailable"]))
        await worker.end(reason=reason)

    reporter.on_failure = failed

    def ending(why: str):
        nonlocal reason
        reason = why

    pipeline = Pipeline([transport.input(), stt, user, TurnGate(requests, setup["unavailable"], ending, stt), llm, ReplyGuard(requests), tts, transport.output(), assistant])
    worker = PipelineWorker(pipeline, params=PipelineParams(audio_in_sample_rate=RATE_IN, audio_out_sample_rate=RATE_OUT), observers=[reporter, latency], enable_rtvi=False, idle_timeout_secs=None)
    runner = WorkerRunner(handle_sigint=False)
    await runner.add_workers(worker)

    ahead: list[asyncio.Task] = []

    @transport.event_handler("on_client_connected")
    async def connected(_t, _ws):
        ready.set()
        await send({"type": "state", "state": "listening", "setupMs": round((time.monotonic() - began) * 1000)})
        await worker.queue_frame(TTSSpeakFrame(setup["greeting"]))
        # The model reads its instructions and tools while the greeting plays, also waking a sleeping graphics card.
        # Only on the company's own server, where reading costs nothing.
        if setup["providers"]["llm"]["type"] in ("own_model", "ollama"):
            ahead.append(asyncio.create_task(read_ahead()))

    async def read_ahead():
        try:
            await llm.run_inference(LLMContext(messages=[{"role": "user", "content": "."}], tools=context.tools), max_tokens=1)
        except Exception as e:
            logger.info("could not read ahead: {}", type(e).__name__)

    @transport.event_handler("on_client_disconnected")
    async def disconnected(_t, _ws):
        nonlocal reason
        reason = "disconnected"
        await worker.cancel()

    @transport.event_handler("on_session_timeout")
    async def timed_out(_t, _ws):
        nonlocal reason
        reason = "time limit"
        await worker.end(reason="time limit")

    try:
        await runner.run()
    finally:
        for t in ahead:
            t.cancel()
        requests.close()
        logger.info("session finished: {} after {:.1f}s usage={}", reason, time.monotonic() - began, reporter.usage)
    return reason
