"""Call records: placing outgoing calls through Exotel, attaching Exotel streams to calls,
Exotel status callbacks, and the work done after a call (summary, WhatsApp follow-up)."""

import logging
from dataclasses import dataclass, field
from datetime import date, datetime, time, timedelta
from typing import Any
from zoneinfo import ZoneInfo

from sqlalchemy import ColumnElement, and_, delete, func, or_, select, true, update
from sqlalchemy.orm import Session

from app.database.base import utcnow
from app.database.session import SessionLocal
from app.integrations import exotel
from app.integrations.voice import live_available
from app.models.voice import CallRecord, CallTranscript, VoiceAgent
from app.services import telephony_settings
from app.services.activity import log_activity, notify
from app.services.settings_service import get_setting
from app.services.voice.phone import dial_number, normalize_or_raw, phone_key

log = logging.getLogger("aios.voice")

FINAL = {"completed", "failed", "busy", "no_answer"}
MISSED = {"failed", "busy", "no_answer"}
LIVE = ("queued", "ringing", "in_progress")
EXOTEL_STATUS = {
    "completed": "completed",
    "failed": "failed",
    "busy": "busy",
    "no-answer": "no_answer",
    "canceled": "no_answer",
    "cancelled": "no_answer",
    "ringing": "ringing",
    "in-progress": "in_progress",
    "answered": "in_progress",
}


class CallError(Exception):
    def __init__(self, status: int, code: str, message: str):
        super().__init__(message)
        self.status = status
        self.code = code
        self.message = message


@dataclass
class AgentSnapshot:
    id: int
    name: str
    instructions: str
    greeting: str
    language: str
    voice: str
    voice_id: str | None


@dataclass
class StreamContext:
    call_id: int
    direction: str  # inbound | outbound
    customer_number: str
    agent: AgentSnapshot
    contact_name: str = ""
    whatsapp_history: list[tuple[str, str]] = field(default_factory=list)  # (Customer|Business, text)
    local_time: str = ""
    max_call_seconds: int = 600
    silence_timeout: int = 8


def customer_number(call: CallRecord) -> str:
    return call.to_number if call.direction == "outbound" else call.from_number


def _app_timezone(db: Session) -> ZoneInfo:
    try:
        return ZoneInfo(str(get_setting(db, "application").get("timezone") or "Asia/Kolkata"))
    except Exception:  # noqa: BLE001 - unknown zone name
        return ZoneInfo("Asia/Kolkata")


def _snapshot(agent: VoiceAgent) -> AgentSnapshot:
    return AgentSnapshot(
        id=agent.id,
        name=agent.name,
        instructions=agent.instructions or "",
        greeting=agent.greeting or "",
        language=agent.language or "en",
        voice=agent.voice or "female",
        voice_id=(agent.voice_id or "").strip() or None,
    )


# ---------- Outgoing calls ----------


def place_outbound_call(db: Session, agent: VoiceAgent, to_number: str, *, user_id: int | None) -> CallRecord:
    cfg, _ = telephony_settings.active_config(db)
    if not cfg.enabled:
        raise CallError(503, "telephony_not_configured", "Connect Exotel in Voice → Voice Settings first.")
    if not live_available():
        raise CallError(503, "voice_ai_not_configured", "The AI voice is not set up on the server (GEMINI_API_KEY).")
    if not agent.is_active or not agent.outbound_enabled:
        raise CallError(400, "agent_not_ready", f"Turn on “{agent.name}” and its outgoing calls first.")
    vs = get_setting(db, "voice")
    try:
        number = dial_number(to_number, str(vs.get("default_country_code") or "91"))
    except ValueError as exc:
        raise CallError(400, "invalid_number", str(exc)) from exc
    caller_id = (agent.outbound_caller_id or "").strip() or cfg.caller_id

    # Saved before dialling, so the stream and status callback can find it.
    call = CallRecord(
        agent_id=agent.id,
        direction="outbound",
        from_number=caller_id,
        to_number=number,
        status="queued",
        provider="exotel",
        started_at=utcnow(),
    )
    db.add(call)
    db.commit()

    # Exotel's own limit is a little longer than the agent's, so the agent can say goodbye first.
    limit = int(vs.get("max_call_minutes") or 10) * 60 + 30
    try:
        if cfg.app_id:
            sid = exotel.call_to_flow(
                cfg,
                to=number,
                caller_id=caller_id,
                status_callback=telephony_settings.status_callback_url(),
                custom_field=str(call.id),
                time_limit=limit,
            )
        else:
            sid = exotel.call_to_stream(
                cfg,
                to=number,
                caller_id=caller_id,
                stream_url=f"{telephony_settings.stream_url()}?call={call.id}",
                status_callback=telephony_settings.status_callback_url(),
                custom_field=str(call.id),
                time_limit=limit,
                record=bool(vs.get("record_calls")),
            )
    except exotel.ExotelError as exc:
        call.status = "failed"
        call.error = exc.message[:300]
        call.ended_at = utcnow()
        call.followup_status = "skipped"
        log_activity(db, "voice", "call_failed", f"Call to {number} failed: {exc.message}", user_id=user_id, entity_type="call", entity_id=call.id)
        db.commit()
        raise CallError(502, "exotel_error", exc.message) from exc

    call.provider_call_id = sid
    log_activity(db, "voice", "call_placed", f"“{agent.name}” is calling {number}", user_id=user_id, entity_type="call", entity_id=call.id)
    db.commit()
    return call


def dialling_count(db: Session) -> int:
    """Outgoing calls placed in the last two minutes that have not reached the stream yet: the
    customer may still answer, and the stream connect then."""
    return (
        db.scalar(
            select(func.count(CallRecord.id)).where(
                CallRecord.direction == "outbound",
                CallRecord.status.in_(("queued", "ringing")),
                CallRecord.created_at >= utcnow() - timedelta(minutes=2),
            )
        )
        or 0
    )


def recent_calls_to(db: Session, number: str, since: datetime) -> int:
    key = phone_key(number)
    if len(key) < 7:
        return 0
    return (
        db.scalar(
            select(func.count(CallRecord.id)).where(
                CallRecord.direction == "outbound", CallRecord.to_number.like(f"%{key}"), CallRecord.created_at >= since
            )
        )
        or 0
    )


# ---------- Exotel stream ----------


def _pick_inbound_agent(db: Session, to_number: str, agent_param: str) -> VoiceAgent | None:
    agents = list(
        db.scalars(
            select(VoiceAgent).where(VoiceAgent.is_active.is_(True), VoiceAgent.inbound_enabled.is_(True)).order_by(VoiceAgent.id)
        )
    )
    if agent_param.isdigit():
        chosen = next((a for a in agents if a.id == int(agent_param)), None)
        if chosen:
            return chosen
    key = phone_key(to_number)
    by_number = [a for a in agents if a.inbound_number and phone_key(a.inbound_number) == key]
    if by_number:
        return by_number[0]
    unnumbered = [a for a in agents if not (a.inbound_number or "").strip()]
    if unnumbered:
        return unnumbered[0]
    return agents[0] if len(agents) == 1 else None


def _find_outbound(db: Session, call_sid: str, numbers: list[str], custom: dict[str, str]) -> CallRecord | None:
    # ?call=<id> is on the StreamUrl Ai Voice Vision gave Exotel for this outgoing call.
    cid = custom.get("call", "")
    if cid.isdigit():
        call = db.get(CallRecord, int(cid))
        if call and call.direction == "outbound" and call.status in ("queued", "ringing"):
            return call
    if call_sid:
        call = db.scalar(select(CallRecord).where(CallRecord.provider_call_id == call_sid))
        if call:
            return call
    # Outgoing call through a flow: the newest call to this number that is still being set up.
    keys = [k for k in (phone_key(n) for n in numbers) if len(k) >= 7]
    if not keys:
        return None
    return db.scalar(
        select(CallRecord)
        .where(
            CallRecord.direction == "outbound",
            CallRecord.status.in_(("queued", "ringing")),
            CallRecord.created_at >= utcnow() - timedelta(minutes=3),
            or_(*(CallRecord.to_number.like(f"%{k}") for k in keys)),
        )
        .order_by(CallRecord.id.desc())
        .limit(1)
    )


def attach_stream(call_sid: str, from_number: str, to_number: str, custom: dict[str, str]) -> StreamContext | None:
    """Link a new Exotel stream to its call (or start an incoming call). None: no agent takes it."""
    from app.services.voice import whatsapp_link

    with SessionLocal() as db:
        vs = get_setting(db, "voice")
        cc = str(vs.get("default_country_code") or "91")
        call = _find_outbound(db, call_sid, [from_number, to_number], custom)
        if call is not None:
            agent = call.agent
            if agent is None:
                call.status = "failed"
                call.error = "The agent for this call was deleted."
                call.ended_at = utcnow()
                db.commit()
                return None
            if call_sid and not call.provider_call_id:
                taken = db.scalar(select(CallRecord.id).where(CallRecord.provider_call_id == call_sid))
                if not taken:
                    call.provider_call_id = call_sid
        else:
            agent = _pick_inbound_agent(db, to_number, custom.get("agent", ""))
            if agent is None:
                log.warning("Incoming call to %s: no active agent takes incoming calls", to_number)
                return None
            taken = bool(call_sid) and db.scalar(select(CallRecord.id).where(CallRecord.provider_call_id == call_sid))
            call = CallRecord(
                agent_id=agent.id,
                direction="inbound",
                from_number=normalize_or_raw(from_number, cc),
                to_number=normalize_or_raw(to_number, cc),
                status="in_progress",
                provider="exotel",
                provider_call_id=(call_sid or None) if not taken else None,
            )
            db.add(call)
        call.status = "in_progress"
        call.started_at = utcnow()
        db.flush()
        number = customer_number(call)
        log_activity(
            db,
            "voice",
            "call_started",
            f"{'Incoming' if call.direction == 'inbound' else 'Outgoing'} call with {number} answered by “{agent.name}”",
            entity_type="call",
            entity_id=call.id,
        )
        db.commit()

        contact = whatsapp_link.find_contact(db, number)
        return StreamContext(
            call_id=call.id,
            direction=call.direction,
            customer_number=number,
            agent=_snapshot(agent),
            contact_name=contact.name if contact else "",
            whatsapp_history=whatsapp_link.recent_messages(db, contact) if contact else [],
            local_time=datetime.now(_app_timezone(db)).strftime("%A %d %B %Y, %I:%M %p"),
            max_call_seconds=int(vs.get("max_call_minutes") or 10) * 60,
            silence_timeout=int(vs.get("silence_timeout_seconds") or 8),
        )


def add_transcript(call_id: int, speaker: str, text: str, offset_ms: int) -> None:
    with SessionLocal() as db:
        db.add(CallTranscript(call_id=call_id, speaker=speaker, text=text[:5000], offset_ms=max(0, offset_ms)))
        db.commit()


def finish_stream(call_id: int, error: str | None) -> bool:
    """Close the call when its stream ends. Returns True when the after-call work should run."""
    with SessionLocal() as db:
        call = db.get(CallRecord, call_id)
        if call is None:
            return False
        if call.ended_at is None:
            call.ended_at = utcnow()
        if call.started_at:
            call.duration_seconds = max(call.duration_seconds or 0, int((call.ended_at - call.started_at).total_seconds()))
        if error:
            call.error = error[:300]
            if call.status not in FINAL:
                call.status = "failed"
        elif call.status not in FINAL:
            call.status = "completed"
        log_activity(
            db,
            "voice",
            "call_ended",
            f"Call with {customer_number(call)} ended ({call.status.replace('_', ' ')}, {call.duration_seconds}s)",
            entity_type="call",
            entity_id=call.id,
        )
        db.commit()
        return call.followup_status is None


def _int(value: Any) -> int:
    try:
        return int(float(str(value)))
    except (TypeError, ValueError):
        return 0


def apply_status_callback(data: dict[str, Any]) -> tuple[int | None, bool]:
    """Exotel StatusCallback. Returns (call id, run the after-call work now)."""
    sid = str(data.get("CallSid") or "").strip()
    custom = str(data.get("CustomField") or "").strip()
    status = EXOTEL_STATUS.get(str(data.get("Status") or "").strip().lower())
    with SessionLocal() as db:
        call = db.scalar(select(CallRecord).where(CallRecord.provider_call_id == sid)) if sid else None
        if call is None and custom.isdigit():
            candidate = db.get(CallRecord, int(custom))
            if candidate and candidate.provider == "exotel" and candidate.provider_call_id in (None, sid):
                call = candidate
        if call is None or status is None:
            return None, False

        recording = str(data.get("RecordingUrl") or "").strip()
        if recording.startswith("https://") or recording.startswith("http://"):
            call.recording_url = recording[:500]
        streamed = call.status in ("in_progress", "completed")

        if status in ("ringing", "in_progress"):
            if call.status == "queued":
                call.status = "ringing"
            db.commit()
            return call.id, False

        # Exotel's "completed" only means the customer picked up. A call that failed here (the AI voice
        # could not start, its agent was deleted) stays failed, and is not reported as not answered.
        already_failed = status == "completed" and call.status == "failed"
        if not streamed:
            # The AI never talked: not answered, busy, failed, or answered without reaching the stream.
            call.status = "failed" if status == "completed" else status
            call.ended_at = call.ended_at or utcnow()
            if status == "completed" and not call.error:
                call.error = "The call was answered but never reached the AI voice stream."
        elif call.status == "in_progress" and status != "completed":
            call.status = status
        duration = _int(data.get("ConversationDuration")) or _int(data.get("Duration"))
        if duration and not call.duration_seconds:
            call.duration_seconds = duration
        log_activity(db, "voice", "call_status", f"Exotel: call with {customer_number(call)} {status.replace('_', ' ')}", entity_type="call", entity_id=call.id)
        if not streamed and not already_failed and call.status in MISSED:
            notify(
                db,
                pref_key="call_events",
                type="voice_call",
                title=f"Call not answered: {customer_number(call)}",
                body=call.error or call.status.replace("_", " "),
                link="/voice/calls",
                permission="voice.manage",
            )
        db.commit()
        return call.id, (not streamed and call.status in FINAL and call.followup_status is None)


# ---------- After the call ----------


def _summarize(db: Session, call: CallRecord, transcript: list[CallTranscript]) -> str:
    from app.services.ai import AIMessage, build_provider

    provider, _ = build_provider(db)
    lines = "\n".join(f"{'Agent' if t.speaker == 'agent' else 'Caller'}: {t.text}" for t in transcript)
    system = (
        "Summarise this phone call for the business team in 2 to 4 plain sentences: who called or was called, "
        "what they wanted, what was agreed, and any next step. Write in English. No markdown."
    )
    return provider.complete([AIMessage(role="user", content=lines[:30_000])], system).strip()[:2000]


def after_call(call_id: int) -> None:
    """Runs once per finished call: AI summary, then the WhatsApp follow-up."""
    from app.services.ai import AIProviderError
    from app.services.voice import whatsapp_link

    with SessionLocal() as db:
        claimed = db.execute(
            update(CallRecord)
            .where(CallRecord.id == call_id, CallRecord.followup_status.is_(None))
            .values(followup_status="pending")
        ).rowcount
        db.commit()
        if not claimed:
            return
        call = db.get(CallRecord, call_id)
        if call is None:
            return
        try:
            transcript = list(call.transcript)
            if call.status == "completed" and transcript and not call.summary:
                try:
                    call.summary = _summarize(db, call, transcript)
                except AIProviderError as exc:
                    log_activity(db, "voice", "summary_failed", f"Call summary failed: {exc.message}", entity_type="call", entity_id=call.id)
                db.commit()
            status, detail = whatsapp_link.send_followup(db, call, get_setting(db, "voice"), transcript)
            call.followup_status = status
            call.followup_detail = detail[:300]
            whatsapp_link.log_on_conversation(db, call)
            db.commit()
        except Exception:  # noqa: BLE001 - background work must never crash the worker
            log.exception("After-call work failed for call %s", call_id)
            db.rollback()
            call = db.get(CallRecord, call_id)
            if call is not None:
                call.followup_status = "failed"
                call.followup_detail = "Unexpected error. See the server log."
                db.commit()


# ---------- Deleting history ----------


def _in_progress(db: Session) -> ColumnElement[bool]:
    """Calls that may still be running. A call left "queued" or "in progress" for longer than
    any call can last (its status callback never came) no longer counts, so it can be deleted."""
    longest = int(get_setting(db, "voice").get("max_call_minutes") or 10)
    return and_(CallRecord.status.in_(LIVE), CallRecord.created_at >= utcnow() - timedelta(minutes=longest + 15))


def _scope(db: Session, ids: list[int] | None, day: date | None) -> ColumnElement[bool]:
    """The chosen calls; neither ids nor a day means the whole history."""
    if ids is not None:
        return CallRecord.id.in_(ids)
    if day is not None:
        tz = _app_timezone(db)
        return and_(
            CallRecord.started_at >= datetime.combine(day, time.min, tz),
            CallRecord.started_at < datetime.combine(day + timedelta(days=1), time.min, tz),
        )
    return true()


def count_calls(db: Session, *, ids: list[int] | None = None, day: date | None = None) -> tuple[int, int]:
    """(calls that can be deleted, calls still in progress)"""
    scope, live = _scope(db, ids, day), _in_progress(db)
    count = select(func.count(CallRecord.id)).where(scope)
    return db.scalar(count.where(~live)) or 0, db.scalar(count.where(live)) or 0


def delete_calls(db: Session, *, ids: list[int] | None = None, day: date | None = None, user_id: int | None) -> tuple[int, int]:
    """Delete calls and their transcripts. Returns (deleted, skipped because still in progress)."""
    scope, live = _scope(db, ids, day), _in_progress(db)
    skipped = db.scalar(select(func.count(CallRecord.id)).where(scope, live)) or 0
    chosen = select(CallRecord.id).where(scope, ~live)
    db.execute(delete(CallTranscript).where(CallTranscript.call_id.in_(chosen)).execution_options(synchronize_session=False))
    deleted = db.execute(delete(CallRecord).where(scope, ~live).execution_options(synchronize_session=False)).rowcount
    if deleted:
        which = "selected in Call History" if ids is not None else f"from {day.isoformat()}" if day else "(whole history)"
        log_activity(db, "voice", "calls_deleted", f"Deleted {deleted} call{'' if deleted == 1 else 's'} {which}", user_id=user_id)
    db.commit()
    return deleted, skipped
