"""User ID management (Super Admin)."""

from datetime import datetime

from pydantic import BaseModel, EmailStr, Field

from app.core.config import settings
from app.models.user import User
from app.schemas.auth import RoleOut


class ManagedUserOut(BaseModel):
    id: int
    email: str
    email_verified: bool
    username: str | None
    name: str
    role: RoleOut
    is_active: bool
    has_password: bool
    must_change_password: bool
    google_linked: bool
    last_login_at: datetime | None
    created_at: datetime
    # The ADMIN_EMAIL account is re-created at startup, so it cannot be deleted.
    is_bootstrap_admin: bool

    @classmethod
    def from_user(cls, user: User) -> "ManagedUserOut":
        return cls(
            id=user.id,
            email=user.email,
            email_verified=user.email_verified_at is not None,
            username=user.username,
            name=user.name,
            role=RoleOut.model_validate(user.role),
            is_active=user.is_active,
            has_password=bool(user.password_hash),
            must_change_password=user.must_change_password,
            google_linked=bool(user.google_sub),
            last_login_at=user.last_login_at,
            created_at=user.created_at,
            is_bootstrap_admin=user.email == settings.admin_email.strip().lower(),
        )


class ManagedUserCreate(BaseModel):
    email: EmailStr
    name: str = Field(min_length=1, max_length=120)
    username: str | None = Field(default=None, max_length=64)
    role: str = Field(min_length=1, max_length=50)
    temporary_password: str = Field(min_length=1, max_length=256)


class ManagedUserUpdate(BaseModel):
    """Only the fields that are sent are changed; send `username: null` to remove it."""

    name: str | None = Field(default=None, min_length=1, max_length=120)
    username: str | None = Field(default=None, max_length=64)
    role: str | None = Field(default=None, min_length=1, max_length=50)
    is_active: bool | None = None


class PasswordResetRequest(BaseModel):
    temporary_password: str = Field(min_length=1, max_length=256)
