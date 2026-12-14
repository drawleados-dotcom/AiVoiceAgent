from typing import Any

from fastapi import APIRouter, Depends
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.auth.deps import get_current_user, require_permission
from app.auth.google import google_enabled
from app.auth.permissions import SETTINGS_MANAGE
from app.core.config import settings
from app.core.errors import AppError
from app.database.session import get_db
from app.integrations import whatsapp as wa
from app.integrations.email import EmailDeliveryError, SmtpConfig, send_email
from app.integrations.voice import pipeline_status
from app.models.os_manager import OsConnection
from app.models.user import User
from app.schemas.settings import SECTION_SCHEMAS, EmailSettingsIn, EmailSettingsOut, EmailTestOut, IntegrationStatus
from app.services import email_settings
from app.services.activity import log_activity
from app.services.ai import AIMessage, AIProviderError, build_provider, provider_statuses
from app.services.settings_service import get_all, get_setting, set_setting

router = APIRouter(prefix="/settings", tags=["settings"])
Manage = Depends(require_permission(SETTINGS_MANAGE))


@router.get("")
def read_settings(_: User = Depends(get_current_user), db: Session = Depends(get_db)) -> dict[str, Any]:
    return get_all(db)


# The email routes come before PUT /{section}, which would otherwise match PUT /email.
def _email_out(db: Session, user: User) -> EmailSettingsOut:
    cfg, source = email_settings.active_config(db)
    return EmailSettingsOut(
        source=source,
        host=cfg.host,
        port=cfg.port,
        username=cfg.username,
        from_address=cfg.from_address,
        security=cfg.security,
        has_password=source == "app" and bool(cfg.password),
        env_configured=email_settings.env_config().enabled,
        test_recipient=user.email,
    )


def _form_config(db: Session, payload: EmailSettingsIn) -> SmtpConfig:
    return email_settings.build_config(
        db,
        host=payload.host,
        port=payload.port,
        username=payload.username,
        password=payload.password,
        from_address=payload.from_address,
        security=payload.security,
    )


@router.get("/email", response_model=EmailSettingsOut)
def read_email_settings(user: User = Manage, db: Session = Depends(get_db)) -> EmailSettingsOut:
    return _email_out(db, user)


@router.put("/email", response_model=EmailSettingsOut)
def update_email_settings(payload: EmailSettingsIn, user: User = Manage, db: Session = Depends(get_db)) -> EmailSettingsOut:
    cfg = _form_config(db, payload)
    email_settings.save_config(db, cfg, user.id)
    log_activity(
        db, "settings", "email_updated", f"Email (SMTP) settings saved: {cfg.host}:{cfg.port}, from {cfg.from_address}.", user_id=user.id
    )
    db.commit()
    return _email_out(db, user)


@router.delete("/email", response_model=EmailSettingsOut)
def delete_email_settings(user: User = Manage, db: Session = Depends(get_db)) -> EmailSettingsOut:
    if email_settings.delete_config(db):
        log_activity(db, "settings", "email_removed", "Email (SMTP) settings removed from the app.", user_id=user.id)
        db.commit()
    return _email_out(db, user)


@router.post("/email/test", response_model=EmailTestOut)
def test_email_settings(payload: EmailSettingsIn, user: User = Manage, db: Session = Depends(get_db)) -> EmailTestOut:
    """Send a test email to the signed-in admin with the form's values, without saving them."""
    cfg = _form_config(db, payload)
    try:
        send_email(
            cfg,
            user.email,
            f"{settings.app_name} test email",
            f"Hi {user.name},\n\nThis is a test email from {settings.app_name}. "
            f"Email delivery works: verification codes can be sent from {cfg.from_address}.\n",
        )
    except EmailDeliveryError as exc:
        raise AppError(502, "email_failed", exc.message) from exc
    return EmailTestOut(ok=True, to=user.email)


@router.put("/{section}")
def update_section(section: str, payload: dict[str, Any], user: User = Manage, db: Session = Depends(get_db)) -> dict[str, Any]:
    schema = SECTION_SCHEMAS.get(section)
    if schema is None:
        raise AppError(404, "not_found", "Unknown settings section.")
    data = schema.model_validate(payload).model_dump()
    return set_setting(db, section, data, user.id)


@router.get("/ai/providers")
def ai_providers(_: User = Manage, db: Session = Depends(get_db)) -> list[dict[str, Any]]:
    return provider_statuses(db)


@router.post("/ai/test")
def test_ai(_: User = Manage, db: Session = Depends(get_db)) -> dict[str, Any]:
    provider, _settings = build_provider(db)
    try:
        reply = provider.complete([AIMessage(role="user", content="Reply with the single word: OK")])
    except AIProviderError as exc:
        raise AppError(502, exc.code, exc.message) from exc
    return {"ok": True, "provider": provider.label, "model": provider.model, "reply": reply.strip()[:200]}


@router.get("/integrations", response_model=list[IntegrationStatus])
def integrations(_: User = Depends(get_current_user), db: Session = Depends(get_db)) -> list[IntegrationStatus]:
    out: list[IntegrationStatus] = []

    active = next((p for p in provider_statuses(db) if p["active"]), None)
    if active and active["configured"]:
        out.append(IntegrationStatus(id="ai", label="AI model", state="configured", detail=f"{active['label']} · {active['model']}"))
    else:
        out.append(IntegrationStatus(id="ai", label="AI model", state="not_configured", detail="Select a configured provider"))

    out.append(
        IntegrationStatus(
            id="google",
            label="Google Sign-In",
            state="configured" if google_enabled() else "not_configured",
            detail="Client ID set" if google_enabled() else "GOOGLE_CLIENT_ID missing",
        )
    )

    smtp, smtp_source = email_settings.active_config(db)
    out.append(
        IntegrationStatus(
            id="email",
            label="Email (SMTP)",
            state="configured" if smtp.enabled else "not_configured",
            detail=(
                f"Sending from {smtp.from_address}" + (" (set in .env)" if smtp_source == "env" else "")
                if smtp.enabled
                else "Set it up in Settings → Email"
            ),
        )
    )

    conn = get_setting(db, "whatsapp_connection")
    if not wa.can_send():
        wa_state, wa_detail = "not_configured", "Access token and phone number ID missing"
    elif conn.get("last_error"):
        wa_state, wa_detail = "error", str(conn["last_error"])
    elif conn.get("verified"):
        wa_state, wa_detail = "connected", str(conn.get("display_phone_number") or "Verified")
    else:
        wa_state, wa_detail = "configured", "Not verified yet"
    out.append(IntegrationStatus(id="whatsapp", label="WhatsApp Cloud API", state=wa_state, detail=wa_detail))

    p = pipeline_status(db)
    if p.ready:
        voice_state, voice_detail = "configured", "Exotel and realtime AI voice ready"
    elif p.telephony:
        voice_state, voice_detail = "partial", "Exotel connected; AI voice needs GEMINI_API_KEY"
    elif p.voice_ai:
        voice_state, voice_detail = "partial", "Connect Exotel in Voice → Voice Settings"
    else:
        voice_state, voice_detail = "not_configured", "Exotel and AI voice not set up"
    out.append(IntegrationStatus(id="voice", label="Voice calls", state=voice_state, detail=voice_detail))

    total = db.scalar(select(func.count(OsConnection.id))) or 0
    healthy = db.scalar(select(func.count(OsConnection.id)).where(OsConnection.status == "healthy")) or 0
    out.append(
        IntegrationStatus(
            id="os",
            label="OS connections",
            state="configured" if total else "not_configured",
            detail=f"{healthy} of {total} healthy" if total else "No systems connected",
        )
    )
    return out
