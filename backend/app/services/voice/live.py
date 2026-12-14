"""Gemini Live (BidiGenerateContent) client: realtime speech in and out for phone calls."""

import asyncio
import json
import logging
from collections.abc import Callable
from typing import Any

from websockets.asyncio.client import ClientConnection, connect
from websockets.exceptions import ConnectionClosed, InvalidHandshake, InvalidStatus

from app.core.config import settings
from app.integrations.voice import live_models

log = logging.getLogger("aios.voice")

# Setup builder: (model, options to drop) -> setup message. Options: "language", "voice".
SetupBuilder = Callable[[str, frozenset[str]], dict[str, Any]]


class LiveError(Exception):
    def __init__(self, message: str):
        super().__init__(message)
        self.message = message


class LiveSession:
    def __init__(self, ws: ClientConnection, model: str):
        self.ws = ws
        self.model = model

    @classmethod
    async def open(cls, build_setup: SetupBuilder) -> "LiveSession":
        """Connect to the first model that accepts the setup. A model that rejects the language
        code or the voice is tried again without it."""
        if not settings.gemini_api_key:
            raise LiveError("GEMINI_API_KEY is not set on the server.")
        last = "No realtime voice model is configured (GEMINI_LIVE_MODELS)."
        for model in live_models():
            drop: frozenset[str] = frozenset()
            for _attempt in range(3):
                try:
                    ws = await connect(
                        settings.gemini_live_url,
                        additional_headers={"x-goog-api-key": settings.gemini_api_key},
                        max_size=None,
                        open_timeout=10,
                        ping_interval=20,
                        ping_timeout=20,
                    )
                except InvalidStatus as exc:
                    last = f"{model}: connection refused (HTTP {exc.response.status_code})"
                    break
                except (OSError, InvalidHandshake, TimeoutError) as exc:
                    last = f"{model}: could not connect ({exc.__class__.__name__})"
                    break
                try:
                    await ws.send(json.dumps(build_setup(model, drop)))
                    first = json.loads(await asyncio.wait_for(ws.recv(), 10))
                    if "setupComplete" in first:
                        return cls(ws, model)
                    last = f"{model}: unexpected reply to setup"
                    await ws.close()
                    break
                except ConnectionClosed as exc:
                    reason = (exc.rcvd.reason if exc.rcvd else "") or str(exc)
                    last = f"{model}: {reason}"[:300]
                    lowered = reason.lower()
                    if "language" in lowered and "language" not in drop:
                        drop = drop | {"language"}
                        continue
                    if "voice" in lowered and "voice" not in drop:
                        drop = drop | {"voice"}
                        continue
                    break
                except (asyncio.TimeoutError, ValueError):
                    last = f"{model}: no reply to setup"
                    await ws.close()
                    break
            log.warning("Realtime voice model unavailable: %s", last)
        raise LiveError(last)

    async def send_audio(self, b64_pcm: str, rate: int) -> None:
        await self.ws.send(json.dumps({"realtimeInput": {"audio": {"data": b64_pcm, "mimeType": f"audio/pcm;rate={rate}"}}}))

    async def send_text(self, text: str) -> None:
        await self.ws.send(json.dumps({"realtimeInput": {"text": text}}))

    async def send_tool_responses(self, responses: list[dict[str, Any]]) -> None:
        await self.ws.send(json.dumps({"toolResponse": {"functionResponses": responses}}))

    async def recv(self) -> dict[str, Any]:
        while True:
            raw = await self.ws.recv()
            try:
                msg = json.loads(raw)
            except ValueError:
                continue
            if isinstance(msg, dict):
                return msg

    async def close(self) -> None:
        try:
            await self.ws.close()
        except Exception:  # noqa: BLE001 - closing is best effort
            pass
