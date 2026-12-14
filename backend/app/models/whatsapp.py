from datetime import datetime

from sqlalchemy import JSON, Boolean, ForeignKey, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database.base import Base, TimestampMixin, UTCDateTime, utcnow


class WaContact(Base, TimestampMixin):
    __tablename__ = "wa_contacts"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    wa_id: Mapped[str] = mapped_column(String(32), unique=True, index=True, nullable=False)  # E.164 digits
    name: Mapped[str] = mapped_column(String(120), nullable=False, default="")
    notes: Mapped[str] = mapped_column(Text, nullable=False, default="")
    tags: Mapped[list[str]] = mapped_column(JSON, default=list, nullable=False)

    conversation: Mapped["WaConversation | None"] = relationship(
        back_populates="contact", cascade="all, delete-orphan", passive_deletes=True, uselist=False
    )


class WaConversation(Base, TimestampMixin):
    __tablename__ = "wa_conversations"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    contact_id: Mapped[int] = mapped_column(
        ForeignKey("wa_contacts.id", ondelete="CASCADE"), unique=True, nullable=False
    )
    status: Mapped[str] = mapped_column(String(20), nullable=False, default="open")  # open | closed
    assigned_user_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), index=True)
    ai_reply_enabled: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    unread_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    last_message_at: Mapped[datetime | None] = mapped_column(UTCDateTime(), index=True)
    last_message_preview: Mapped[str] = mapped_column(String(200), nullable=False, default="")
    last_inbound_at: Mapped[datetime | None] = mapped_column(UTCDateTime())

    contact: Mapped[WaContact] = relationship(back_populates="conversation", lazy="joined")
    messages: Mapped[list["WaMessage"]] = relationship(
        back_populates="conversation", cascade="all, delete-orphan", passive_deletes=True, order_by="WaMessage.id"
    )


class WaMessage(Base):
    __tablename__ = "wa_messages"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    conversation_id: Mapped[int] = mapped_column(
        ForeignKey("wa_conversations.id", ondelete="CASCADE"), index=True, nullable=False
    )
    direction: Mapped[str] = mapped_column(String(10), nullable=False)  # inbound | outbound
    msg_type: Mapped[str] = mapped_column(String(20), nullable=False, default="text")
    body: Mapped[str] = mapped_column(Text, nullable=False, default="")
    wa_message_id: Mapped[str | None] = mapped_column(String(128), unique=True, index=True)
    # received | sending | sent | delivered | read | failed
    status: Mapped[str] = mapped_column(String(20), nullable=False)
    error: Mapped[str | None] = mapped_column(Text)
    sent_by_user_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    is_automated: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime(), default=utcnow, nullable=False)
    status_updated_at: Mapped[datetime | None] = mapped_column(UTCDateTime())

    conversation: Mapped[WaConversation] = relationship(back_populates="messages")


class WaTemplate(Base, TimestampMixin):
    __tablename__ = "wa_templates"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    name: Mapped[str] = mapped_column(String(120), nullable=False)
    language: Mapped[str] = mapped_column(String(10), nullable=False, default="en")
    category: Mapped[str] = mapped_column(String(20), nullable=False, default="utility")
    header: Mapped[str] = mapped_column(String(200), nullable=False, default="")
    body: Mapped[str] = mapped_column(Text, nullable=False)
    footer: Mapped[str] = mapped_column(String(200), nullable=False, default="")
    # draft | approved (approved = exists with this name on the WhatsApp Business Account)
    status: Mapped[str] = mapped_column(String(20), nullable=False, default="draft")


class WaAutomationRule(Base, TimestampMixin):
    __tablename__ = "wa_automation_rules"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    name: Mapped[str] = mapped_column(String(120), nullable=False)
    trigger_type: Mapped[str] = mapped_column(String(20), nullable=False, default="keyword")  # keyword | any | first_message
    match_type: Mapped[str] = mapped_column(String(20), nullable=False, default="contains")  # contains | exact | starts_with
    keywords: Mapped[list[str]] = mapped_column(JSON, default=list, nullable=False)
    response_type: Mapped[str] = mapped_column(String(20), nullable=False, default="text")  # text | ai | call
    response_text: Mapped[str] = mapped_column(Text, nullable=False, default="")
    # response_type "call": this voice agent calls the contact back.
    call_agent_id: Mapped[int | None] = mapped_column(ForeignKey("voice_agents.id", ondelete="SET NULL"))
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    priority: Mapped[int] = mapped_column(Integer, default=100, nullable=False)
