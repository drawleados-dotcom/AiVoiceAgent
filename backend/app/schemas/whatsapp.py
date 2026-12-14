import re
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field, field_validator

from app.schemas.common import ORMModel

_TEMPLATE_NAME = re.compile(r"^[a-z0-9_]{1,120}$")


def normalize_wa_id(value: str) -> str:
    digits = re.sub(r"[\s\-()+]", "", value or "")
    if not digits.isdigit() or not 7 <= len(digits) <= 15:
        raise ValueError("Enter the number in international format, e.g. +91 98765 43210.")
    return digits


class WaContactIn(BaseModel):
    wa_id: str = Field(min_length=7, max_length=32)
    name: str = Field(default="", max_length=120)
    notes: str = Field(default="", max_length=5_000)
    tags: list[str] = Field(default_factory=list, max_length=20)

    @field_validator("wa_id")
    @classmethod
    def _wa(cls, v: str) -> str:
        return normalize_wa_id(v)

    @field_validator("tags")
    @classmethod
    def _tags(cls, v: list[str]) -> list[str]:
        return sorted({t.strip()[:40] for t in v if t.strip()})


class WaContactOut(ORMModel):
    id: int
    wa_id: str
    name: str
    notes: str
    tags: list[str]
    created_at: datetime
    conversation_id: int | None = None


class WaMessageOut(ORMModel):
    id: int
    conversation_id: int
    direction: str
    msg_type: str
    body: str
    status: str
    error: str | None
    is_automated: bool
    sent_by_user_id: int | None
    created_at: datetime
    status_updated_at: datetime | None


class WaConversationOut(BaseModel):
    id: int
    contact: WaContactOut
    status: str
    assigned_user_id: int | None
    assigned_user_name: str | None
    ai_reply_enabled: bool
    unread_count: int
    last_message_at: datetime | None
    last_message_preview: str
    within_service_window: bool


class WaConversationDetail(WaConversationOut):
    messages: list[WaMessageOut]


class WaConversationUpdate(BaseModel):
    status: Literal["open", "closed"] | None = None
    assigned_user_id: int | None = None
    ai_reply_enabled: bool | None = None


class WaSendRequest(BaseModel):
    conversation_id: int | None = None
    contact_id: int | None = None
    body: str = Field(default="", max_length=4096)
    template_id: int | None = None


class WaTemplateIn(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    language: str = Field(default="en", min_length=2, max_length=10)
    category: Literal["marketing", "utility", "authentication"] = "utility"
    header: str = Field(default="", max_length=60)
    body: str = Field(min_length=1, max_length=1024)
    footer: str = Field(default="", max_length=60)
    status: Literal["draft", "approved"] = "draft"

    @field_validator("name")
    @classmethod
    def _name(cls, v: str) -> str:
        v = v.strip().lower()
        if not _TEMPLATE_NAME.match(v):
            raise ValueError("Use lowercase letters, numbers and underscores only.")
        return v


class WaTemplateOut(WaTemplateIn, ORMModel):
    id: int
    created_at: datetime
    updated_at: datetime


class WaRuleIn(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    trigger_type: Literal["keyword", "any", "first_message"] = "keyword"
    match_type: Literal["contains", "exact", "starts_with"] = "contains"
    keywords: list[str] = Field(default_factory=list, max_length=50)
    # "call": the voice agent in call_agent_id phones the contact (response_text, if set, is sent first).
    response_type: Literal["text", "ai", "call"] = "text"
    response_text: str = Field(default="", max_length=4096)
    call_agent_id: int | None = None
    is_active: bool = True
    priority: int = Field(default=100, ge=0, le=10_000)

    @field_validator("keywords")
    @classmethod
    def _kw(cls, v: list[str]) -> list[str]:
        return [k.strip()[:100] for k in v if k.strip()]


class WaRuleOut(WaRuleIn, ORMModel):
    id: int
    created_at: datetime


class WaStatusOut(BaseModel):
    state: Literal["not_configured", "unverified", "connected", "error"]
    config: dict[str, bool]
    can_send: bool
    can_receive: bool
    verified_at: str | None
    display_phone_number: str | None
    verified_name: str | None
    last_error: str | None
    webhook_url: str
    api_version: str


class ActivityOut(ORMModel):
    id: int
    module: str
    action: str
    summary: str
    entity_type: str | None
    entity_id: int | None
    user_id: int | None
    created_at: datetime
