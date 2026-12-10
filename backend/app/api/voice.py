from fastapi import APIRouter, Depends, Query, Response
from sqlalchemy import case, func, select
from sqlalchemy.orm import Session

from app.auth.deps import require_permission
from app.auth.permissions import VOICE_MANAGE
from app.core.errors import AppError, not_found
from app.database.session import get_db
from app.integrations.voice import VoiceUnavailable, get_telephony, pipeline_status
from app.models.user import User
from app.models.voice import CallRecord, CallTranscript, VoiceAgent
from app.schemas.voice import (
    AgentPerformance,
    CallDetail,
    CallOut,
    OutboundCallRequest,
    TranscriptLineOut,
    VoiceAgentCreate,
    VoiceAgentOut,
    VoiceAgentUpdate,
    VoiceOverview,
)
from app.services.activity import log_activity
from app.services.ai.registry import active_status

router = APIRouter(tags=["voice"])
Manage = Depends(require_permission(VOICE_MANAGE))


def _call_out(c: CallRecord, has_transcript: bool = False) -> CallOut:
    out = CallOut.model_validate(c)
    out.agent_name = c.agent.name if c.agent else None
    out.has_transcript = has_transcript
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
    p = pipeline_status()
    return VoiceOverview(
        total_agents=len(agents),
        active_agents=sum(1 for a in agents if a.is_active),
        total_calls=total_calls,
        completed_calls=completed,
        avg_duration_seconds=int(avg),
        pipeline={"stt": p.stt, "ai": active_status(db)["configured"], "tts": p.tts, "telephony": p.telephony},
        performance=perf,
    )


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
    return [_call_out(c, c.id in transcript_ids) for c in rows]


@router.get("/calls/{call_id}", response_model=CallDetail)
def get_call(call_id: int, _: User = Manage, db: Session = Depends(get_db)) -> CallDetail:
    call = db.get(CallRecord, call_id)
    if call is None:
        raise not_found("Call")
    base = _call_out(call, bool(call.transcript))
    return CallDetail(**base.model_dump(), transcript=[TranscriptLineOut.model_validate(t) for t in call.transcript])


@router.post("/calls", response_model=CallOut, status_code=201)
def place_call(payload: OutboundCallRequest, _: User = Manage, db: Session = Depends(get_db)) -> CallOut:
    agent = db.get(VoiceAgent, payload.agent_id)
    if agent is None:
        raise not_found("Agent")
    if not agent.is_active or not agent.outbound_enabled:
        raise AppError(400, "agent_not_ready", "Enable the agent and outbound calling first.")
    try:
        get_telephony()
    except VoiceUnavailable as exc:
        raise AppError(503, "telephony_not_configured", str(exc)) from exc
    # A concrete telephony adapter creates the CallRecord when the provider accepts the call.
    raise AppError(501, "telephony_adapter_missing", "Telephony adapter is not implemented yet.")
