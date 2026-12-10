"""Google Gemini adapter (Generative Language REST API)."""

import json
from collections.abc import AsyncIterator
from typing import Any

import httpx

from app.services.ai.base import AIMessage, AIProvider, AIProviderError, extract_error


class GeminiProvider(AIProvider):
    id = "gemini"
    label = "Google Gemini"

    def __init__(self, *, base_url: str, api_key: str, **kwargs: Any):
        super().__init__(**kwargs)
        self.base_url = base_url.rstrip("/")
        self.api_key = api_key

    def _headers(self) -> dict[str, str]:
        return {"Content-Type": "application/json", "x-goog-api-key": self.api_key}

    def _payload(self, messages: list[AIMessage], system_prompt: str) -> dict[str, Any]:
        payload: dict[str, Any] = {
            "contents": [
                {"role": "model" if m.role == "assistant" else "user", "parts": [{"text": m.content}]}
                for m in messages
            ]
        }
        if system_prompt:
            payload["systemInstruction"] = {"parts": [{"text": system_prompt}]}
        if self.temperature is not None:
            payload["generationConfig"] = {"temperature": self.temperature}
        return payload

    @staticmethod
    def _text(obj: dict[str, Any]) -> str:
        out = []
        for cand in obj.get("candidates") or []:
            for part in (cand.get("content") or {}).get("parts") or []:
                if part.get("text") and not part.get("thought"):
                    out.append(part["text"])
            break
        return "".join(out)

    def _timeout(self) -> httpx.Timeout:
        return httpx.Timeout(self.timeout, connect=15)

    async def stream(self, messages: list[AIMessage], system_prompt: str = "") -> AsyncIterator[str]:
        url = f"{self.base_url}/models/{self.model}:streamGenerateContent?alt=sse"
        try:
            async with httpx.AsyncClient(timeout=self._timeout()) as client:
                async with client.stream(
                    "POST", url, json=self._payload(messages, system_prompt), headers=self._headers()
                ) as resp:
                    if resp.status_code >= 400:
                        raise AIProviderError(extract_error(await resp.aread(), resp.status_code))
                    async for line in resp.aiter_lines():
                        if not line.startswith("data:"):
                            continue
                        try:
                            obj = json.loads(line[5:].strip())
                        except ValueError:
                            continue
                        text = self._text(obj)
                        if text:
                            yield text
        except httpx.HTTPError as exc:
            raise AIProviderError(f"Could not reach {self.label}: {exc.__class__.__name__}") from exc

    def complete(self, messages: list[AIMessage], system_prompt: str = "") -> str:
        url = f"{self.base_url}/models/{self.model}:generateContent"
        try:
            resp = httpx.post(url, json=self._payload(messages, system_prompt), headers=self._headers(), timeout=self._timeout())
        except httpx.HTTPError as exc:
            raise AIProviderError(f"Could not reach {self.label}: {exc.__class__.__name__}") from exc
        if resp.status_code >= 400:
            raise AIProviderError(extract_error(resp.content, resp.status_code))
        try:
            return self._text(resp.json())
        except ValueError as exc:
            raise AIProviderError("Unexpected response from provider.") from exc
