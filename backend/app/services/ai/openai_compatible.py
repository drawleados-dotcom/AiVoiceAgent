"""OpenAI Chat Completions adapter.

Also used for open-weight models served behind an OpenAI-compatible endpoint
(vLLM, Ollama, LM Studio, llama.cpp server, TGI, ...).
"""

import json
from collections.abc import AsyncIterator
from typing import Any

import httpx

from app.services.ai.base import AIMessage, AIProvider, AIProviderError, extract_error


class OpenAICompatibleProvider(AIProvider):
    def __init__(self, *, id: str, label: str, base_url: str, api_key: str, **kwargs: Any):
        super().__init__(**kwargs)
        self.id = id
        self.label = label
        self.base_url = base_url.rstrip("/")
        self.api_key = api_key

    def _headers(self) -> dict[str, str]:
        headers = {"Content-Type": "application/json"}
        if self.api_key:
            headers["Authorization"] = f"Bearer {self.api_key}"
        return headers

    def _payload(self, messages: list[AIMessage], system_prompt: str, stream: bool) -> dict[str, Any]:
        msgs: list[dict[str, str]] = []
        if system_prompt:
            msgs.append({"role": "system", "content": system_prompt})
        msgs.extend({"role": m.role, "content": m.content} for m in messages)
        payload: dict[str, Any] = {"model": self.model, "messages": msgs, "stream": stream}
        if self.temperature is not None:
            payload["temperature"] = self.temperature
        return payload

    def _timeout(self) -> httpx.Timeout:
        return httpx.Timeout(self.timeout, connect=15)

    async def stream(self, messages: list[AIMessage], system_prompt: str = "") -> AsyncIterator[str]:
        url = f"{self.base_url}/chat/completions"
        try:
            async with httpx.AsyncClient(timeout=self._timeout()) as client:
                async with client.stream(
                    "POST", url, json=self._payload(messages, system_prompt, True), headers=self._headers()
                ) as resp:
                    if resp.status_code >= 400:
                        raise AIProviderError(extract_error(await resp.aread(), resp.status_code))
                    async for line in resp.aiter_lines():
                        if not line.startswith("data:"):
                            continue
                        data = line[5:].strip()
                        if data == "[DONE]":
                            break
                        try:
                            obj = json.loads(data)
                        except ValueError:
                            continue
                        choices = obj.get("choices") or []
                        if choices:
                            text = (choices[0].get("delta") or {}).get("content")
                            if text:
                                yield text
        except httpx.HTTPError as exc:
            raise AIProviderError(f"Could not reach {self.label}: {exc.__class__.__name__}") from exc

    def complete(self, messages: list[AIMessage], system_prompt: str = "") -> str:
        url = f"{self.base_url}/chat/completions"
        try:
            resp = httpx.post(
                url, json=self._payload(messages, system_prompt, False), headers=self._headers(), timeout=self._timeout()
            )
        except httpx.HTTPError as exc:
            raise AIProviderError(f"Could not reach {self.label}: {exc.__class__.__name__}") from exc
        if resp.status_code >= 400:
            raise AIProviderError(extract_error(resp.content, resp.status_code))
        try:
            return resp.json()["choices"][0]["message"]["content"] or ""
        except (KeyError, IndexError, ValueError) as exc:
            raise AIProviderError("Unexpected response from provider.") from exc
