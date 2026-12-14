import logging
from datetime import datetime, timedelta, timezone
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.auth.permissions import WHATSAPP_MANAGE
from app.database.base import utcnow
from app.database.session import SessionLocal
from app.integrations import whatsapp as wa
from app.models.whatsapp import WaAutomationRule, WaContact, WaConversation, WaMessage
from app.services.activity import log_activity, notify
from app.services.ai import AIMessage, AIProviderError, build_provider
from app.services.settings_service import get_setting

log = logging.getLogger("aios.whatsapp")

SERVICE_WINDOW = timedelta(hours=24)
_STATUS_RANK = {"sending": 0, "sent": 1, "delivered": 2, "read": 3}

AI_BASE_PROMPT = (
    "You reply to customers on WhatsApp on behalf of the business. "
    "Be concise, polite and accurate. If you do not know something, say a team member will follow up."
)


def within_window(conv: WaConversation) -> bool:
    return bool(conv.last_inbound_at and utcnow() - conv.last_inbound_at < SERVICE_WINDOW)


def get_or_create_conversation(db: Session, contact: WaContact) -> WaConversation:
    conv = db.scalar(select(WaConversation).where(WaConversation.contact_id == contact.id))
    if conv is None:
        conv = WaConversation(contact_id=contact.id, status="open")
        db.add(conv)
        db.flush()
    return conv


def _touch(conv: WaConversation, body: str, at: datetime) -> None:
    conv.last_message_at = at
    conv.last_message_preview = body.replace("\n", " ")[:200]


def send_outbound(
    db: Session,
    conv: WaConversation,
    body: str,
    *,
    user_id: int | None = None,
    automated: bool = False,
    template: tuple[str, str] | None = None,
) -> WaMessage:
    """Persist, then send through the Cloud API. Failures are stored on the message."""
    msg = WaMessage(
        conversation_id=conv.id,
        direction="outbound",
        msg_type="template" if template else "text",
        body=body,
        status="sending",
        sent_by_user_id=user_id,
        is_automated=automated,
    )
    db.add(msg)
    _touch(conv, body, utcnow())
    db.commit()
    try:
        if template:
            wamid = wa.send_template(conv.contact.wa_id, template[0], template[1])
        else:
            wamid = wa.send_text(conv.contact.wa_id, body)
        msg.wa_message_id = wamid
        msg.status = "sent"
    except wa.WhatsAppError as exc:
        msg.status = "failed"
        msg.error = exc.message
    msg.status_updated_at = utcnow()
    db.commit()
    return msg


def _message_text(m: dict[str, Any]) -> str:
    t = m.get("type", "")
    if t == "text":
        return (m.get("text") or {}).get("body", "")
    if t == "button":
        return (m.get("button") or {}).get("text", "")
    if t == "interactive":
        inter = m.get("interactive") or {}
        reply = inter.get("button_reply") or inter.get("list_reply") or {}
        return reply.get("title", "[interactive]")
    media = m.get(t) if isinstance(m.get(t), dict) else {}
    caption = media.get("caption") if media else None
    return f"[{t}] {caption}" if caption else f"[{t}]"


def process_webhook(db: Session, payload: dict[str, Any]) -> list[int]:
    """Store incoming messages and delivery statuses. Returns new inbound message ids."""
    new_ids: list[int] = []
    if payload.get("object") != "whatsapp_business_account":
        return new_ids
    for entry in payload.get("entry") or []:
        for change in entry.get("changes") or []:
            value = change.get("value") or {}
            names = {
                c.get("wa_id"): (c.get("profile") or {}).get("name", "") for c in value.get("contacts") or []
            }
            for m in value.get("messages") or []:
                wamid = m.get("id")
                sender = str(m.get("from") or "")
                if not wamid or not sender or db.scalar(select(WaMessage.id).where(WaMessage.wa_message_id == wamid)):
                    continue
                contact = db.scalar(select(WaContact).where(WaContact.wa_id == sender))
                if contact is None:
                    contact = WaContact(wa_id=sender, name=names.get(sender) or "")
                    db.add(contact)
                    db.flush()
                    log_activity(db, "whatsapp", "contact_created", f"New contact {contact.name or sender}", entity_type="wa_contact", entity_id=contact.id)
                elif not contact.name and names.get(sender):
                    contact.name = names[sender]
                conv = get_or_create_conversation(db, contact)
                try:
                    at = datetime.fromtimestamp(int(m.get("timestamp")), tz=timezone.utc)
                except (TypeError, ValueError):
                    at = utcnow()
                body = _message_text(m)
                msg = WaMessage(
                    conversation_id=conv.id,
                    direction="inbound",
                    msg_type=m.get("type", "text")[:20],
                    body=body,
                    wa_message_id=wamid,
                    status="received",
                    created_at=at,
                )
                db.add(msg)
                if conv.status == "closed":
                    conv.status = "open"
                    log_activity(db, "whatsapp", "conversation_reopened", f"Conversation with {contact.name or sender} reopened", entity_type="wa_conversation", entity_id=conv.id)
                if conv.unread_count == 0:
                    notify(
                        db,
                        pref_key="whatsapp_messages",
                        type="whatsapp_message",
                        title=f"WhatsApp: {contact.name or '+' + sender}",
                        body=body[:200],
                        link=f"/whatsapp/inbox/{conv.id}",
                        permission=WHATSAPP_MANAGE,
                        user_ids=[conv.assigned_user_id] if conv.assigned_user_id else None,
                    )
                conv.unread_count += 1
                conv.last_inbound_at = at
                _touch(conv, body, at)
                db.flush()
                new_ids.append(msg.id)

            for s in value.get("statuses") or []:
                msg = db.scalar(select(WaMessage).where(WaMessage.wa_message_id == s.get("id")))
                if msg is None:
                    continue
                new_status = s.get("status", "")
                if new_status == "failed":
                    msg.status = "failed"
                    errors = s.get("errors") or [{}]
                    msg.error = errors[0].get("title") or errors[0].get("message") or "Delivery failed"
                elif _STATUS_RANK.get(new_status, -1) > _STATUS_RANK.get(msg.status, -1):
                    msg.status = new_status
                msg.status_updated_at = utcnow()
    db.commit()
    return new_ids


def _matches(rule: WaAutomationRule, text: str, is_first: bool) -> bool:
    if rule.trigger_type == "any":
        return True
    if rule.trigger_type == "first_message":
        return is_first
    t = text.strip().lower()
    for kw in rule.keywords or []:
        k = kw.lower()
        if (rule.match_type == "exact" and t == k) or (rule.match_type == "starts_with" and t.startswith(k)) or (
            rule.match_type == "contains" and k in t
        ):
            return True
    return False


def _ai_reply(db: Session, conv: WaConversation, instructions: str) -> str:
    provider, _ = build_provider(db)
    rows = list(
        db.scalars(
            select(WaMessage)
            .where(WaMessage.conversation_id == conv.id, WaMessage.status != "failed")
            .order_by(WaMessage.id.desc())
            .limit(12)
        )
    )[::-1]
    history = [AIMessage(role="user" if r.direction == "inbound" else "assistant", content=r.body) for r in rows if r.body]
    while history and history[0].role != "user":
        history.pop(0)
    system = AI_BASE_PROMPT + (f"\n\nBusiness instructions:\n{instructions}" if instructions.strip() else "")
    return provider.complete(history, system).strip()


def run_automation(message_id: int) -> None:
    """Background task: apply automation rules / AI replies to one inbound message."""
    with SessionLocal() as db:
        msg = db.get(WaMessage, message_id)
        if msg is None or msg.direction != "inbound" or not wa.can_send():
            return
        conv = db.get(WaConversation, msg.conversation_id)
        if conv is None or conv.status == "closed":
            return
        cfg = get_setting(db, "whatsapp")
        inbound_count = db.scalar(
            select(func.count(WaMessage.id)).where(WaMessage.conversation_id == conv.id, WaMessage.direction == "inbound")
        )
        rules = db.scalars(
            select(WaAutomationRule).where(WaAutomationRule.is_active.is_(True)).order_by(WaAutomationRule.priority, WaAutomationRule.id)
        )
        rule = next((r for r in rules if _matches(r, msg.body, inbound_count == 1)), None)
        try:
            if rule is not None and rule.response_type == "text" and rule.response_text.strip():
                send_outbound(db, conv, rule.response_text, automated=True)
                log_activity(db, "whatsapp", "rule_reply", f"Rule “{rule.name}” replied", entity_type="wa_conversation", entity_id=conv.id, commit=True)
            elif rule is not None and rule.response_type == "call":
                from app.services.voice.whatsapp_link import request_callback

                if rule.response_text.strip():
                    send_outbound(db, conv, rule.response_text, automated=True)
                request_callback(db, conv, rule)
            elif (rule is not None and rule.response_type == "ai") or (
                rule is None and cfg.get("ai_reply_enabled") and conv.ai_reply_enabled
            ):
                instructions = str(cfg.get("ai_instructions") or "")
                if rule is not None and rule.response_text.strip():
                    instructions += "\n" + rule.response_text
                reply = _ai_reply(db, conv, instructions)
                if reply:
                    send_outbound(db, conv, reply, automated=True)
                    log_activity(db, "whatsapp", "ai_reply", "AI replied", entity_type="wa_conversation", entity_id=conv.id, commit=True)
        except AIProviderError as exc:
            log_activity(db, "whatsapp", "ai_reply_failed", f"AI reply failed: {exc.message}", entity_type="wa_conversation", entity_id=conv.id, commit=True)
        except Exception:  # noqa: BLE001 - background task must never crash the worker
            log.exception("WhatsApp automation failed for message %s", message_id)
