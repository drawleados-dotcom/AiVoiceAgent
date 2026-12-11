"""SMTP settings for outgoing email.

An admin can save them in Settings → Email; they are stored in app_settings under
"email_smtp" with the password encrypted. When nothing is saved there, SMTP_* from
backend/.env is used. The row is not one of settings_service.EDITABLE_SECTIONS, so
the generic settings API never returns or accepts it.
"""

from typing import Any, Literal

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.crypto import decrypt_json, encrypt_json
from app.integrations.email import SmtpConfig
from app.models.system import AppSetting

KEY = "email_smtp"

Source = Literal["app", "env", "none"]


def env_config() -> SmtpConfig:
    return SmtpConfig(
        host=settings.smtp_host,
        port=settings.smtp_port,
        username=settings.smtp_username,
        password=settings.smtp_password,
        from_address=settings.smtp_from,
        security=settings.smtp_security,
    )


def _row(db: Session) -> AppSetting | None:
    return db.scalar(select(AppSetting).where(AppSetting.key == KEY))


def saved_config(db: Session) -> SmtpConfig | None:
    """The settings saved in the app, or None when there are none."""
    row = _row(db)
    v: dict[str, Any] = row.value if row else {}
    if not v.get("host"):
        return None
    return SmtpConfig(
        host=v["host"],
        port=int(v.get("port") or 587),
        username=v.get("username") or "",
        password=str(decrypt_json(v.get("password_encrypted")).get("password") or ""),
        from_address=v.get("from_address") or "",
        security=v.get("security") or "starttls",
    )


def active_config(db: Session) -> tuple[SmtpConfig, Source]:
    saved = saved_config(db)
    if saved is not None:
        return saved, "app"
    env = env_config()
    return env, ("env" if env.enabled else "none")


def build_config(
    db: Session, *, host: str, port: int, username: str, password: str | None, from_address: str, security: str
) -> SmtpConfig:
    """Config from form values. A blank password keeps the one saved in the app; with no
    username there is no login, so no password is kept."""
    if username and not password:
        saved = saved_config(db)
        password = saved.password if saved else ""
    elif password and host.lower().endswith(("gmail.com", "googlemail.com")):
        # Google shows App Passwords in groups of four; the spaces are not part of the password.
        password = password.replace(" ", "")
    return SmtpConfig(
        host=host,
        port=port,
        username=username,
        password=(password or "") if username else "",
        from_address=from_address,
        security=security,  # type: ignore[arg-type]
    )


def save_config(db: Session, cfg: SmtpConfig, user_id: int) -> None:
    value = {
        "host": cfg.host,
        "port": cfg.port,
        "username": cfg.username,
        "password_encrypted": encrypt_json({"password": cfg.password}) if cfg.password else None,
        "from_address": cfg.from_address,
        "security": cfg.security,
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
