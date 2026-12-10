from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field


class AiModels(BaseModel):
    openai: str = Field(default="", max_length=120)
    gemini: str = Field(default="", max_length=120)
    local: str = Field(default="", max_length=120)


class AiSettingsIn(BaseModel):
    provider: Literal["", "openai", "gemini", "local"] = ""
    models: AiModels = Field(default_factory=AiModels)
    temperature: float | None = Field(default=None, ge=0, le=2)
    system_prompt: str = Field(default="", max_length=10_000)
    max_history_messages: int = Field(default=20, ge=2, le=100)


class VoiceSettingsIn(BaseModel):
    default_language: Literal["en", "ta"] = "en"
    default_voice: str = Field(default="female", max_length=40)
    record_calls: bool = True
    max_call_minutes: int = Field(default=10, ge=1, le=120)
    silence_timeout_seconds: int = Field(default=8, ge=2, le=60)


class WhatsAppSettingsIn(BaseModel):
    ai_reply_enabled: bool = False
    ai_instructions: str = Field(default="", max_length=10_000)


class OsSettingsIn(BaseModel):
    request_timeout_seconds: float = Field(default=15, ge=2, le=120)
    ai_planning_enabled: bool = True


class ApplicationSettingsIn(BaseModel):
    timezone: str = Field(default="Asia/Kolkata", max_length=60)
    date_format: Literal["DD MMM YYYY", "DD/MM/YYYY", "MM/DD/YYYY", "YYYY-MM-DD"] = "DD MMM YYYY"
    week_starts_on: Literal["monday", "sunday"] = "monday"


SECTION_SCHEMAS: dict[str, type[BaseModel]] = {
    "ai": AiSettingsIn,
    "voice": VoiceSettingsIn,
    "whatsapp": WhatsAppSettingsIn,
    "os": OsSettingsIn,
    "application": ApplicationSettingsIn,
}


class IntegrationStatus(BaseModel):
    id: str
    label: str
    state: Literal["configured", "not_configured", "connected", "error", "partial"]
    detail: str


class NotificationOut(BaseModel):
    id: int
    type: str
    title: str
    body: str
    link: str | None
    is_read: bool
    created_at: datetime


class NotificationList(BaseModel):
    unread: int
    items: list[NotificationOut]
