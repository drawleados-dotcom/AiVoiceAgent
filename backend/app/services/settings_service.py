"""Server-side, non-secret application settings stored as one JSON document per section."""

import copy
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import settings
from app.models.system import AppSetting

DEFAULTS: dict[str, dict[str, Any]] = {
    "ai": {
        "provider": settings.ai_default_provider,
        "models": {"openai": "", "gemini": "", "local": ""},
        "temperature": None,
        "system_prompt": "",
        "max_history_messages": 20,
    },
    "voice": {
        "default_language": "en",
        "default_voice": "female",
        "record_calls": True,
        "max_call_minutes": 10,
        "silence_timeout_seconds": 8,
        "default_country_code": "91",
        "wa_followup_completed": False,
        "wa_completed_template_id": None,
        "wa_followup_missed": False,
        "wa_missed_template_id": None,
    },
    "whatsapp": {
        "ai_reply_enabled": False,
        "ai_instructions": "",
    },
    # Internal: written by the connection check, not by the settings form.
    "whatsapp_connection": {
        "verified": False,
        "verified_at": None,
        "display_phone_number": None,
        "verified_name": None,
        "last_error": None,
    },
    "os": {
        "request_timeout_seconds": settings.os_request_timeout_seconds,
        "ai_planning_enabled": True,
    },
    "application": {
        "timezone": "Asia/Kolkata",
        "date_format": "DD MMM YYYY",
        "week_starts_on": "monday",
    },
}

EDITABLE_SECTIONS = ("ai", "voice", "whatsapp", "os", "application")


def _merge(base: dict[str, Any], override: dict[str, Any]) -> dict[str, Any]:
    out = copy.deepcopy(base)
    for k, v in (override or {}).items():
        if isinstance(v, dict) and isinstance(out.get(k), dict):
            out[k] = _merge(out[k], v)
        else:
            out[k] = v
    return out


def get_setting(db: Session, key: str) -> dict[str, Any]:
    row = db.scalar(select(AppSetting).where(AppSetting.key == key))
    return _merge(DEFAULTS.get(key, {}), row.value if row else {})


def set_setting(db: Session, key: str, value: dict[str, Any], user_id: int | None = None) -> dict[str, Any]:
    row = db.scalar(select(AppSetting).where(AppSetting.key == key))
    merged = _merge(get_setting(db, key), value)
    if row is None:
        row = AppSetting(key=key, value=merged, updated_by=user_id)
        db.add(row)
    else:
        row.value = merged
        row.updated_by = user_id
    db.commit()
    return merged


def get_all(db: Session) -> dict[str, dict[str, Any]]:
    return {k: get_setting(db, k) for k in EDITABLE_SECTIONS}
