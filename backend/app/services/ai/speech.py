"""Text to speech with Gemini voice models, for spoken replies in AI Chat.

Tries each model in settings.gemini_tts_models in order, so a busy or retired model
falls through to the next. Always returns WAV bytes (some models send raw PCM)."""

import base64
import re
import struct
import threading
import time
from collections import deque

import httpx

from app.core.config import settings
from app.services.ai.base import extract_error

# Statuses worth trying the next model for: busy, out of quota, retired, server error.
_RETRYABLE = {404, 429, 500, 502, 503, 504}
_LIMIT_PER_MINUTE = 40


class SpeechUnavailable(Exception):
    def __init__(self, message: str, code: str = "tts_unavailable"):
        super().__init__(message)
        self.message = message
        self.code = code


def speech_enabled() -> bool:
    return bool(settings.gemini_api_key and settings.gemini_tts_models.strip())


_hits: dict[int, deque[float]] = {}
_lock = threading.Lock()


def check_rate(user_id: int) -> None:
    """Protect the provider quota: at most _LIMIT_PER_MINUTE clips per user per minute."""
    now = time.monotonic()
    with _lock:
        q = _hits.setdefault(user_id, deque())
        while q and now - q[0] > 60:
            q.popleft()
        if len(q) >= _LIMIT_PER_MINUTE:
            raise SpeechUnavailable("Too many voice requests. Wait a minute.", code="tts_rate_limited")
        q.append(now)


def _wav(pcm: bytes, rate: int, channels: int = 1, width: int = 2) -> bytes:
    header = b"RIFF" + struct.pack("<I", 36 + len(pcm)) + b"WAVE"
    header += b"fmt " + struct.pack("<IHHIIHH", 16, 1, channels, rate, rate * channels * width, channels * width, width * 8)
    return header + b"data" + struct.pack("<I", len(pcm)) + pcm


def _to_wav(data: bytes, mime: str) -> bytes:
    if data[:4] == b"RIFF":
        return data
    rate = re.search(r"rate=(\d+)", mime)
    channels = re.search(r"channels=(\d+)", mime)
    return _wav(data, int(rate.group(1)) if rate else 24000, int(channels.group(1)) if channels else 1)


async def synthesize(text: str, voice: str | None = None) -> bytes:
    if not speech_enabled():
        raise SpeechUnavailable("AI voice is not configured (GEMINI_API_KEY).")
    models = [m.strip() for m in settings.gemini_tts_models.split(",") if m.strip()]
    body = {
        "contents": [{"parts": [{"text": text}]}],
        "generationConfig": {
            "responseModalities": ["AUDIO"],
            "speechConfig": {"voiceConfig": {"prebuiltVoiceConfig": {"voiceName": voice or settings.gemini_tts_voice}}},
        },
    }
    headers = {"x-goog-api-key": settings.gemini_api_key, "Content-Type": "application/json"}
    base = settings.gemini_base_url.rstrip("/")
    last = "The AI voice service did not respond."
    async with httpx.AsyncClient(timeout=60) as client:
        for model in models:
            try:
                res = await client.post(f"{base}/models/{model}:generateContent", json=body, headers=headers)
            except httpx.HTTPError:
                last = "Could not reach the AI voice service."
                continue
            if res.status_code != 200:
                last = extract_error(res.content, res.status_code)
                if res.status_code in _RETRYABLE:
                    continue
                raise SpeechUnavailable(last, code="tts_failed")
            try:
                part = next(
                    p["inlineData"]
                    for c in res.json().get("candidates", [])
                    for p in c.get("content", {}).get("parts", [])
                    if "inlineData" in p
                )
                return _to_wav(base64.b64decode(part["data"]), str(part.get("mimeType", "")))
            except (StopIteration, KeyError, ValueError):
                last = "The AI voice service returned no audio."
                continue
    raise SpeechUnavailable(last)
