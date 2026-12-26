"""Private speech worker for the CRM. Only the CRM may connect to it.

GET /health and the /session WebSocket need the shared token in the Authorization header.
"""

import asyncio
import hmac
import json
import os
import sys
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request, Response, WebSocket, WebSocketDisconnect
from loguru import logger

import session
import speech

VERSION = "1.1.0"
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
