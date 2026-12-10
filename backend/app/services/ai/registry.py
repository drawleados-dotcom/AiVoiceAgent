"""Resolves the active AI provider from server credentials (env) + app settings (DB)."""

from typing import Any

from sqlalchemy.orm import Session

from app.core.config import settings
from app.services.ai.base import AIProvider, AIProviderNotConfigured
from app.services.ai.gemini import GeminiProvider
from app.services.ai.openai_compatible import OpenAICompatibleProvider
from app.services.settings_service import get_setting

PROVIDERS: dict[str, str] = {
    "openai": "OpenAI",
    "gemini": "Google Gemini",
    "local": "Open-weight model",
}


def _credentials_present(provider_id: str) -> bool:
    if provider_id == "openai":
        return bool(settings.openai_api_key)
    if provider_id == "gemini":
        return bool(settings.gemini_api_key)
    if provider_id == "local":
        return bool(settings.local_llm_base_url)
    return False


def _env_model(provider_id: str) -> str:
    return {
        "openai": settings.openai_model,
        "gemini": settings.gemini_model,
        "local": settings.local_llm_model,
    }.get(provider_id, "")


def resolve_model(provider_id: str, ai_settings: dict[str, Any]) -> str:
    return ((ai_settings.get("models") or {}).get(provider_id) or _env_model(provider_id) or "").strip()


def provider_statuses(db: Session) -> list[dict[str, Any]]:
    ai = get_setting(db, "ai")
    out = []
    for pid, label in PROVIDERS.items():
        creds = _credentials_present(pid)
        model = resolve_model(pid, ai)
        out.append(
            {
                "id": pid,
                "label": label,
                "credentials_configured": creds,
                "model": model,
                "configured": creds and bool(model),
                "active": ai.get("provider") == pid,
            }
        )
    return out


def active_status(db: Session) -> dict[str, Any]:
    for p in provider_statuses(db):
        if p["active"]:
            return {"configured": p["configured"], "provider": p["id"], "label": p["label"], "model": p["model"]}
    return {"configured": False, "provider": None, "label": None, "model": None}


def build_provider(db: Session, provider_id: str | None = None) -> tuple[AIProvider, dict[str, Any]]:
    ai = get_setting(db, "ai")
    pid = provider_id or ai.get("provider") or ""
    if pid not in PROVIDERS:
        raise AIProviderNotConfigured()
    model = resolve_model(pid, ai)
    if not _credentials_present(pid) or not model:
        raise AIProviderNotConfigured(f"{PROVIDERS[pid]} is not fully configured (server credentials and model are required).")

    common = {"model": model, "temperature": ai.get("temperature"), "timeout": settings.ai_request_timeout_seconds}
    provider: AIProvider
    if pid == "openai":
        provider = OpenAICompatibleProvider(
            id="openai", label="OpenAI", base_url=settings.openai_base_url, api_key=settings.openai_api_key, **common
        )
    elif pid == "gemini":
        provider = GeminiProvider(base_url=settings.gemini_base_url, api_key=settings.gemini_api_key, **common)
    else:
        provider = OpenAICompatibleProvider(
            id="local",
            label="Open-weight model",
            base_url=settings.local_llm_base_url,
            api_key=settings.local_llm_api_key,
            **common,
        )
    return provider, ai
