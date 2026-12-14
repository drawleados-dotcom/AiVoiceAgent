"""The app theme (Settings -> Appearance): one app_settings record, key "app_theme".

value = {"mode", "custom": {primary, background, surface, text, border}, "allow_user_choice"};
the record's updated_by / updated_at columns say who saved it and when.
"""

import re
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.errors import AppError
from app.models.system import AppSetting

KEY = "app_theme"
MODES = ("default", "dark", "custom")
COLOUR_KEYS = ("primary", "background", "surface", "text", "border")
HEX_RE = re.compile(r"^#[0-9a-fA-F]{6}$")

# Multi Theme's starting colours. Primary is the app's button colour (indigo).
DEFAULT_CUSTOM = {
    "primary": "#6366f1",
    "background": "#f8fafc",
    "surface": "#ffffff",
    "text": "#0f172a",
    "border": "#e2e8f0",
}


def _row(db: Session) -> AppSetting | None:
    return db.scalar(select(AppSetting).where(AppSetting.key == KEY))


def _normalize(value: dict[str, Any] | None) -> dict[str, Any]:
    """A stored value read back leniently: anything missing or wrong falls back to the default."""
    value = value or {}
    custom = value.get("custom") if isinstance(value.get("custom"), dict) else {}
    return {
        "mode": value.get("mode") if value.get("mode") in MODES else "default",
        "custom": {
            k: (custom[k].lower() if isinstance(custom.get(k), str) and HEX_RE.match(custom[k]) else DEFAULT_CUSTOM[k])
            for k in COLOUR_KEYS
        },
        "allow_user_choice": value.get("allow_user_choice") is True,
    }


def get_theme(db: Session) -> dict[str, Any]:
    """The public setting. With no record: Default Theme, users may not choose."""
    row = _row(db)
    return _normalize(row.value if row else None)


def get_admin_theme(db: Session) -> dict[str, Any]:
    row = _row(db)
    return {
        **_normalize(row.value if row else None),
        "updated_by": row.updated_by if row else None,
        "updated_at": row.updated_at if row else None,
    }


def validate(payload: Any) -> dict[str, Any]:
    """Checks a submitted setting strictly; a wrong mode or colour is a 400 with a clear message."""
    if not isinstance(payload, dict):
        raise AppError(400, "invalid_theme", "Send the theme as a JSON object.")
    mode = payload.get("mode")
    if mode not in MODES:
        raise AppError(400, "invalid_theme", f"Unknown theme mode {mode!r}. Use one of: {', '.join(MODES)}.")
    custom = payload.get("custom")
    if not isinstance(custom, dict):
        raise AppError(400, "invalid_theme", "custom must be an object with the colours " + ", ".join(COLOUR_KEYS) + ".")
    colours = {}
    for key in COLOUR_KEYS:
        value = custom.get(key)
        if not isinstance(value, str) or not HEX_RE.match(value):
            raise AppError(400, "invalid_theme", f"custom.{key} must be a hex colour like #1a2b3c (got {value!r}).")
        colours[key] = value.lower()
    allow = payload.get("allow_user_choice", False)
    if not isinstance(allow, bool):
        raise AppError(400, "invalid_theme", "allow_user_choice must be true or false.")
    return {"mode": mode, "custom": colours, "allow_user_choice": allow}


def save_theme(db: Session, value: dict[str, Any], user_id: int) -> None:
    row = _row(db)
    if row is None:
        db.add(AppSetting(key=KEY, value=value, updated_by=user_id))
    else:
        row.value = value
        row.updated_by = user_id
