"""One phone call: the Exotel Voicebot stream (caller audio) bridged to a Gemini Live session.

Exotel sends the caller's audio as base64 16-bit PCM (8 kHz by default); it goes to Gemini as is.
Gemini answers with 24 kHz PCM, which is resampled to the stream's rate and sent back in
chunks Exotel accepts (multiples of 320 bytes, at least 3.2 KB). Transcripts of both sides are
saved as the call goes. The agent ends the call with the end_call tool.
"""

import asyncio
import base64
import json
import logging
import time
from typing import Any

from fastapi import WebSocket
from fastapi.concurrency import run_in_threadpool
from starlette.websockets import WebSocketState
from websockets.exceptions import ConnectionClosed

from app.integrations.voice import LANGUAGE_LOCALES, LANGUAGES, VOICE_NAMES
from app.services.voice import calls
from app.services.voice.audio import Resampler
from app.services.voice.calls import StreamContext
from app.services.voice.live import LiveError, LiveSession

log = logging.getLogger("aios.voice")

GEMINI_RATE = 24000
_background: set[asyncio.Future[Any]] = set()

END_CALL_TOOL = {
    "name": "end_call",
    "description": "Hang up the phone call. Call it after you have said goodbye, when the conversation is over or the caller wants to end it.",
    "parameters": {"type": "OBJECT", "properties": {"reason": {"type": "STRING", "description": "Why the call is ending."}}},
}


def system_prompt(ctx: StreamContext) -> str:
    a = ctx.agent
    language = LANGUAGES.get(a.language, "English")
    parts = [
        f"You are {a.name}, an AI voice agent talking with a customer on a live phone call for this business.",
        a.instructions.strip(),
        "How to speak on this call:",
        f"- Speak {language}. If the caller clearly prefers another language, switch to it.",
        "- Keep each reply short: one to three spoken sentences. No lists, no markdown, no emojis.",
        "- Ask one question at a time and let the caller finish. Say numbers the way people say them aloud.",
        "- Never invent prices, dates or facts. If you don't know, say a team member will follow up on WhatsApp.",
        "- Text in square brackets is a note from the phone system (call connected, keypad presses, time limits), not words the caller said.",
        "- When the conversation is finished or the caller wants to end it, say a short goodbye, then call the end_call tool. Say nothing after calling it.",
        "Call details:",
        f"- {'The customer called the business.' if ctx.direction == 'inbound' else 'You phoned the customer.'}",
        f"- Customer's number: {ctx.customer_number or 'unknown'}" + (f" ({ctx.contact_name})" if ctx.contact_name else ""),
        f"- Local date and time: {ctx.local_time}",
    ]
    if ctx.whatsapp_history:
        parts.append("Recent WhatsApp messages with this customer (oldest first), for context:")
        parts.extend(f"- {who}: {text}" for who, text in ctx.whatsapp_history)
    return "\n".join(p for p in parts if p)


def build_setup(ctx: StreamContext, model: str, drop: frozenset[str]) -> dict[str, Any]:
    a = ctx.agent
    voice = VOICE_NAMES.get(a.voice, "Kore") if "voice" in drop or not a.voice_id else a.voice_id
    speech: dict[str, Any] = {"voiceConfig": {"prebuiltVoiceConfig": {"voiceName": voice}}}
    if "language" not in drop:
        speech["languageCode"] = LANGUAGE_LOCALES.get(a.language, "en-IN")
    return {
        "setup": {
            "model": f"models/{model}",
            "generationConfig": {"responseModalities": ["AUDIO"], "speechConfig": speech},
            "systemInstruction": {"parts": [{"text": system_prompt(ctx)}]},
            "inputAudioTranscription": {},
            "outputAudioTranscription": {},
            "tools": [{"functionDeclarations": [END_CALL_TOOL]}],
        }
    }


def greeting_note(ctx: StreamContext) -> str:
    greeting = ctx.agent.greeting.strip()
    if ctx.direction == "inbound":
        if greeting:
            return f'[The caller has just been connected. Greet them by saying: "{greeting}"]'
        return "[The caller has just been connected. Greet them briefly, say who you are, and ask how you can help.]"
    if greeting:
        return f'[You phoned the customer and they have just answered. Start by saying: "{greeting}"]'
    return "[You phoned the customer and they have just answered. Greet them, say who you are and why you are calling.]"


class CallBridge:
    active = 0  # call streams this process is carrying now: a restart would cut them off

    def __init__(self, ws: WebSocket):
        self.ws = ws
        self.stream_sid = ""
        self.rate = 8000
        self.chunk = 3200
        self.ctx: StreamContext | None = None
        self.live: LiveSession | None = None
        self.resampler: Resampler | None = None
        self.t0 = time.monotonic()
        self.out = bytearray()  # resampled agent audio not yet sent
        self.playback_until = 0.0  # when the audio already sent to Exotel finishes playing
        self.generating = False  # Gemini is producing a reply
        self.last_activity = time.monotonic()
        self.last_gemini = time.monotonic()
        self.silence_prompts = 0
        self.wrap_up_sent = False
        self.hangup_requested_at: float | None = None
        self.hangup_at: float | None = None
        self.end_call: dict[str, Any] | None = None  # end_call request, answered only if no goodbye came
        self.end_answered_at: float | None = None
        self.last_audio_at = 0.0  # last agent audio from Gemini
        self.last_caller_at = 0.0  # last sign of the caller speaking
        self.muted = False  # hang-up scheduled: nothing more reaches the caller
        self.caller_text: list[str] = []
        self.caller_ms = 0
        self.agent_text: list[str] = []
        self.agent_ms = 0
        self.error: str | None = None
        self.exotel_open = True

    def _ms(self) -> int:
        return int((time.monotonic() - self.t0) * 1000)

    # ---------- lifecycle ----------

    async def run(self) -> None:
        CallBridge.active += 1
        try:
            await self._run()
        finally:
            CallBridge.active -= 1

    async def _run(self) -> None:
        await self.ws.accept()
        start = await self._wait_start()
        if start is None:
            await self._close_exotel()
            return
        s = start.get("start") if isinstance(start.get("start"), dict) else {}
        self.stream_sid = str(start.get("stream_sid") or s.get("stream_sid") or "")
        rate = str((s.get("media_format") or {}).get("sample_rate") or "8000")
        self.rate = int(rate) if rate in ("8000", "16000", "24000") else 8000
        # 100 ms of audio, at least 3.2 KB, in multiples of 320 bytes (Exotel's rules).
        self.chunk = max(3200, (self.rate * 2 // 10) // 320 * 320)
        self.resampler = Resampler(GEMINI_RATE, self.rate)
        custom = s.get("custom_parameters") if isinstance(s.get("custom_parameters"), dict) else {}
        self.ctx = await run_in_threadpool(
            calls.attach_stream,
            str(s.get("call_sid") or ""),
            str(s.get("from") or ""),
            str(s.get("to") or ""),
            {str(k): str(v) for k, v in custom.items()},
        )
        if self.ctx is None:
            await self._close_exotel()
            return

        self.t0 = time.monotonic()
        ctx = self.ctx
        try:
            self.live = await LiveSession.open(lambda model, drop: build_setup(ctx, model, drop))
        except LiveError as exc:
            log.error("Call %s: AI voice could not start: %s", ctx.call_id, exc.message)
            self.error = f"The AI voice could not start: {exc.message}"
            await self._close_exotel()
            await self._finish()
            return
        log.info("Call %s: stream %s at %s Hz, model %s", ctx.call_id, self.stream_sid, self.rate, self.live.model)

        tasks: list[asyncio.Task[None]] = []
        try:
            self.generating = True
            await self.live.send_text(greeting_note(ctx))
            tasks = [
                asyncio.create_task(self._from_exotel()),
                asyncio.create_task(self._from_gemini()),
                asyncio.create_task(self._watchdog()),
            ]
            done, _ = await asyncio.wait(tasks, return_when=asyncio.FIRST_COMPLETED)
            for t in done:
                exc = t.exception()
                if exc and not isinstance(exc, (ConnectionClosed, asyncio.CancelledError)):
                    log.error("Call %s: %s", ctx.call_id, exc, exc_info=exc)
        except ConnectionClosed:
            log.warning("Call %s: AI voice connection closed", ctx.call_id)
        finally:
            for t in tasks:
                t.cancel()
            await asyncio.gather(*tasks, return_exceptions=True)
            await self.live.close()
            await self._close_exotel()
            await self._flush_caller()
            await self._flush_agent()
            await self._finish()

    async def _wait_start(self) -> dict[str, Any] | None:
        deadline = time.monotonic() + 15
        while time.monotonic() < deadline:
            msg = await self._receive(timeout=max(0.1, deadline - time.monotonic()))
            if msg is None:
                return None
            event = msg.get("event")
            if event == "start":
                return msg
            if event == "stop":
                return None
        return None

    async def _receive(self, timeout: float | None = None) -> dict[str, Any] | None:
        """Next JSON message from Exotel; None when the socket closed or timed out."""
        while True:
            try:
                message = await asyncio.wait_for(self.ws.receive(), timeout) if timeout is not None else await self.ws.receive()
            except (asyncio.TimeoutError, RuntimeError):
                return None
            if message.get("type") == "websocket.disconnect":
                self.exotel_open = False
                return None
            raw = message.get("text") or message.get("bytes")
            if not raw:
                continue
            try:
                msg = json.loads(raw)
            except ValueError:
                continue
            if isinstance(msg, dict):
                return msg

    async def _finish(self) -> None:
        if self.ctx is None:
            return
        run_after = await run_in_threadpool(calls.finish_stream, self.ctx.call_id, self.error)
        if run_after:
            fut = asyncio.get_running_loop().run_in_executor(None, calls.after_call, self.ctx.call_id)
            _background.add(fut)
            fut.add_done_callback(_background.discard)

    # ---------- Exotel -> Gemini ----------

    async def _from_exotel(self) -> None:
        assert self.live is not None
        while True:
            msg = await self._receive()
            if msg is None:
                return
            event = msg.get("event")
            if event == "media":
                payload = (msg.get("media") or {}).get("payload")
                if payload:
                    await self.live.send_audio(payload, self.rate)
            elif event == "dtmf":
                digit = str((msg.get("dtmf") or {}).get("digit") or "")[:2]
                if digit:
                    self.last_activity = time.monotonic()
                    await self.live.send_text(f"[The caller pressed {digit} on the phone keypad.]")
            elif event == "stop":
                return

    # ---------- Gemini -> Exotel ----------

    async def _from_gemini(self) -> None:
        assert self.live is not None
        while True:
            msg = await self.live.recv()
            self.last_gemini = time.monotonic()
            if isinstance(msg.get("voiceActivity"), dict):
                kind = msg["voiceActivity"].get("type")
                if kind in ("ACTIVITY_START", "ACTIVITY_END"):
                    self.last_activity = self.last_caller_at = time.monotonic()
                    self.silence_prompts = 0
                # The caller talks over audio that Gemini has finished but the phone is still playing.
                if kind == "ACTIVITY_START" and not self.generating:
                    await self._clear_playback()
            if isinstance(msg.get("serverContent"), dict):
                await self._on_content(msg["serverContent"])
            if isinstance(msg.get("toolCall"), dict):
                await self._on_tool(msg["toolCall"])

    async def _on_content(self, sc: dict[str, Any]) -> None:
        if sc.get("interrupted"):
            self.generating = False
            await self._clear_playback()
            await self._flush_agent()
        if self.muted:
            return
        heard = (sc.get("inputTranscription") or {}).get("text")
        if heard:
            if not self.caller_text:
                self.caller_ms = self._ms()
            self.caller_text.append(heard)
            self.last_activity = self.last_caller_at = time.monotonic()
            self.silence_prompts = 0
        for part in (sc.get("modelTurn") or {}).get("parts") or []:
            data = (part.get("inlineData") or {}).get("data")
            if data:
                self.generating = True
                await self._flush_caller()
                await self._play(base64.b64decode(data))
        said = (sc.get("outputTranscription") or {}).get("text")
        if said:
            self.generating = True
            await self._flush_caller()
            if not self.agent_text:
                self.agent_ms = self._ms()
            self.agent_text.append(said)
        if sc.get("generationComplete"):
            self.generating = False
        if sc.get("turnComplete"):
            self.generating = False
            await self._flush_audio()
            await self._flush_caller()
            await self._flush_agent()
            if self.hangup_requested_at is not None:
                await self._schedule_hangup(0.6)

    async def _on_tool(self, tool_call: dict[str, Any]) -> None:
        assert self.live is not None
        responses = []
        for fc in tool_call.get("functionCalls") or []:
            name = fc.get("name")
            if name == "end_call":
                # The goodbye is spoken in the same turn as the tool call (before or after it). No
                # response is sent now: a response makes the model talk again. The call ends when
                # that turn completes, or when Gemini goes quiet (see _watchdog).
                if self.hangup_requested_at is None:
                    self.hangup_requested_at = time.monotonic()
                self.end_call = {"id": fc.get("id"), "name": name, "response": {"result": "ok"}}
            else:
                responses.append({"id": fc.get("id"), "name": name, "response": {"error": "Unknown tool."}})
        if responses:
            await self.live.send_tool_responses(responses)

    async def _schedule_hangup(self, extra: float) -> None:
        """Hang up once the audio already sent has played; nothing more reaches the caller."""
        if self.hangup_at is None:
            await self._flush_audio()
            await self._flush_agent()
            self.muted = True
            self.hangup_at = max(time.monotonic(), self.playback_until) + extra

    async def _play(self, pcm24: bytes) -> None:
        assert self.resampler is not None
        self.last_audio_at = time.monotonic()
        self.out.extend(self.resampler.process(pcm24))
        while len(self.out) >= self.chunk:
            chunk = bytes(self.out[: self.chunk])
            del self.out[: self.chunk]
            await self._send_media(chunk)

    async def _flush_audio(self) -> None:
        if self.out:
            chunk = bytes(self.out) + bytes(self.chunk - len(self.out))  # pad with silence
            self.out.clear()
            await self._send_media(chunk)

    async def _send_media(self, chunk: bytes) -> None:
        await self._send_exotel({"event": "media", "stream_sid": self.stream_sid, "media": {"payload": base64.b64encode(chunk).decode()}})
        now = time.monotonic()
        self.playback_until = max(now, self.playback_until) + len(chunk) / (2 * self.rate)

    async def _clear_playback(self) -> None:
        now = time.monotonic()
        if self.playback_until > now or self.out:
            self.out.clear()
            self.playback_until = now
            await self._send_exotel({"event": "clear", "stream_sid": self.stream_sid})

    async def _send_exotel(self, msg: dict[str, Any]) -> None:
        if not self.exotel_open:
            return
        try:
            await self.ws.send_text(json.dumps(msg))
        except Exception:  # noqa: BLE001 - the caller hung up while we were sending
            self.exotel_open = False

    async def _close_exotel(self) -> None:
        if self.ws.client_state == WebSocketState.CONNECTED:
            try:
                await self.ws.close(code=1000)
            except Exception:  # noqa: BLE001 - already closing
                pass
        self.exotel_open = False

    # ---------- transcripts ----------

    async def _flush_caller(self) -> None:
        text = "".join(self.caller_text).strip()
        self.caller_text = []
        if text and self.ctx:
            await run_in_threadpool(calls.add_transcript, self.ctx.call_id, "caller", text, self.caller_ms)

    async def _flush_agent(self) -> None:
        text = "".join(self.agent_text).strip()
        self.agent_text = []
        if text and self.ctx:
            await run_in_threadpool(calls.add_transcript, self.ctx.call_id, "agent", text, self.agent_ms)

    # ---------- time limit, silence, hang-up ----------

    async def _watchdog(self) -> None:
        assert self.live is not None and self.ctx is not None
        limit = self.ctx.max_call_seconds
        while True:
            await asyncio.sleep(0.5)
            now = time.monotonic()
            if self.hangup_at is not None and now >= self.hangup_at:
                return
            if self.hangup_requested_at is not None and self.hangup_at is None:
                quiet = now - max(self.last_gemini, self.hangup_requested_at, self.end_answered_at or 0.0)
                if now - self.hangup_requested_at > 15:
                    await self._schedule_hangup(0.5)
                elif self.end_call is not None and quiet > 2.5:
                    if self.last_audio_at > self.last_caller_at or self.end_answered_at is not None:
                        await self._schedule_hangup(0.5)  # goodbye said; the model waits for a response
                    else:
                        # No goodbye yet: this model speaks only after the response.
                        self.end_answered_at = now
                        self.generating = True
                        await self.live.send_tool_responses([self.end_call])
            elapsed = now - self.t0
            if elapsed >= limit:
                log.info("Call %s: time limit reached", self.ctx.call_id)
                return
            if not self.wrap_up_sent and elapsed >= limit - 25:
                self.wrap_up_sent = True
                self.generating = True
                await self.live.send_text("[The call time limit is almost reached. Wrap up in one short sentence, say goodbye and call end_call.]")
            # A reply that never completed should not block silence handling forever.
            if self.generating and now - self.last_gemini > 15:
                self.generating = False
            if self.hangup_requested_at is not None or self.generating:
                continue
            idle = now - max(self.last_activity, self.playback_until)
            if idle < self.ctx.silence_timeout:
                continue
            self.silence_prompts += 1
            self.last_activity = now
            if self.silence_prompts == 1:
                self.generating = True
                await self.live.send_text("[The caller has been silent for a while. Briefly ask if they are still there.]")
            elif self.silence_prompts == 2:
                self.generating = True
                self.hangup_requested_at = now
                await self.live.send_text("[The caller is still silent. Say a short goodbye and call end_call.]")
            else:
                return
