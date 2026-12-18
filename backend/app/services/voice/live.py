"""Gemini Live (BidiGenerateContent) client: realtime speech in and out for phone calls.

Gemini ends a Live connection after a while (about 10 minutes on older models, about 60 on
newer ones), and an audio session after 15 minutes unless context window compression is on.
So a session asks for session resumption and compression, and carries on over a new
connection when the old one ends:

- It keeps the latest resumable handle from sessionResumptionUpdate.
- After goAway it switches at a quiet moment (no reply in progress, and a handle newer than
  the last reply), or at the goAway deadline at the latest. An unexpected drop is resumed
  right away.
- Gemini refuses a second connection on the same handle, so the old one is closed first.
  Caller audio and notes sent since the handle (including while switching) are replayed on
  the new connection, so nothing the caller says is lost.
- A reply cut off by a switch is reported as interrupted: the resumed session does not
  remember it, and will answer again.

A model that rejects the resumption or compression settings is used without them.
"""

import asyncio
import json
import logging
import re
import time
from collections import deque
from collections.abc import Callable
from typing import Any

from websockets.asyncio.client import ClientConnection, connect
from websockets.exceptions import ConnectionClosed, InvalidHandshake, InvalidStatus

from app.core.config import settings
from app.integrations.voice import live_models

log = logging.getLogger("aios.voice")

# Setup builder: (model, options to drop) -> setup message. Options: "language", "voice", and
# "resume" (session resumption and context window compression, which LiveSession adds itself).
SetupBuilder = Callable[[str, frozenset[str]], dict[str, Any]]

GO_AWAY_MARGIN = 3.0  # seconds before the goAway deadline to switch connections at the latest
GO_AWAY_DEFAULT = 10.0  # seconds left, when goAway does not say
REPLAY_SECONDS = 15.0  # most audio kept for replay on a new connection
REPLAY_MESSAGES = 2000
RESUME_ATTEMPTS = 3
MAX_RESUMES_PER_MINUTE = 5


class LiveError(Exception):
    def __init__(self, message: str):
        super().__init__(message)
        self.message = message


class _Rejected(LiveError):
    """Gemini closed the connection in reply to the setup; the message is its reason."""


def _seconds(value: Any) -> float | None:
    """goAway.timeLeft, a Duration such as "50s" or "1.5s", in seconds."""
    if isinstance(value, (int, float)):
        return float(value)
    match = re.fullmatch(r"\s*(\d+(?:\.\d+)?)s\s*", str(value or ""))
    return float(match.group(1)) if match else None


def _rejected_option(reason: str, drop: frozenset[str]) -> str | None:
    """The setup option a rejection names, if it can still be left out."""
    lowered = reason.lower()
    for option, words in (("language", ("language",)), ("voice", ("voice",)), ("resume", ("resumption", "compression"))):
        if option not in drop and any(w in lowered for w in words):
            return option
    return None


def _setup_message(build_setup: SetupBuilder, model: str, drop: frozenset[str], handle: str | None = None) -> dict[str, Any]:
    message = build_setup(model, drop)
    body = message.get("setup")
    if "resume" not in drop and isinstance(body, dict):
        body["sessionResumption"] = {"handle": handle} if handle else {}
        body["contextWindowCompression"] = {"slidingWindow": {}}
    return message


async def _handshake(setup: dict[str, Any]) -> ClientConnection:
    """Connect and send the setup. Returns the connection once Gemini accepts it."""
    try:
        ws = await connect(
            settings.gemini_live_url,
            additional_headers={"x-goog-api-key": settings.gemini_api_key},
            max_size=None,
            open_timeout=10,
            ping_interval=20,
            ping_timeout=20,
            close_timeout=2,
        )
    except InvalidStatus as exc:
        raise LiveError(f"connection refused (HTTP {exc.response.status_code})") from exc
    except (OSError, InvalidHandshake, TimeoutError) as exc:
        raise LiveError(f"could not connect ({exc.__class__.__name__})") from exc
    try:
        await ws.send(json.dumps(setup))
        first = json.loads(await asyncio.wait_for(ws.recv(), 10))
        if isinstance(first, dict) and "setupComplete" in first:
            return ws
        problem = "unexpected reply to setup"
    except ConnectionClosed as exc:
        raise _Rejected((exc.rcvd.reason if exc.rcvd else "") or str(exc)) from exc
    except (asyncio.TimeoutError, ValueError):
        problem = "no reply to setup"
    except BaseException:
        await ws.close()
        raise
    await ws.close()
    raise LiveError(problem)


class LiveSession:
    def __init__(self, ws: ClientConnection, model: str, build_setup: SetupBuilder, drop: frozenset[str]):
        self.ws = ws
        self.model = model
        self.resumes = 0  # times the session moved to a new connection
        self._build_setup = build_setup
        self._drop = drop
        self._handle: str | None = None  # latest resumable session handle
        self._fresh = False  # the handle is newer than the model's last output
        self._replying = False  # a model turn is in progress
        self._switch_at: float | None = None  # after goAway: switch connections by then
        self._switching = False
        self._cut_off = False  # a reply was lost in a switch: report it as interrupted
        self._closed = False
        self._seq = 0
        self._replay: deque[tuple[int, str, float]] = deque()  # (seq, message, seconds) since the handle
        self._replay_seconds = 0.0
        self._resumed_at: deque[float] = deque()

    @classmethod
    async def open(cls, build_setup: SetupBuilder) -> "LiveSession":
        """Connect to the first model that accepts the setup. A model that rejects the language
        code, the voice or session resumption is tried again without it."""
        if not settings.gemini_api_key:
            raise LiveError("GEMINI_API_KEY is not set on the server.")
        last = "No realtime voice model is configured (GEMINI_LIVE_MODELS)."
        for model in live_models():
            drop: frozenset[str] = frozenset()
            for _attempt in range(4):
                try:
                    ws = await _handshake(_setup_message(build_setup, model, drop))
                except _Rejected as exc:
                    last = f"{model}: {exc.message}"[:300]
                    option = _rejected_option(exc.message, drop)
                    if option:
                        drop = drop | {option}
                        continue
                    break
                except LiveError as exc:
                    last = f"{model}: {exc.message}"
                    break
                return cls(ws, model, build_setup, drop)
            log.warning("Realtime voice model unavailable: %s", last)
        raise LiveError(last)

    @property
    def resumable(self) -> bool:
        return "resume" not in self._drop

    def _can_resume(self) -> bool:
        return self.resumable and self._handle is not None and not self._closed

    # ---------- sending ----------

    async def send_audio(self, b64_pcm: str, rate: int) -> None:
        message = {"realtimeInput": {"audio": {"data": b64_pcm, "mimeType": f"audio/pcm;rate={rate}"}}}
        await self._send(message, replay_seconds=len(b64_pcm) * 3 / (8 * max(rate, 1)))

    async def send_text(self, text: str) -> None:
        await self._send({"realtimeInput": {"text": text}}, replay_seconds=0.0)

    async def send_tool_responses(self, responses: list[dict[str, Any]]) -> None:
        # Never replayed: a resumed session starts from before the tool call (no handle is
        # given during one), and would refuse an answer to a call it never made. So an answer
        # sent while switching connections is dropped.
        await self._send({"toolResponse": {"functionResponses": responses}}, replay_seconds=None)

    async def _send(self, message: dict[str, Any], replay_seconds: float | None) -> None:
        raw = json.dumps(message)
        if replay_seconds is not None and self.resumable:
            self._remember(raw, replay_seconds)
        if self._switching:
            return  # replayed on the new connection
        try:
            await self.ws.send(raw)
        except ConnectionClosed:
            if not self._can_resume():
                raise
            # recv() sees the same drop and resumes the session, replaying this message.

    def _remember(self, raw: str, seconds: float) -> None:
        self._seq += 1
        self._replay.append((self._seq, raw, seconds))
        self._replay_seconds += seconds
        while len(self._replay) > 1 and (self._replay_seconds > REPLAY_SECONDS or len(self._replay) > REPLAY_MESSAGES):
            self._replay_seconds -= self._replay.popleft()[2]

    # ---------- receiving ----------

    async def recv(self) -> dict[str, Any]:
        while True:
            if self._cut_off:
                self._cut_off = False
                return {"serverContent": {"interrupted": True}}
            if self._switch_due():
                await self._resume("connection ending")
                continue
            try:
                if self._switch_at is None:
                    raw = await self.ws.recv()
                else:
                    raw = await asyncio.wait_for(self.ws.recv(), max(0.0, self._switch_at - time.monotonic()))
            except asyncio.TimeoutError:
                continue  # the goAway deadline: switch now (cancelling recv loses no message)
            except ConnectionClosed:
                if not self._can_resume():
                    raise
                await self._resume("connection dropped")
                continue
            try:
                msg = json.loads(raw)
            except ValueError:
                continue
            if isinstance(msg, dict) and not self._track(msg):
                return msg

    def _track(self, msg: dict[str, Any]) -> bool:
        """Follow the session's state. True for messages only the session itself uses."""
        update = msg.get("sessionResumptionUpdate")
        if isinstance(update, dict):
            if update.get("resumable") and update.get("newHandle"):
                self._handle = str(update["newHandle"])
                self._fresh = True
                self._replay.clear()
                self._replay_seconds = 0.0
            return True
        go_away = msg.get("goAway")
        if isinstance(go_away, dict):
            left = _seconds(go_away.get("timeLeft"))
            left = GO_AWAY_DEFAULT if left is None else left
            if self._can_resume():
                deadline = time.monotonic() + max(0.0, left - GO_AWAY_MARGIN)
                self._switch_at = deadline if self._switch_at is None else min(self._switch_at, deadline)
                log.info("Realtime voice %s: connection ends in %.0fs; moving the session to a new one", self.model, left)
            else:
                log.warning("Realtime voice %s: connection ends in %.0fs and the session cannot be resumed", self.model, left)
            return True
        content = msg.get("serverContent")
        if isinstance(content, dict):
            if content.get("modelTurn") or content.get("outputTranscription"):
                self._replying, self._fresh = True, False
            if content.get("turnComplete") or content.get("interrupted"):
                self._replying = False
        if isinstance(msg.get("toolCall"), dict):
            self._replying, self._fresh = True, False
        return False

    def _switch_due(self) -> bool:
        """After goAway: at a quiet moment, or when the deadline comes."""
        if self._switch_at is None:
            return False
        return time.monotonic() >= self._switch_at or (self._fresh and not self._replying)

    async def _resume(self, why: str) -> None:
        """Carry the session on over a new connection, from the latest handle."""
        started = time.monotonic()
        while self._resumed_at and started - self._resumed_at[0] > 60:
            self._resumed_at.popleft()
        if len(self._resumed_at) >= MAX_RESUMES_PER_MINUTE:
            self._closed = True
            raise LiveError(f"{self.model}: the connection kept dropping")
        self._resumed_at.append(started)

        cut_off = self._replying
        self._switching = True
        self._switch_at = None
        last = ""
        try:
            await self.ws.close()
            for attempt in range(RESUME_ATTEMPTS):
                if attempt:
                    await asyncio.sleep(0.5 * attempt)
                try:
                    self.ws = await _handshake(_setup_message(self._build_setup, self.model, self._drop, self._handle))
                    await self._replay_since_handle()
                    break
                except LiveError as exc:
                    last = exc.message
                except ConnectionClosed as exc:
                    last = str(exc)
                log.warning("Realtime voice %s: resume attempt %d failed: %s", self.model, attempt + 1, last)
            else:
                self._closed = True
                raise LiveError(f"{self.model}: the session could not be resumed ({last})"[:300])
        finally:
            self._switching = False
        self.resumes += 1
        self._replying = False
        self._fresh = True
        self._cut_off = cut_off
        log.info(
            "Realtime voice %s: session resumed on a new connection (%s) in %.1fs%s",
            self.model,
            why,
            time.monotonic() - started,
            "; the reply in progress was cut off" if cut_off else "",
        )

    async def _replay_since_handle(self) -> None:
        """Send everything sent since the handle, including what arrives while doing so."""
        sent = 0
        while batch := [(seq, raw) for seq, raw, _ in self._replay if seq > sent]:
            for seq, raw in batch:
                await self.ws.send(raw)
                sent = seq

    async def close(self) -> None:
        self._closed = True
        try:
            await self.ws.close()
        except Exception:  # noqa: BLE001 - closing is best effort
            pass
