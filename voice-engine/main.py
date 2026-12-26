"""Private speech worker for the CRM. Only the CRM may connect to it.

GET /health, POST /transcribe and the /session WebSocket need the shared token in the Authorization header.
"""

import asyncio
import hmac
import json
import os
import sys
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request, Response, WebSocket, WebSocketDisconnect
from fastapi.responses import JSONResponse
from loguru import logger

import recording
import session
import speech

VERSION = "1.2.0"
# What people say and what the agent is told are personal: they are written nowhere. Finer levels would include them.
logger.remove()
logger.add(sys.stderr, level="INFO", backtrace=False, diagnose=False)
TOKEN = os.environ.get("ENGINE_TOKEN", "")
LIMIT = int(os.environ.get("ENGINE_SESSIONS", "1"))
if len(TOKEN) < 32:
    raise SystemExit("Set ENGINE_TOKEN to the same secret of at least 32 characters as CRM_VOICE_ENGINE_TOKEN.")
active: set[WebSocket] = set()


@asynccontextmanager
async def life(_app):
    # Loading takes seconds, so it happens before the first customer rather than during the greeting.
    await asyncio.to_thread(speech.warm)
    yield


app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None, lifespan=life)


def allowed(headers) -> bool:
    return hmac.compare_digest(headers.get("authorization", "").encode(), ("Bearer " + TOKEN).encode())


@app.get("/health")
async def health(request: Request):
    if not allowed(request.headers):
        return Response(status_code=401)
    return {"ok": True, "version": VERSION, "active": len(active), "limit": LIMIT, "installed": speech.installed()}


@app.post("/transcribe")
async def transcribe(request: Request, language: str = "auto"):
    """Writes down one finished recording. Conversations with customers always go first."""
    if not allowed(request.headers) or request.headers.get("origin"):
        return Response(status_code=401)
    if active or recording.busy.locked():
        return Response(status_code=429)
    async with recording.busy:
        data = bytearray()
        async for part in request.stream():
            data += part
            if len(data) > recording.LIMIT:
                return JSONResponse({"error": "The recording is too large."}, 422)
        try:
            return await recording.write_down(bytes(data), language, lambda: bool(active))
        except recording.Unreadable as e:
            return JSONResponse({"error": str(e)}, 422)
        except speech.NotReady as e:
            return JSONResponse({"error": str(e)}, 503)
        except Exception as e:
            # Never the text or the file: only what kind of fault it was.
            logger.error("a recording could not be written down: {}", type(e).__name__)
            return JSONResponse({"error": "The voice engine could not read this recording."}, 500)


@app.websocket("/session")
async def talk(ws: WebSocket):
    # A browser always sends Origin and can never be a legitimate caller here.
    if not allowed(ws.headers) or ws.headers.get("origin"):
        return await ws.close(code=4401)
    if len(active) >= LIMIT:
        await ws.accept()
        return await ws.close(code=4429)
    active.add(ws)
    try:
        await ws.accept()
        try:
            setup = json.loads(await asyncio.wait_for(ws.receive_text(), 10))
            services = await asyncio.wait_for(speech.build(setup), 60)
        except WebSocketDisconnect:
            return
        except Exception as e:
            known = isinstance(e, speech.NotReady)
            logger.error("could not start: {}", type(e).__name__ if not known else e)
            await ws.send_text(json.dumps({"type": "state", "state": "failed", "message": str(e) if known else "The voice engine could not start this conversation."}))
            return await ws.close(code=4500)
        await session.run(ws, setup, services)
    finally:
        active.discard(ws)
