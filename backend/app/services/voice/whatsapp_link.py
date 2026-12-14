"""Links voice calls and WhatsApp: the same customer by phone number, WhatsApp history as call
context, WhatsApp follow-ups after calls, call-back requests from WhatsApp, one activity timeline."""

import logging
from datetime import timedelta
from typing import Any

from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from app.database.base import utcnow
from app.integrations import whatsapp as wa
from app.models.voice import CallRecord, CallTranscript, VoiceAgent
from app.models.whatsapp import WaAutomationRule, WaContact, WaConversation, WaMessage, WaTemplate
from app.services.activity import log_activity
from app.services.voice.phone import dial_number, phone_key

log = logging.getLogger("aios.voice")

# Call-backs requested on WhatsApp: at most one per contact in this window, and a daily cap.
CALLBACK_COOLDOWN = timedelta(minutes=10)
CALLBACK_DAILY_LIMIT = 3


def find_contact(db: Session, number: str) -> WaContact | None:
    key = phone_key(number)
    if len(key) < 7:
        return None
    return db.scalar(select(WaContact).where(WaContact.wa_id.like(f"%{key}")).order_by(WaContact.id).limit(1))


def contact_index(db: Session) -> dict[str, tuple[str, int | None]]:
    """phone key -> (contact name, conversation id), for labelling call lists."""
    out: dict[str, tuple[str, int | None]] = {}
    rows = db.execute(
        select(WaContact.wa_id, WaContact.name, WaConversation.id).outerjoin(WaConversation, WaConversation.contact_id == WaContact.id)
    )
    for wa_id, name, conv_id in rows:
        out.setdefault(phone_key(wa_id), (name or "", conv_id))
    return out


def calls_for_number(db: Session, number: str, limit: int = 20) -> list[CallRecord]:
    key = phone_key(number)
    if len(key) < 7:
        return []
    return list(
        db.scalars(
            select(CallRecord)
            .where(
                or_(
                    (CallRecord.direction == "outbound") & CallRecord.to_number.like(f"%{key}"),
                    (CallRecord.direction == "inbound") & CallRecord.from_number.like(f"%{key}"),
                )
            )
            .order_by(CallRecord.id.desc())
            .limit(limit)
        ).unique()
    )


def recent_messages(db: Session, contact: WaContact, limit: int = 8) -> list[tuple[str, str]]:
    conv = contact.conversation
    if conv is None:
        return []
    rows = list(
        db.scalars(
            select(WaMessage)
            .where(WaMessage.conversation_id == conv.id, WaMessage.status != "failed")
            .order_by(WaMessage.id.desc())
            .limit(limit)
        )
    )[::-1]
    return [("Customer" if m.direction == "inbound" else "Business", m.body[:300]) for m in rows if m.body]


def _followup_text(db: Session, call: CallRecord, transcript: list[CallTranscript]) -> str | None:
    from app.services.ai import AIMessage, AIProviderError, build_provider

    language = "Tamil" if call.agent and call.agent.language == "ta" else "English"
    lines = "\n".join(f"{'Agent' if t.speaker == 'agent' else 'Customer'}: {t.text}" for t in transcript)
    system = (
        "You write the WhatsApp message a business sends to a customer right after a phone call with them. "
        f"Write in {language}, in 2 to 4 short friendly sentences, plain text, no markdown, no emojis. "
        "Thank them for their time and recap what was agreed or the next step. Do not invent details, prices or dates."
    )
    try:
        provider, _ = build_provider(db)
        text = provider.complete([AIMessage(role="user", content=f"Call transcript:\n{lines[:20_000]}")], system).strip()
    except AIProviderError as exc:
        log.warning("Follow-up text failed for call %s: %s", call.id, exc.message)
        return None
    return text[:1500] or None


def _missed_text(call: CallRecord) -> str:
    who = call.agent.name if call.agent else "our team"
    return f"Hi, this is {who}. We just tried to call you. Reply here or call us back when it suits you."


def send_followup(db: Session, call: CallRecord, voice_settings: dict[str, Any], transcript: list[CallTranscript]) -> tuple[str, str]:
    """WhatsApp message after a call. Returns (status, detail)."""
    from app.services.whatsapp_service import get_or_create_conversation, send_outbound, within_window

    missed = call.status in ("failed", "busy", "no_answer") and call.direction == "outbound"
    if missed:
        enabled, template_id = voice_settings.get("wa_followup_missed"), voice_settings.get("wa_missed_template_id")
    elif call.status == "completed" and transcript:
        enabled, template_id = voice_settings.get("wa_followup_completed"), voice_settings.get("wa_completed_template_id")
    else:
        return "skipped", "Nothing to follow up."
    if not enabled:
        return "skipped", "WhatsApp follow-up is off in Voice Settings."
    if not wa.can_send():
        return "skipped", "WhatsApp is not connected."
    try:
        wa_id = dial_number(call.to_number if call.direction == "outbound" else call.from_number, str(voice_settings.get("default_country_code") or "91"))[1:]
    except ValueError:
        return "skipped", "The customer's number is unknown."

    contact = find_contact(db, wa_id)
    if contact is None:
        contact = WaContact(wa_id=wa_id, name="")
        db.add(contact)
        db.flush()
        log_activity(db, "whatsapp", "contact_created", f"New contact {wa_id} (from a voice call)", entity_type="wa_contact", entity_id=contact.id)
    conv = get_or_create_conversation(db, contact)
    db.commit()

    if within_window(conv):
        text = _missed_text(call) if missed else _followup_text(db, call, transcript)
        if text:
            msg = send_outbound(db, conv, text, automated=True)
            if msg.status == "failed":
                return "failed", msg.error or "WhatsApp did not accept the message."
            return "sent", "Message sent on WhatsApp."
    template = db.get(WaTemplate, int(template_id)) if template_id else None
    if template is not None and template.status == "approved":
        msg = send_outbound(db, conv, template.body, automated=True, template=(template.name, template.language))
        if msg.status == "failed":
            return "failed", msg.error or "WhatsApp did not accept the template."
        return "sent", f"Template “{template.name}” sent on WhatsApp."
    if within_window(conv):
        return "failed", "The AI could not write the message and no approved template is set."
    return "skipped", "Outside WhatsApp's 24-hour window and no approved template is set."


def log_on_conversation(db: Session, call: CallRecord) -> None:
    """Put the call on the WhatsApp conversation's activity timeline."""
    contact = find_contact(db, call.to_number if call.direction == "outbound" else call.from_number)
    if contact is None or contact.conversation is None:
        return
    kind = "Incoming" if call.direction == "inbound" else "Outgoing"
    mins, secs = divmod(call.duration_seconds or 0, 60)
    text = f"{kind} voice call · {call.status.replace('_', ' ')}"
    if call.duration_seconds:
        text += f" · {mins}:{secs:02d}"
    if call.agent:
        text += f" · {call.agent.name}"
    if call.followup_status == "sent":
        text += " · follow-up sent"
    log_activity(db, "whatsapp", "voice_call", text, entity_type="wa_conversation", entity_id=contact.conversation.id)


def request_callback(db: Session, conv: WaConversation, rule: WaAutomationRule) -> None:
    """Automation rule "Call the customer": the rule's voice agent phones the contact."""
    from app.services.voice.calls import CallError, place_outbound_call, recent_calls_to

    agent = db.get(VoiceAgent, rule.call_agent_id) if rule.call_agent_id else None
    number = "+" + conv.contact.wa_id
    if agent is None:
        log_activity(db, "whatsapp", "callback_failed", f"Rule “{rule.name}”: no voice agent is set to call back", entity_type="wa_conversation", entity_id=conv.id, commit=True)
        return
    now = utcnow()
    if recent_calls_to(db, number, now - CALLBACK_COOLDOWN):
        log_activity(db, "whatsapp", "callback_skipped", "Call-back skipped: this contact was called in the last 10 minutes", entity_type="wa_conversation", entity_id=conv.id, commit=True)
        return
    if recent_calls_to(db, number, now - timedelta(days=1)) >= CALLBACK_DAILY_LIMIT:
        log_activity(db, "whatsapp", "callback_skipped", f"Call-back skipped: {CALLBACK_DAILY_LIMIT} calls to this contact today already", entity_type="wa_conversation", entity_id=conv.id, commit=True)
        return
    try:
        place_outbound_call(db, agent, number, user_id=None)
    except CallError as exc:
        log_activity(db, "whatsapp", "callback_failed", f"Call-back failed: {exc.message}", entity_type="wa_conversation", entity_id=conv.id, commit=True)
        return
    log_activity(db, "whatsapp", "callback_placed", f"Rule “{rule.name}”: “{agent.name}” is calling the contact", entity_type="wa_conversation", entity_id=conv.id, commit=True)
