from datetime import datetime

from sqlalchemy import Boolean, ForeignKey, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database.base import Base, TimestampMixin, UTCDateTime, utcnow


class VoiceAgent(Base, TimestampMixin):
    __tablename__ = "voice_agents"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    name: Mapped[str] = mapped_column(String(120), nullable=False)
    instructions: Mapped[str] = mapped_column(Text, nullable=False, default="")
    greeting: Mapped[str] = mapped_column(Text, nullable=False, default="")
    language: Mapped[str] = mapped_column(String(10), nullable=False, default="en")  # en | ta
    voice: Mapped[str] = mapped_column(String(40), nullable=False, default="female")
    voice_id: Mapped[str | None] = mapped_column(String(120))  # provider-specific voice id
    is_active: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    inbound_enabled: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    inbound_number: Mapped[str | None] = mapped_column(String(40))
    outbound_enabled: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    outbound_caller_id: Mapped[str | None] = mapped_column(String(40))
    created_by: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))

    calls: Mapped[list["CallRecord"]] = relationship(back_populates="agent")


class CallRecord(Base, TimestampMixin):
    __tablename__ = "call_records"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    agent_id: Mapped[int | None] = mapped_column(
        ForeignKey("voice_agents.id", ondelete="SET NULL"), index=True
    )
    direction: Mapped[str] = mapped_column(String(10), nullable=False)  # inbound | outbound
    from_number: Mapped[str] = mapped_column(String(40), nullable=False)
    to_number: Mapped[str] = mapped_column(String(40), nullable=False)
    # queued | ringing | in_progress | completed | failed | no_answer | busy
    status: Mapped[str] = mapped_column(String(20), nullable=False, index=True)
    started_at: Mapped[datetime | None] = mapped_column(UTCDateTime(), index=True)
    ended_at: Mapped[datetime | None] = mapped_column(UTCDateTime())
    duration_seconds: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    provider: Mapped[str | None] = mapped_column(String(40))
    provider_call_id: Mapped[str | None] = mapped_column(String(120), unique=True)
    summary: Mapped[str | None] = mapped_column(Text)
    recording_url: Mapped[str | None] = mapped_column(String(500))
    # Why the call failed or ended early, in plain words.
    error: Mapped[str | None] = mapped_column(String(300))
    # WhatsApp follow-up after the call: pending | sent | failed | skipped (None: not handled yet)
    followup_status: Mapped[str | None] = mapped_column(String(20))
    followup_detail: Mapped[str | None] = mapped_column(String(300))

    agent: Mapped[VoiceAgent | None] = relationship(back_populates="calls", lazy="joined")
    transcript: Mapped[list["CallTranscript"]] = relationship(
        back_populates="call",
        cascade="all, delete-orphan",
        passive_deletes=True,
        order_by="CallTranscript.offset_ms",
    )


class CallTranscript(Base):
    __tablename__ = "call_transcripts"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    call_id: Mapped[int] = mapped_column(ForeignKey("call_records.id", ondelete="CASCADE"), index=True, nullable=False)
    speaker: Mapped[str] = mapped_column(String(20), nullable=False)  # agent | caller
    text: Mapped[str] = mapped_column(Text, nullable=False)
    offset_ms: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime(), default=utcnow, nullable=False)

    call: Mapped[CallRecord] = relationship(back_populates="transcript")
