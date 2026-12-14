"""Exotel connection settings for voice calls.

An admin saves them in Voice → Voice Settings; they are stored in app_settings under
"voice_exotel" with the API token encrypted. When nothing is saved there, TELEPHONY_*
from backend/.env is used (with TELEPHONY_PROVIDER=exotel). The row is not one of
settings_service.EDITABLE_SECTIONS, so the generic settings API never returns it.
"""

import hashlib
import hmac
from typing import Any, Literal

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.crypto import decrypt_json, encrypt_json
from app.integrations.exotel import HOSTS, ExotelConfig
from app.models.system import AppSetting

KEY = "voice_exotel"

Source = Literal["app", "env", "none"]


def env_config() -> ExotelConfig:
    if settings.telephony_provider.strip().lower() != "exotel":
        return ExotelConfig()
    return ExotelConfig(
        account_sid=settings.telephony_account_id.strip(),
        api_key=settings.telephony_api_key.strip(),
        api_token=settings.telephony_auth_token.strip(),
        api_host=settings.telephony_api_host.strip() or HOSTS[0],
        caller_id=settings.telephony_phone_number.strip(),
        app_id=settings.telephony_app_id.strip(),
    )


def _row(db: Session) -> AppSetting | None:
    return db.scalar(select(AppSetting).where(AppSetting.key == KEY))


def saved_config(db: Session) -> ExotelConfig | None:
    row = _row(db)
    v: dict[str, Any] = row.value if row else {}
    if not v.get("account_sid"):
        return None
    return ExotelConfig(
        account_sid=v["account_sid"],
        api_key=v.get("api_key") or "",
        api_token=str(decrypt_json(v.get("api_token_encrypted")).get("token") or ""),
        api_host=v.get("api_host") or HOSTS[0],
        caller_id=v.get("caller_id") or "",
        app_id=v.get("app_id") or "",
    )


def active_config(db: Session) -> tuple[ExotelConfig, Source]:
    saved = saved_config(db)
    if saved is not None:
        return saved, "app"
    env = env_config()
    return env, ("env" if env.enabled else "none")


def build_config(
    db: Session, *, account_sid: str, api_key: str, api_token: str | None, api_host: str, caller_id: str, app_id: str
) -> ExotelConfig:
    """Config from form values. A blank token keeps the one saved in the app."""
    if not api_token:
        saved = saved_config(db)
        api_token = saved.api_token if saved else ""
    return ExotelConfig(
        account_sid=account_sid,
        api_key=api_key,
        api_token=api_token,
        api_host=api_host,
        caller_id=caller_id,
        app_id=app_id,
    )


def save_config(db: Session, cfg: ExotelConfig, user_id: int) -> None:
    value = {
        "account_sid": cfg.account_sid,
        "api_key": cfg.api_key,
        "api_token_encrypted": encrypt_json({"token": cfg.api_token}) if cfg.api_token else None,
        "api_host": cfg.api_host,
        "caller_id": cfg.caller_id,
        "app_id": cfg.app_id,
    }
    row = _row(db)
    if row is None:
        db.add(AppSetting(key=KEY, value=value, updated_by=user_id))
    else:
        row.value = value
        row.updated_by = user_id


def delete_config(db: Session) -> bool:
    row = _row(db)
    if row is None:
        return False
    db.delete(row)
    return True


# ---------- Public endpoints Exotel calls back ----------


def webhook_token() -> str:
    """Secret path segment for the stream and status URLs given to Exotel."""
    return hmac.new(settings.secret_key.encode(), b"aios-exotel-webhook", hashlib.sha256).hexdigest()[:40]


def token_ok(token: str) -> bool:
    return hmac.compare_digest(token.encode(), webhook_token().encode())


def _public_base() -> str:
    return settings.public_api_url.rstrip("/")


def stream_url() -> str:
    """wss:// URL for the Exotel Voicebot applet (and Connect Voice AI StreamUrl)."""
    base = _public_base()
    if base.startswith("https://"):
        base = "wss://" + base[len("https://") :]
    elif base.startswith("http://"):
        base = "ws://" + base[len("http://") :]
    return f"{base}/api/voice/exotel/stream/{webhook_token()}"


def status_callback_url() -> str:
    return f"{_public_base()}/api/voice/exotel/status/{webhook_token()}"
