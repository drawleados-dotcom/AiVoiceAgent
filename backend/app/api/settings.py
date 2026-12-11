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
from app.integrations.voice import pipeline_status
from app.models.os_manager import OsConnection
from app.models.user import User
from app.schemas.settings import SECTION_SCHEMAS, IntegrationStatus
from app.services.ai import AIMessage, AIProviderError, build_provider, provider_statuses
from app.services.settings_service import get_all, get_setting, set_setting

router = APIRouter(prefix="/settings", tags=["settings"])
Manage = Depends(require_permission(SETTINGS_MANAGE))


@router.get("")
def read_settings(_: User = Depends(get_current_user), db: Session = Depends(get_db)) -> dict[str, Any]:
    return get_all(db)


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

    out.append(
        IntegrationStatus(
            id="email",
            label="Email (SMTP)",
            state="configured" if settings.email_enabled else "not_configured",
            detail=f"Sending from {settings.smtp_from}" if settings.email_enabled else "SMTP_HOST and SMTP_FROM missing",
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

    p = pipeline_status()
    parts = [n for n, ok in (("STT", p.stt), ("TTS", p.tts), ("Telephony", p.telephony)) if ok]
    out.append(
        IntegrationStatus(
            id="voice",
            label="Voice pipeline",
            state="configured" if p.ready else ("partial" if parts else "not_configured"),
            detail=", ".join(parts) + " configured" if parts else "STT, TTS and telephony missing",
        )
    )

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
