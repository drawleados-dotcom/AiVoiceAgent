import json
from abc import ABC, abstractmethod
from collections.abc import AsyncIterator
from dataclasses import dataclass


@dataclass
class AIMessage:
    role: str  # "user" | "assistant"
    content: str


class AIProviderError(Exception):
    def __init__(self, message: str, code: str = "ai_provider_error"):
        super().__init__(message)
        self.message = message
        self.code = code


class AIProviderNotConfigured(AIProviderError):
    def __init__(self, message: str = "No AI provider is configured. Add provider credentials on the server and select a model in Settings."):
        super().__init__(message, code="ai_provider_not_configured")


class AIProvider(ABC):
    """Provider adapter. Credentials are injected server-side only."""

    id: str
    label: str

    def __init__(self, *, model: str, temperature: float | None, timeout: float):
        self.model = model
        self.temperature = temperature
        self.timeout = timeout

    @abstractmethod
    def stream(self, messages: list[AIMessage], system_prompt: str = "") -> AsyncIterator[str]:
        """Yield text deltas."""

    @abstractmethod
    def complete(self, messages: list[AIMessage], system_prompt: str = "") -> str:
        """Blocking, non-streaming completion."""


def extract_error(body: bytes | str, status: int) -> str:
    try:
        data = json.loads(body)
        err = data.get("error") if isinstance(data, dict) else None
        if isinstance(err, dict) and err.get("message"):
            return f"Provider error ({status}): {err['message']}"
        if isinstance(err, str):
            return f"Provider error ({status}): {err}"
    except (ValueError, TypeError):
        pass
    return f"Provider request failed with status {status}."
