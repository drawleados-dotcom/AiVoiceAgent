import json

from fastapi import APIRouter, BackgroundTasks, Depends, Query, Request, Response
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import PlainTextResponse
from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from app.auth.deps import require_permission
from app.auth.permissions import WHATSAPP_MANAGE
from app.core.config import settings
from app.core.errors import AppError, not_found
from app.database.base import utcnow
from app.database.session import SessionLocal, get_db
from app.integrations import whatsapp as wa
from app.models.system import ActivityLog
from app.models.user import User
from app.models.voice import CallTranscript, VoiceAgent
from app.models.whatsapp import WaAutomationRule, WaContact, WaConversation, WaMessage, WaTemplate
from app.schemas.voice import CallOut
from app.schemas.whatsapp import (
    ActivityOut,
    WaContactIn,
    WaContactOut,
    WaConversationDetail,
    WaConversationOut,
    WaConversationUpdate,
    WaMessageOut,
    WaRuleIn,
    WaRuleOut,
    WaSendRequest,
    WaStatusOut,
    WaTemplateIn,
    WaTemplateOut,
)
from app.services.activity import log_activity
from app.services.settings_service import get_setting, set_setting
from app.services.voice.whatsapp_link import calls_for_number
from app.services.whatsapp_service import (
    get_or_create_conversation,
    process_webhook,
    run_automation,
    send_outbound,
    within_window,
)

router = APIRouter(prefix="/whatsapp", tags=["whatsapp"])
Manage = Depends(require_permission(WHATSAPP_MANAGE))


def _contact_out(c: WaContact) -> WaContactOut:
    out = WaContactOut.model_validate(c)
    out.conversation_id = c.conversation.id if c.conversation else None
    return out


def _conv_out(db: Session, c: WaConversation) -> WaConversationOut:
    assignee = db.get(User, c.assigned_user_id) if c.assigned_user_id else None
    return WaConversationOut(
        id=c.id,
        contact=_contact_out(c.contact),
        status=c.status,
        assigned_user_id=c.assigned_user_id,
        assigned_user_name=assignee.name if assignee else None,
        ai_reply_enabled=c.ai_reply_enabled,
        unread_count=c.unread_count,
        last_message_at=c.last_message_at,
        last_message_preview=c.last_message_preview,
        within_service_window=within_window(c),
    )


# ---------- Connection status ----------


def _status(db: Session) -> WaStatusOut:
    conn = get_setting(db, "whatsapp_connection")
    if not wa.can_send():
        state = "not_configured"
    elif conn.get("last_error"):
        state = "error"
    elif conn.get("verified"):
        state = "connected"
    else:
        state = "unverified"
    return WaStatusOut(
        state=state,
        config=wa.config_status(),
        can_send=wa.can_send(),
        can_receive=wa.can_receive(),
        verified_at=conn.get("verified_at"),
        display_phone_number=conn.get("display_phone_number"),
        verified_name=conn.get("verified_name"),
        last_error=conn.get("last_error"),
        webhook_url=f"{settings.public_api_url.rstrip('/')}/api/whatsapp/webhook",
        api_version=settings.whatsapp_api_version,
    )


@router.get("/status", response_model=WaStatusOut)
def status(_: User = Manage, db: Session = Depends(get_db)) -> WaStatusOut:
    return _status(db)


@router.post("/status/verify", response_model=WaStatusOut)
def verify(user: User = Manage, db: Session = Depends(get_db)) -> WaStatusOut:
    if not wa.can_send():
        raise AppError(503, "whatsapp_not_configured", "Set WHATSAPP_ACCESS_TOKEN and WHATSAPP_PHONE_NUMBER_ID on the server.")
    try:
        info = wa.verify_connection()
        set_setting(
            db,
            "whatsapp_connection",
            {
                "verified": True,
                "verified_at": utcnow().isoformat(),
                "display_phone_number": info.get("display_phone_number"),
                "verified_name": info.get("verified_name"),
                "last_error": None,
            },
            user.id,
        )
        log_activity(db, "whatsapp", "connection_verified", "WhatsApp connection verified", user_id=user.id, commit=True)
    except wa.WhatsAppError as exc:
        set_setting(db, "whatsapp_connection", {"verified": False, "last_error": exc.message}, user.id)
        log_activity(db, "whatsapp", "connection_failed", f"Verification failed: {exc.message}", user_id=user.id, commit=True)
    return _status(db)


# ---------- Conversations ----------


@router.get("/conversations", response_model=list[WaConversationOut])
def list_conversations(
    q: str | None = Query(default=None, max_length=100),
    status: str | None = Query(default=None, pattern="^(open|closed)$"),
    assigned: str | None = Query(default=None, pattern="^(me|unassigned)$"),
    user: User = Manage,
    db: Session = Depends(get_db),
) -> list[WaConversationOut]:
    query = select(WaConversation).join(WaContact)
    if q:
        like = f"%{q.strip()}%"
        query = query.where(or_(WaContact.name.ilike(like), WaContact.wa_id.ilike(like), WaConversation.last_message_preview.ilike(like)))
    if status:
        query = query.where(WaConversation.status == status)
    if assigned == "me":
        query = query.where(WaConversation.assigned_user_id == user.id)
    elif assigned == "unassigned":
        query = query.where(WaConversation.assigned_user_id.is_(None))
    rows = db.scalars(query.order_by(WaConversation.last_message_at.desc().nulls_last()).limit(300))
    return [_conv_out(db, c) for c in rows]


@router.get("/conversations/{conversation_id}", response_model=WaConversationDetail)
def get_conversation(conversation_id: int, _: User = Manage, db: Session = Depends(get_db)) -> WaConversationDetail:
    conv = db.get(WaConversation, conversation_id)
    if conv is None:
        raise not_found("Conversation")
    if conv.unread_count:
        conv.unread_count = 0
        db.commit()
    messages = list(
        db.scalars(select(WaMessage).where(WaMessage.conversation_id == conv.id).order_by(WaMessage.id.desc()).limit(300))
    )[::-1]
    return WaConversationDetail(**_conv_out(db, conv).model_dump(), messages=[WaMessageOut.model_validate(m) for m in messages])


@router.patch("/conversations/{conversation_id}", response_model=WaConversationOut)
def update_conversation(
    conversation_id: int, payload: WaConversationUpdate, user: User = Manage, db: Session = Depends(get_db)
) -> WaConversationOut:
    conv = db.get(WaConversation, conversation_id)
    if conv is None:
        raise not_found("Conversation")
    who = conv.contact.name or f"+{conv.contact.wa_id}"
    fields = payload.model_fields_set
    if "status" in fields and payload.status and payload.status != conv.status:
        conv.status = payload.status
        log_activity(db, "whatsapp", f"conversation_{payload.status}", f"Conversation with {who} marked {payload.status}", user_id=user.id, entity_type="wa_conversation", entity_id=conv.id)
    if "assigned_user_id" in fields and payload.assigned_user_id != conv.assigned_user_id:
        assignee = db.get(User, payload.assigned_user_id) if payload.assigned_user_id else None
        if payload.assigned_user_id and assignee is None:
            raise not_found("User")
        conv.assigned_user_id = payload.assigned_user_id
        log_activity(db, "whatsapp", "conversation_assigned", f"Conversation with {who} assigned to {assignee.name if assignee else 'nobody'}", user_id=user.id, entity_type="wa_conversation", entity_id=conv.id)
    if "ai_reply_enabled" in fields and payload.ai_reply_enabled is not None:
        conv.ai_reply_enabled = payload.ai_reply_enabled
        log_activity(db, "whatsapp", "ai_toggle", f"AI replies {'enabled' if payload.ai_reply_enabled else 'disabled'} for {who}", user_id=user.id, entity_type="wa_conversation", entity_id=conv.id)
    db.commit()
    return _conv_out(db, conv)


@router.get("/conversations/{conversation_id}/activity", response_model=list[ActivityOut])
def conversation_activity(conversation_id: int, _: User = Manage, db: Session = Depends(get_db)) -> list[ActivityLog]:
    return list(
        db.scalars(
            select(ActivityLog)
            .where(ActivityLog.module == "whatsapp", ActivityLog.entity_type == "wa_conversation", ActivityLog.entity_id == conversation_id)
            .order_by(ActivityLog.id.desc())
            .limit(50)
        )
    )


@router.get("/conversations/{conversation_id}/calls", response_model=list[CallOut])
def conversation_calls(conversation_id: int, _: User = Manage, db: Session = Depends(get_db)) -> list[CallOut]:
    """Voice calls with this contact, matched by phone number."""
    conv = db.get(WaConversation, conversation_id)
    if conv is None:
        raise not_found("Conversation")
    rows = calls_for_number(db, conv.contact.wa_id)
    with_transcript = set(db.scalars(select(CallTranscript.call_id).where(CallTranscript.call_id.in_([c.id for c in rows] or [-1])).distinct()))
    out = []
    for c in rows:
        item = CallOut.model_validate(c)
        item.agent_name = c.agent.name if c.agent else None
        item.has_transcript = c.id in with_transcript
        item.contact_name = conv.contact.name or None
        item.conversation_id = conv.id
        out.append(item)
    return out


@router.post("/messages", response_model=WaMessageOut, status_code=201)
def send_message(payload: WaSendRequest, user: User = Manage, db: Session = Depends(get_db)) -> WaMessage:
    if not wa.can_send():
        raise AppError(503, "whatsapp_not_configured", "WhatsApp is not configured on the server.")
    if payload.conversation_id:
        conv = db.get(WaConversation, payload.conversation_id)
        if conv is None:
            raise not_found("Conversation")
    elif payload.contact_id:
        contact = db.get(WaContact, payload.contact_id)
        if contact is None:
            raise not_found("Contact")
        conv = get_or_create_conversation(db, contact)
    else:
        raise AppError(400, "missing_target", "conversation_id or contact_id is required.")

    if payload.template_id:
        tpl = db.get(WaTemplate, payload.template_id)
        if tpl is None:
            raise not_found("Template")
        if tpl.status != "approved":
            raise AppError(400, "template_not_approved", "Only templates approved on your WhatsApp Business Account can be sent.")
        return send_outbound(db, conv, tpl.body, user_id=user.id, template=(tpl.name, tpl.language))

    body = payload.body.strip()
    if not body:
        raise AppError(400, "empty_message", "Message cannot be empty.")
    if not within_window(conv):
        raise AppError(400, "outside_service_window", "More than 24 hours since the customer's last message. Send an approved template instead.")
    return send_outbound(db, conv, body, user_id=user.id)


# ---------- Contacts ----------


@router.get("/contacts", response_model=list[WaContactOut])
def list_contacts(q: str | None = Query(default=None, max_length=100), _: User = Manage, db: Session = Depends(get_db)) -> list[WaContactOut]:
    query = select(WaContact)
    if q:
        like = f"%{q.strip()}%"
        query = query.where(or_(WaContact.name.ilike(like), WaContact.wa_id.ilike(like)))
    return [_contact_out(c) for c in db.scalars(query.order_by(WaContact.name, WaContact.id).limit(1000))]


@router.post("/contacts", response_model=WaContactOut, status_code=201)
def create_contact(payload: WaContactIn, user: User = Manage, db: Session = Depends(get_db)) -> WaContactOut:
    if db.scalar(select(WaContact.id).where(WaContact.wa_id == payload.wa_id)):
        raise AppError(409, "contact_exists", "A contact with this number already exists.")
    contact = WaContact(**payload.model_dump())
    db.add(contact)
    db.flush()
    get_or_create_conversation(db, contact)
    log_activity(db, "whatsapp", "contact_created", f"Added contact {contact.name or contact.wa_id}", user_id=user.id, entity_type="wa_contact", entity_id=contact.id)
    db.commit()
    db.refresh(contact)
    return _contact_out(contact)


@router.put("/contacts/{contact_id}", response_model=WaContactOut)
def update_contact(contact_id: int, payload: WaContactIn, user: User = Manage, db: Session = Depends(get_db)) -> WaContactOut:
    contact = db.get(WaContact, contact_id)
    if contact is None:
        raise not_found("Contact")
    if payload.wa_id != contact.wa_id and db.scalar(select(WaContact.id).where(WaContact.wa_id == payload.wa_id)):
        raise AppError(409, "contact_exists", "A contact with this number already exists.")
    for k, v in payload.model_dump().items():
        setattr(contact, k, v)
    db.commit()
    return _contact_out(contact)


@router.delete("/contacts/{contact_id}", status_code=204)
def delete_contact(contact_id: int, user: User = Manage, db: Session = Depends(get_db)) -> Response:
    contact = db.get(WaContact, contact_id)
    if contact is None:
        raise not_found("Contact")
    log_activity(db, "whatsapp", "contact_deleted", f"Deleted contact {contact.name or contact.wa_id}", user_id=user.id)
    db.delete(contact)
    db.commit()
    return Response(status_code=204)


# ---------- Templates ----------


@router.get("/templates", response_model=list[WaTemplateOut])
def list_templates(_: User = Manage, db: Session = Depends(get_db)) -> list[WaTemplate]:
    return list(db.scalars(select(WaTemplate).order_by(WaTemplate.name)))


@router.post("/templates", response_model=WaTemplateOut, status_code=201)
def create_template(payload: WaTemplateIn, _: User = Manage, db: Session = Depends(get_db)) -> WaTemplate:
    tpl = WaTemplate(**payload.model_dump())
    db.add(tpl)
    db.commit()
    db.refresh(tpl)
    return tpl


@router.put("/templates/{template_id}", response_model=WaTemplateOut)
def update_template(template_id: int, payload: WaTemplateIn, _: User = Manage, db: Session = Depends(get_db)) -> WaTemplate:
    tpl = db.get(WaTemplate, template_id)
    if tpl is None:
        raise not_found("Template")
    for k, v in payload.model_dump().items():
        setattr(tpl, k, v)
    db.commit()
    return tpl


@router.delete("/templates/{template_id}", status_code=204)
def delete_template(template_id: int, _: User = Manage, db: Session = Depends(get_db)) -> Response:
    tpl = db.get(WaTemplate, template_id)
    if tpl is None:
        raise not_found("Template")
    db.delete(tpl)
    db.commit()
    return Response(status_code=204)


# ---------- Automation rules ----------


@router.get("/rules", response_model=list[WaRuleOut])
def list_rules(_: User = Manage, db: Session = Depends(get_db)) -> list[WaAutomationRule]:
    return list(db.scalars(select(WaAutomationRule).order_by(WaAutomationRule.priority, WaAutomationRule.id)))


def _validate_rule(db: Session, payload: WaRuleIn) -> None:
    if payload.trigger_type == "keyword" and not payload.keywords:
        raise AppError(400, "keywords_required", "Add at least one keyword.")
    if payload.response_type == "text" and not payload.response_text.strip():
        raise AppError(400, "response_required", "Reply text is required.")
    if payload.response_type == "call":
        agent = db.get(VoiceAgent, payload.call_agent_id) if payload.call_agent_id else None
        if agent is None:
            raise AppError(400, "agent_required", "Choose the voice agent that calls the customer.")
    else:
        payload.call_agent_id = None


@router.post("/rules", response_model=WaRuleOut, status_code=201)
def create_rule(payload: WaRuleIn, user: User = Manage, db: Session = Depends(get_db)) -> WaAutomationRule:
    _validate_rule(db, payload)
    rule = WaAutomationRule(**payload.model_dump())
    db.add(rule)
    log_activity(db, "whatsapp", "rule_created", f"Created automation rule “{rule.name}”", user_id=user.id)
    db.commit()
    db.refresh(rule)
    return rule


@router.put("/rules/{rule_id}", response_model=WaRuleOut)
def update_rule(rule_id: int, payload: WaRuleIn, _: User = Manage, db: Session = Depends(get_db)) -> WaAutomationRule:
    _validate_rule(db, payload)
    rule = db.get(WaAutomationRule, rule_id)
    if rule is None:
        raise not_found("Rule")
    for k, v in payload.model_dump().items():
        setattr(rule, k, v)
    db.commit()
    return rule


@router.delete("/rules/{rule_id}", status_code=204)
def delete_rule(rule_id: int, user: User = Manage, db: Session = Depends(get_db)) -> Response:
    rule = db.get(WaAutomationRule, rule_id)
    if rule is None:
        raise not_found("Rule")
    log_activity(db, "whatsapp", "rule_deleted", f"Deleted automation rule “{rule.name}”", user_id=user.id)
    db.delete(rule)
    db.commit()
    return Response(status_code=204)


@router.get("/activity", response_model=list[ActivityOut])
def activity(_: User = Manage, db: Session = Depends(get_db)) -> list[ActivityLog]:
    return list(db.scalars(select(ActivityLog).where(ActivityLog.module == "whatsapp").order_by(ActivityLog.id.desc()).limit(200)))


# ---------- Meta webhook (public, signature-verified) ----------


@router.get("/webhook", include_in_schema=False)
def webhook_verify(
    mode: str = Query(default="", alias="hub.mode"),
    token: str = Query(default="", alias="hub.verify_token"),
    challenge: str = Query(default="", alias="hub.challenge"),
) -> PlainTextResponse:
    if mode == "subscribe" and settings.whatsapp_verify_token and token == settings.whatsapp_verify_token:
        return PlainTextResponse(challenge)
    raise AppError(403, "webhook_verification_failed", "Webhook verification failed.")


def _process(payload: dict) -> list[int]:
    with SessionLocal() as db:
        return process_webhook(db, payload)


@router.post("/webhook", include_in_schema=False)
async def webhook_receive(request: Request, background: BackgroundTasks) -> dict:
    if not wa.can_receive():
        raise AppError(503, "whatsapp_not_configured", "Webhook is not configured.")
    raw = await request.body()
    if not wa.verify_signature(raw, request.headers.get("x-hub-signature-256")):
        raise AppError(403, "invalid_signature", "Invalid webhook signature.")
    try:
        payload = json.loads(raw)
    except ValueError as exc:
        raise AppError(400, "invalid_payload", "Invalid JSON payload.") from exc
    for message_id in await run_in_threadpool(_process, payload):
        background.add_task(run_automation, message_id)
    return {"ok": True}
