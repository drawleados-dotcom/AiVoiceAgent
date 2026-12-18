import json
from datetime import date
from typing import Any

from fastapi import APIRouter, BackgroundTasks, Depends, Query, Request, Response, WebSocket
from fastapi.concurrency import run_in_threadpool
from sqlalchemy import case, func, select
from sqlalchemy.orm import Session

from app.auth.deps import require_permission
from app.auth.permissions import SETTINGS_MANAGE, VOICE_MANAGE
from app.core.errors import AppError, not_found
from app.database.session import get_db
from app.integrations import exotel
from app.integrations import whatsapp as wa
from app.integrations.voice import live_available, live_models, pipeline_status
from app.models.user import User
from app.models.voice import CallRecord, CallTranscript, VoiceAgent
from app.schemas.voice import (
    FIRST_DAY,
    LAST_DAY,
    AgentPerformance,
    CallCountOut,
    CallDeleteOut,
    CallDeleteRequest,
    CallDetail,
    CallOut,
    OutboundCallRequest,
    TelephonySettingsIn,
    TelephonySettingsOut,
    TelephonyTestOut,
    TranscriptLineOut,
    VoiceAgentCreate,
    VoiceAgentOut,
    VoiceAgentUpdate,
    VoiceOverview,
)
from app.services import telephony_settings
from app.services.activity import log_activity
from app.services.ai.registry import active_status
from app.services.voice import calls as voice_calls
from app.services.voice.bridge import CallBridge
from app.services.voice.phone import phone_key
from app.services.voice.whatsapp_link import contact_index

router = APIRouter(tags=["voice"])
Manage = Depends(require_permission(VOICE_MANAGE))
SettingsManage = Depends(require_permission(SETTINGS_MANAGE))


def call_out(c: CallRecord, has_transcript: bool = False, contacts: dict[str, tuple[str, int | None]] | None = None) -> CallOut:
    out = CallOut.model_validate(c)
    out.agent_name = c.agent.name if c.agent else None
    out.has_transcript = has_transcript
    if contacts is not None:
        match = contacts.get(phone_key(voice_calls.customer_number(c)))
        if match:
            out.contact_name = match[0] or None
            out.conversation_id = match[1]
    return out


@router.get("/voice/overview", response_model=VoiceOverview)
def overview(_: User = Manage, db: Session = Depends(get_db)) -> VoiceOverview:
    agents = list(db.scalars(select(VoiceAgent).order_by(VoiceAgent.name)))
    stats = {
        row.agent_id: row
        for row in db.execute(
            select(
                CallRecord.agent_id,
                func.count(CallRecord.id).label("total"),
                func.sum(case((CallRecord.status == "completed", 1), else_=0)).label("completed"),
                func.avg(CallRecord.duration_seconds).label("avg_duration"),
            ).group_by(CallRecord.agent_id)
        )
    }
    total_calls = db.scalar(select(func.count(CallRecord.id))) or 0
    completed = db.scalar(select(func.count(CallRecord.id)).where(CallRecord.status == "completed")) or 0
    avg = db.scalar(select(func.avg(CallRecord.duration_seconds)).where(CallRecord.status == "completed")) or 0
    perf = []
    for a in agents:
        row = stats.get(a.id)
        total = int(row.total) if row else 0
        done = int(row.completed or 0) if row else 0
        perf.append(
            AgentPerformance(
                agent_id=a.id,
                agent_name=a.name,
                total_calls=total,
                completed_calls=done,
                avg_duration_seconds=int(row.avg_duration or 0) if row else 0,
                completion_rate=round(done / total, 3) if total else 0.0,
            )
        )
    p = pipeline_status(db)
    return VoiceOverview(
        total_agents=len(agents),
        active_agents=sum(1 for a in agents if a.is_active),
        total_calls=total_calls,
        completed_calls=completed,
        avg_duration_seconds=int(avg),
        pipeline={
            "telephony": p.telephony,
            "voice_ai": p.voice_ai,
            "ai": active_status(db)["configured"],
            "whatsapp": wa.can_send(),
        },
        performance=perf,
    )


# ---------- Agents ----------


@router.get("/agents", response_model=list[VoiceAgentOut])
def list_agents(_: User = Manage, db: Session = Depends(get_db)) -> list[VoiceAgent]:
    return list(db.scalars(select(VoiceAgent).order_by(VoiceAgent.created_at.desc())))


@router.post("/agents", response_model=VoiceAgentOut, status_code=201)
def create_agent(payload: VoiceAgentCreate, user: User = Manage, db: Session = Depends(get_db)) -> VoiceAgent:
    agent = VoiceAgent(**payload.model_dump(), created_by=user.id)
    db.add(agent)
    db.flush()
    log_activity(db, "voice", "agent_created", f"Created voice agent “{agent.name}”", user_id=user.id, entity_type="voice_agent", entity_id=agent.id)
    db.commit()
    db.refresh(agent)
    return agent


@router.get("/agents/{agent_id}", response_model=VoiceAgentOut)
def get_agent(agent_id: int, _: User = Manage, db: Session = Depends(get_db)) -> VoiceAgent:
    agent = db.get(VoiceAgent, agent_id)
    if agent is None:
        raise not_found("Agent")
    return agent


@router.put("/agents/{agent_id}", response_model=VoiceAgentOut)
def update_agent(agent_id: int, payload: VoiceAgentUpdate, user: User = Manage, db: Session = Depends(get_db)) -> VoiceAgent:
    agent = db.get(VoiceAgent, agent_id)
    if agent is None:
        raise not_found("Agent")
    for k, v in payload.model_dump().items():
        setattr(agent, k, v)
    log_activity(db, "voice", "agent_updated", f"Updated voice agent “{agent.name}”", user_id=user.id, entity_type="voice_agent", entity_id=agent.id)
    db.commit()
    db.refresh(agent)
    return agent


@router.delete("/agents/{agent_id}", status_code=204)
def delete_agent(agent_id: int, user: User = Manage, db: Session = Depends(get_db)) -> Response:
    agent = db.get(VoiceAgent, agent_id)
    if agent is None:
        raise not_found("Agent")
    log_activity(db, "voice", "agent_deleted", f"Deleted voice agent “{agent.name}”", user_id=user.id)
    db.delete(agent)
    db.commit()
    return Response(status_code=204)


# ---------- Calls ----------


@router.get("/calls", response_model=list[CallOut])
def list_calls(
    agent_id: int | None = None,
    status: str | None = Query(default=None, max_length=20),
    direction: str | None = Query(default=None, max_length=10),
    with_transcript: bool = False,
    _: User = Manage,
    db: Session = Depends(get_db),
) -> list[CallOut]:
    q = select(CallRecord)
    if agent_id:
        q = q.where(CallRecord.agent_id == agent_id)
    if status:
        q = q.where(CallRecord.status == status)
    if direction:
        q = q.where(CallRecord.direction == direction)
    transcript_ids = set(db.scalars(select(CallTranscript.call_id).distinct()))
    if with_transcript:
        q = q.where(CallRecord.id.in_(transcript_ids or {-1}))
    rows = db.scalars(q.order_by(CallRecord.started_at.desc().nulls_last(), CallRecord.id.desc()).limit(500)).unique()
    contacts = contact_index(db)
    return [call_out(c, c.id in transcript_ids, contacts) for c in rows]


@router.get("/calls/count", response_model=CallCountOut)
def count_calls(
    day: date | None = Query(default=None, ge=FIRST_DAY, le=LAST_DAY),
    _: User = Manage,
    db: Session = Depends(get_db),
) -> CallCountOut:
    """How many calls deleting a day (or, without one, the whole history) would remove."""
    deletable, in_progress = voice_calls.count_calls(db, day=day)
    return CallCountOut(deletable=deletable, in_progress=in_progress)


@router.post("/calls/delete", response_model=CallDeleteOut)
def delete_calls(payload: CallDeleteRequest, user: User = Manage, db: Session = Depends(get_db)) -> CallDeleteOut:
    deleted, skipped = voice_calls.delete_calls(db, ids=payload.ids, day=payload.day, user_id=user.id)
    return CallDeleteOut(deleted=deleted, skipped=skipped)


@router.get("/calls/{call_id}", response_model=CallDetail)
def get_call(call_id: int, _: User = Manage, db: Session = Depends(get_db)) -> CallDetail:
    call = db.get(CallRecord, call_id)
    if call is None:
        raise not_found("Call")
    base = call_out(call, bool(call.transcript), contact_index(db))
    return CallDetail(**base.model_dump(), transcript=[TranscriptLineOut.model_validate(t) for t in call.transcript])


@router.post("/calls", response_model=CallOut, status_code=201)
def place_call(payload: OutboundCallRequest, user: User = Manage, db: Session = Depends(get_db)) -> CallOut:
    agent = db.get(VoiceAgent, payload.agent_id)
    if agent is None:
        raise not_found("Agent")
    try:
        call = voice_calls.place_outbound_call(db, agent, payload.to_number, user_id=user.id)
    except voice_calls.CallError as exc:
        raise AppError(exc.status, exc.code, exc.message) from exc
    return call_out(call, False, contact_index(db))


# ---------- Exotel connection (admins) ----------


def _telephony_out(db: Session) -> TelephonySettingsOut:
    cfg, source = telephony_settings.active_config(db)
    return TelephonySettingsOut(
        source=source,
        account_sid=cfg.account_sid,
        api_key=cfg.api_key,
        api_host=cfg.api_host,
        caller_id=cfg.caller_id,
        app_id=cfg.app_id,
        has_token=bool(cfg.api_token),
        env_configured=telephony_settings.env_config().enabled,
        stream_url=telephony_settings.stream_url(),
        status_callback_url=telephony_settings.status_callback_url(),
        outbound_mode="flow" if cfg.app_id else "stream",
        voice_ai=live_available(),
        voice_models=live_models(),
    )


def _form_config(db: Session, payload: TelephonySettingsIn) -> exotel.ExotelConfig:
    return telephony_settings.build_config(
        db,
        account_sid=payload.account_sid,
        api_key=payload.api_key,
        api_token=payload.api_token,
        api_host=payload.api_host,
        caller_id=payload.caller_id,
        app_id=payload.app_id,
    )


@router.get("/voice/telephony", response_model=TelephonySettingsOut)
def read_telephony(_: User = SettingsManage, db: Session = Depends(get_db)) -> TelephonySettingsOut:
    return _telephony_out(db)


@router.put("/voice/telephony", response_model=TelephonySettingsOut)
def save_telephony(payload: TelephonySettingsIn, user: User = SettingsManage, db: Session = Depends(get_db)) -> TelephonySettingsOut:
    cfg = _form_config(db, payload)
    if not cfg.api_token:
        raise AppError(400, "token_required", "Enter the Exotel API token.", {"fields": [{"field": "api_token", "message": "Enter the API token."}]})
    telephony_settings.save_config(db, cfg, user.id)
    log_activity(db, "settings", "telephony_updated", f"Exotel connection saved: account {cfg.account_sid}, caller ID {cfg.caller_id}", user_id=user.id)
    db.commit()
    return _telephony_out(db)


@router.delete("/voice/telephony", response_model=TelephonySettingsOut)
def delete_telephony(user: User = SettingsManage, db: Session = Depends(get_db)) -> TelephonySettingsOut:
    if telephony_settings.delete_config(db):
        log_activity(db, "settings", "telephony_removed", "Exotel connection removed from the app", user_id=user.id)
        db.commit()
    return _telephony_out(db)


@router.post("/voice/telephony/test", response_model=TelephonyTestOut)
def test_telephony(payload: TelephonySettingsIn, _: User = SettingsManage, db: Session = Depends(get_db)) -> TelephonyTestOut:
    """Check the form's credentials with Exotel, without saving them."""
    try:
        exotel.check_credentials(_form_config(db, payload))
    except exotel.ExotelError as exc:
        return TelephonyTestOut(ok=False, message=exc.message)
    return TelephonyTestOut(ok=True, message="Exotel accepted the account SID, API key and token.")


# ---------- Exotel webhooks (public; the secret is in the path) ----------


@router.post("/voice/exotel/status/{token}", include_in_schema=False)
async def exotel_status(token: str, request: Request, background: BackgroundTasks) -> dict[str, bool]:
    if not telephony_settings.token_ok(token):
        raise not_found()
    data: dict[str, Any]
    if "application/json" in request.headers.get("content-type", ""):
        try:
            parsed = json.loads(await request.body())
        except ValueError as exc:
            raise AppError(400, "invalid_payload", "Invalid JSON payload.") from exc
        data = parsed if isinstance(parsed, dict) else {}
    else:
        form = await request.form()
        data = {k: v for k, v in form.items() if isinstance(v, str)}
    call_id, run_after = await run_in_threadpool(voice_calls.apply_status_callback, data)
    if call_id is not None and run_after:
        background.add_task(voice_calls.after_call, call_id)
    return {"ok": True}


def _from_this_server(request: Request) -> bool:
    """Made on the server itself, not passed on by nginx (which always adds these headers)."""
    host = request.client.host if request.client else ""
    proxied = any(h in request.headers for h in ("x-forwarded-for", "x-real-ip", "forwarded"))
    return host in ("127.0.0.1", "::1") and not proxied


@router.get("/voice/live-calls", include_in_schema=False)
def live_calls(request: Request, db: Session = Depends(get_db)) -> dict[str, int]:
    """Calls a restart would cut off, for the deploy script on the server, which waits until
    there are none. Not available through nginx."""
    if not _from_this_server(request):
        raise not_found()
    return {"streams": CallBridge.active, "dialling": voice_calls.dialling_count(db)}


@router.websocket("/voice/exotel/stream/{token}")
async def exotel_stream(websocket: WebSocket, token: str) -> None:
    if not telephony_settings.token_ok(token):
        await websocket.close(code=1008)
        return
    await CallBridge(websocket).run()
