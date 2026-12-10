from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field

from app.schemas.common import ORMModel

Language = Literal["en", "ta"]


class VoiceAgentBase(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    instructions: str = Field(default="", max_length=20_000)
    greeting: str = Field(default="", max_length=2_000)
    language: Language = "en"
    voice: str = Field(default="female", max_length=40)
    voice_id: str | None = Field(default=None, max_length=120)
    is_active: bool = False
    inbound_enabled: bool = False
    inbound_number: str | None = Field(default=None, max_length=40)
    outbound_enabled: bool = False
    outbound_caller_id: str | None = Field(default=None, max_length=40)


class VoiceAgentCreate(VoiceAgentBase):
    pass


class VoiceAgentUpdate(VoiceAgentBase):
    pass


class VoiceAgentOut(VoiceAgentBase, ORMModel):
    id: int
    created_at: datetime
    updated_at: datetime


class TranscriptLineOut(ORMModel):
    id: int
    speaker: str
    text: str
    offset_ms: int


class CallOut(ORMModel):
    id: int
    agent_id: int | None
    agent_name: str | None = None
    direction: str
    from_number: str
    to_number: str
    status: str
    started_at: datetime | None
    ended_at: datetime | None
    duration_seconds: int
    provider: str | None
    summary: str | None
    has_transcript: bool = False


class CallDetail(CallOut):
    transcript: list[TranscriptLineOut]


class OutboundCallRequest(BaseModel):
    agent_id: int
    to_number: str = Field(min_length=5, max_length=40)


class AgentPerformance(BaseModel):
    agent_id: int
    agent_name: str
    total_calls: int
    completed_calls: int
    avg_duration_seconds: int
    completion_rate: float


class VoiceOverview(BaseModel):
    total_agents: int
    active_agents: int
    total_calls: int
    completed_calls: int
    avg_duration_seconds: int
    pipeline: dict[str, bool]
    performance: list[AgentPerformance]
