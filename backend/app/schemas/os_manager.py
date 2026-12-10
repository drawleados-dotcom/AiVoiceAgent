from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, Field

from app.schemas.common import ORMModel

AuthType = Literal["none", "api_key", "bearer", "basic"]
ActionType = Literal[
    "read_dashboard", "get_report", "check_status", "view_records", "create_task", "trigger_automation", "api_call"
]
Method = Literal["GET", "POST", "PUT", "PATCH", "DELETE"]


class OsPermissions(BaseModel):
    read: bool = True
    create: bool = False
    update: bool = False
    delete: bool = False
    automation: bool = False


class OsCredentialsIn(BaseModel):
    """Write-only. Empty fields keep the stored value."""

    api_key: str | None = Field(default=None, max_length=2000)
    token: str | None = Field(default=None, max_length=4000)
    username: str | None = Field(default=None, max_length=200)
    password: str | None = Field(default=None, max_length=500)


class OsConnectionIn(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    base_url: str = Field(min_length=8, max_length=500)
    category: str = Field(default="erp", max_length=40)
    description: str = Field(default="", max_length=2000)
    api_notes: str = Field(default="", max_length=10_000)
    auth_type: AuthType = "none"
    auth_header_name: str = Field(default="X-API-Key", max_length=80)
    credentials: OsCredentialsIn | None = None
    health_path: str = Field(default="", max_length=300)
    sync_path: str = Field(default="", max_length=300)
    permissions: OsPermissions = Field(default_factory=OsPermissions)
    is_active: bool = True


class OsConnectionOut(ORMModel):
    id: int
    name: str
    base_url: str
    category: str
    description: str
    api_notes: str
    auth_type: str
    auth_header_name: str
    has_credentials: bool = False
    health_path: str
    sync_path: str
    status: str
    last_checked_at: datetime | None
    last_latency_ms: int | None
    last_error: str | None
    sync_status: str
    last_synced_at: datetime | None
    permissions: dict[str, Any]
    is_active: bool
    created_at: datetime


class OsActionCreate(BaseModel):
    connection_id: int
    title: str = Field(min_length=1, max_length=200)
    action_type: ActionType = "api_call"
    method: Method = "GET"
    path: str = Field(min_length=1, max_length=500)
    payload: dict[str, Any] | list[Any] | None = None


class OsAiPlanRequest(BaseModel):
    connection_id: int
    instruction: str = Field(min_length=3, max_length=4000)


class OsActionReview(BaseModel):
    confirm: bool = False
    confirm_text: str | None = Field(default=None, max_length=20)


class OsActionOut(ORMModel):
    id: int
    connection_id: int
    connection_name: str | None = None
    title: str
    action_type: str
    method: str
    path: str
    payload: Any | None
    source: str
    instruction: str | None
    status: str
    requires_approval: bool
    requested_by: int | None
    reviewed_by: int | None
    reviewed_at: datetime | None
    executed_at: datetime | None
    response_status: int | None
    response_body: str | None
    error: str | None
    created_at: datetime


class OsLogOut(ORMModel):
    id: int
    connection_id: int | None
    connection_name: str
    action_id: int | None
    event: str
    detail: str
    success: bool
    user_id: int | None
    created_at: datetime


class OsOverview(BaseModel):
    total: int
    healthy: int
    down: int
    unknown: int
    pending_approvals: int
    executed_24h: int
