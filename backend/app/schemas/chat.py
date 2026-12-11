from datetime import datetime
from typing import Any

from pydantic import BaseModel, Field, field_validator

from app.schemas.common import ORMModel

MAX_ATTACHMENTS = 3
MAX_ATTACHMENT_CHARS = 100_000


class Attachment(BaseModel):
    name: str = Field(min_length=1, max_length=200)
    size: int = Field(ge=0)
    content: str = Field(max_length=MAX_ATTACHMENT_CHARS)


class ConversationOut(ORMModel):
    id: int
    title: str
    created_at: datetime
    updated_at: datetime
    last_message_at: datetime


class ChatMessageOut(BaseModel):
    id: int
    conversation_id: int
    role: str
    content: str
    status: str
    provider: str | None
    model: str | None
    attachments: list[dict[str, Any]]
    error: str | None
    created_at: datetime

    @classmethod
    def from_model(cls, m: Any) -> "ChatMessageOut":
        return cls(
            id=m.id,
            conversation_id=m.conversation_id,
            role=m.role,
            content=m.content,
            status=m.status,
            provider=m.provider,
            model=m.model,
            # Never echo full attachment contents back; names and sizes are enough for the UI.
            attachments=[{"name": a.get("name"), "size": a.get("size")} for a in (m.attachments or [])],
            error=m.error,
            created_at=m.created_at,
        )


class ConversationDetail(ConversationOut):
    messages: list[ChatMessageOut]


class ConversationCreate(BaseModel):
    title: str = Field(default="New chat", min_length=1, max_length=200)


class ConversationUpdate(BaseModel):
    title: str = Field(min_length=1, max_length=200)


class ChatRequest(BaseModel):
    conversation_id: int | None = None
    message: str = Field(default="", max_length=32_000)
    attachments: list[Attachment] = Field(default_factory=list)
    regenerate: bool = False
    # Voice conversation: the reply is read aloud, so ask for short spoken sentences.
    voice: bool = False

    @field_validator("attachments")
    @classmethod
    def _limit(cls, v: list[Attachment]) -> list[Attachment]:
        if len(v) > MAX_ATTACHMENTS:
            raise ValueError(f"At most {MAX_ATTACHMENTS} attachments are allowed.")
        return v


class ChatStatusOut(BaseModel):
    configured: bool
    provider: str | None
    label: str | None
    model: str | None


class SpeechRequest(BaseModel):
    """One clip of a spoken reply (the client splits long replies into sentences)."""

    text: str = Field(min_length=1, max_length=2_000)
