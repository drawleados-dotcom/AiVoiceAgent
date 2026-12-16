from datetime import date, datetime
from typing import Literal

from pydantic import BaseModel, Field, field_validator, model_validator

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
    recording_url: str | None = None
    error: str | None = None
    followup_status: str | None = None
    followup_detail: str | None = None
    has_transcript: bool = False
    # The customer's WhatsApp contact, matched by phone number.
    contact_name: str | None = None
    conversation_id: int | None = None


class CallDetail(CallOut):
    transcript: list[TranscriptLineOut]


class OutboundCallRequest(BaseModel):
    agent_id: int
    to_number: str = Field(min_length=5, max_length=40)


# Keeps the day's start and end inside what datetime can hold in any timezone.
FIRST_DAY = date(2000, 1, 1)
LAST_DAY = date(2100, 12, 31)


class CallDeleteRequest(BaseModel):
    """Which calls to delete: exactly one of `ids`, `day` or `all`."""

    ids: list[int] | None = Field(default=None, min_length=1, max_length=500)
    # A calendar day in the application timezone, as shown in Call History.
    day: date | None = Field(default=None, ge=FIRST_DAY, le=LAST_DAY)
    all: bool = False

    @model_validator(mode="after")
    def _one_choice(self) -> "CallDeleteRequest":
        if (self.ids is not None) + (self.day is not None) + self.all != 1:
            raise ValueError("Choose selected calls, a date or the whole history.")
        return self


class CallDeleteOut(BaseModel):
    deleted: int
    # Calls still being set up or in progress, which are never deleted.
    skipped: int


class CallCountOut(BaseModel):
    deletable: int
    in_progress: int


ExotelHost = Literal["api.exotel.com", "api.in.exotel.com"]


class TelephonySettingsIn(BaseModel):
    account_sid: str = Field(min_length=1, max_length=120, pattern=r"^[A-Za-z0-9_\-]+$")
    api_key: str = Field(min_length=1, max_length=200, pattern=r"^\S+$")
    # Blank keeps the token saved in the app.
    api_token: str | None = Field(default=None, max_length=200, pattern=r"^\S*$")
    api_host: ExotelHost = "api.exotel.com"
    caller_id: str = Field(min_length=5, max_length=40, pattern=r"^\+?[0-9][0-9 ()\-]{3,38}$")
    app_id: str = Field(default="", max_length=40, pattern=r"^[A-Za-z0-9_\-]*$")

    @field_validator("account_sid", "api_key", "caller_id", "app_id", mode="before")
    @classmethod
    def _strip(cls, v: object) -> object:
        return v.strip() if isinstance(v, str) else v


class TelephonySettingsOut(BaseModel):
    # "app": saved in Voice Settings; "env": TELEPHONY_* in backend/.env; "none": not set up.
    source: Literal["app", "env", "none"]
    account_sid: str
    api_key: str
    api_host: str
    caller_id: str
    app_id: str
    has_token: bool
    env_configured: bool
    # Paste into the Exotel Voicebot applet (incoming calls, and outgoing calls through a flow).
    stream_url: str
    status_callback_url: str
    # Outgoing calls: "stream" (Connect Voice AI API) or "flow" (through the flow in app_id).
    outbound_mode: Literal["stream", "flow"]
    voice_ai: bool
    voice_models: list[str]


class TelephonyTestOut(BaseModel):
    ok: bool
    message: str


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
    # telephony (Exotel), voice_ai (Gemini Live), ai (summaries), whatsapp (follow-ups)
    pipeline: dict[str, bool]
    performance: list[AgentPerformance]
