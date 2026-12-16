from datetime import datetime
from email.utils import parseaddr
from typing import Literal

from pydantic import BaseModel, Field, field_validator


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
    # Added to 10-digit numbers when dialling and when matching callers to WhatsApp contacts.
    default_country_code: str = Field(default="91", pattern=r"^[1-9]\d{0,3}$")
    # WhatsApp follow-up after a completed call: summary text inside the 24-hour window, else the template.
    wa_followup_completed: bool = False
    wa_completed_template_id: int | None = None
    # WhatsApp message when an outgoing call is not answered (busy / no answer / failed).
    wa_followup_missed: bool = False
    wa_missed_template_id: int | None = None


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


class EmailSettingsIn(BaseModel):
    host: str = Field(min_length=1, max_length=253, pattern=r"^[A-Za-z0-9._:-]+$")
    port: int = Field(default=587, ge=1, le=65535)
    username: str = Field(default="", max_length=254)
    # Blank keeps the password saved in the app.
    password: str | None = Field(default=None, max_length=256)
    from_address: str = Field(min_length=3, max_length=320)
    security: Literal["starttls", "ssl", "none"] = "starttls"

    @field_validator("host", "username", "from_address", mode="before")
    @classmethod
    def _strip(cls, v: object) -> object:
        return v.strip() if isinstance(v, str) else v

    @field_validator("username", "password")
    @classmethod
    def _single_line(cls, v: str | None) -> str | None:
        if v and ("\r" in v or "\n" in v):
            raise ValueError("Must be a single line.")
        return v

    @field_validator("from_address")
    @classmethod
    def _sender(cls, v: str) -> str:
        if "\r" in v or "\n" in v:
            raise ValueError("Must be a single line.")
        _, addr = parseaddr(v)
        local, _, domain = addr.rpartition("@")
        if not local or "." not in domain:
            raise ValueError("Enter an email address, e.g. Ai Voice Vision <no-reply@example.com> or no-reply@example.com.")
        return v


class EmailSettingsOut(BaseModel):
    # "app": saved in Settings → Email; "env": SMTP_* in backend/.env; "none": not set up.
    source: Literal["app", "env", "none"]
    host: str
    port: int
    username: str
    from_address: str
    security: Literal["starttls", "ssl", "none"]
    # A password is saved in the app (never returned).
    has_password: bool
    # SMTP_* in backend/.env is complete, so it is used when the app settings are removed.
    env_configured: bool
    # Test emails go to the signed-in admin.
    test_recipient: str


class EmailTestOut(BaseModel):
    ok: bool
    to: str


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
