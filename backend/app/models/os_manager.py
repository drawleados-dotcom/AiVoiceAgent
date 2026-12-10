from datetime import datetime
from typing import Any

from sqlalchemy import JSON, Boolean, ForeignKey, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database.base import Base, TimestampMixin, UTCDateTime, utcnow

DEFAULT_OS_PERMISSIONS = {"read": True, "create": False, "update": False, "delete": False, "automation": False}


class OsConnection(Base, TimestampMixin):
    __tablename__ = "os_connections"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    name: Mapped[str] = mapped_column(String(120), nullable=False)
    base_url: Mapped[str] = mapped_column(String(500), nullable=False)
    category: Mapped[str] = mapped_column(String(40), nullable=False, default="erp")
    description: Mapped[str] = mapped_column(Text, nullable=False, default="")
    api_notes: Mapped[str] = mapped_column(Text, nullable=False, default="")
    # none | api_key | bearer | basic
    auth_type: Mapped[str] = mapped_column(String(20), nullable=False, default="none")
    auth_header_name: Mapped[str] = mapped_column(String(80), nullable=False, default="X-API-Key")
    credentials_encrypted: Mapped[str | None] = mapped_column(Text)
    health_path: Mapped[str] = mapped_column(String(300), nullable=False, default="")
    sync_path: Mapped[str] = mapped_column(String(300), nullable=False, default="")
    # unknown | healthy | degraded | down
    status: Mapped[str] = mapped_column(String(20), nullable=False, default="unknown")
    last_checked_at: Mapped[datetime | None] = mapped_column(UTCDateTime())
    last_latency_ms: Mapped[int | None] = mapped_column(Integer)
    last_error: Mapped[str | None] = mapped_column(Text)
    # never | ok | failed
    sync_status: Mapped[str] = mapped_column(String(20), nullable=False, default="never")
    last_synced_at: Mapped[datetime | None] = mapped_column(UTCDateTime())
    permissions: Mapped[dict[str, Any]] = mapped_column(
        JSON, default=lambda: dict(DEFAULT_OS_PERMISSIONS), nullable=False
    )
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    created_by: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))

    actions: Mapped[list["OsActionRequest"]] = relationship(
        back_populates="connection", cascade="all, delete-orphan", passive_deletes=True
    )


class OsActionRequest(Base, TimestampMixin):
    __tablename__ = "os_action_requests"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    connection_id: Mapped[int] = mapped_column(
        ForeignKey("os_connections.id", ondelete="CASCADE"), index=True, nullable=False
    )
    title: Mapped[str] = mapped_column(String(200), nullable=False)
    # read_dashboard | get_report | check_status | view_records | create_task | trigger_automation | api_call
    action_type: Mapped[str] = mapped_column(String(40), nullable=False)
    method: Mapped[str] = mapped_column(String(10), nullable=False)
    path: Mapped[str] = mapped_column(String(500), nullable=False)
    payload: Mapped[dict[str, Any] | None] = mapped_column(JSON)
    source: Mapped[str] = mapped_column(String(10), nullable=False, default="manual")  # manual | ai
    instruction: Mapped[str | None] = mapped_column(Text)  # original AI instruction
    # pending | approved | rejected | executed | failed
    status: Mapped[str] = mapped_column(String(20), nullable=False, index=True)
    requires_approval: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    requested_by: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    reviewed_by: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    reviewed_at: Mapped[datetime | None] = mapped_column(UTCDateTime())
    executed_at: Mapped[datetime | None] = mapped_column(UTCDateTime())
    response_status: Mapped[int | None] = mapped_column(Integer)
    response_body: Mapped[str | None] = mapped_column(Text)
    error: Mapped[str | None] = mapped_column(Text)

    connection: Mapped[OsConnection] = relationship(back_populates="actions", lazy="joined")


class OsActionLog(Base):
    """Append-only audit trail for everything that touches an external system."""

    __tablename__ = "os_action_logs"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    connection_id: Mapped[int | None] = mapped_column(
        ForeignKey("os_connections.id", ondelete="SET NULL"), index=True
    )
    connection_name: Mapped[str] = mapped_column(String(120), nullable=False, default="")
    action_id: Mapped[int | None] = mapped_column(ForeignKey("os_action_requests.id", ondelete="SET NULL"))
    event: Mapped[str] = mapped_column(String(40), nullable=False)
    detail: Mapped[str] = mapped_column(Text, nullable=False, default="")
    success: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    user_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    created_at: Mapped[datetime] = mapped_column(UTCDateTime(), default=utcnow, index=True, nullable=False)
