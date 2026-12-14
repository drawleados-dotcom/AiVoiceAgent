"""Independent voice builder storage. Never references legacy voice records."""
from typing import Any
from sqlalchemy import ForeignKey, Integer, JSON, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column
from app.database.base import Base, TimestampMixin


class NewVoiceAgent(Base, TimestampMixin):
    __tablename__ = "new_voice_agents"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    owner_id: Mapped[int] = mapped_column(ForeignKey("users.id"), index=True)
    config: Mapped[dict[str, Any]] = mapped_column(JSON)


class NewVoiceDocument(Base, TimestampMixin):
    __tablename__ = "new_voice_documents"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    agent_id: Mapped[int] = mapped_column(ForeignKey("new_voice_agents.id", ondelete="CASCADE"), index=True)
    name: Mapped[str] = mapped_column(String(200))
    content: Mapped[str] = mapped_column(Text)


class NewVoiceRun(Base, TimestampMixin):
    __tablename__ = "new_voice_runs"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    agent_id: Mapped[int] = mapped_column(ForeignKey("new_voice_agents.id", ondelete="CASCADE"), index=True)
    kind: Mapped[str] = mapped_column(String(30))
    data: Mapped[dict[str, Any]] = mapped_column(JSON)


class NewVoiceMemory(Base, TimestampMixin):
    __tablename__ = "new_voice_memories"
    __table_args__ = (UniqueConstraint("agent_id", "customer_key"),)
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    agent_id: Mapped[int] = mapped_column(ForeignKey("new_voice_agents.id", ondelete="CASCADE"), index=True)
    customer_key: Mapped[str] = mapped_column(String(120))
    content: Mapped[str] = mapped_column(Text)
