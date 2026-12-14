from datetime import datetime
from typing import Literal

from pydantic import AliasChoices, BaseModel, EmailStr, Field

from app.models.user import User
from app.schemas.common import ORMModel

DEFAULT_NOTIFICATION_PREFS = {
    "os_approvals": True,
    "whatsapp_messages": True,
    "task_assignments": True,
    "call_events": True,
}


class RoleOut(ORMModel):
    name: str
    label: str
    permissions: list[str]


class UserOut(BaseModel):
    id: int
    email: str
    email_verified_at: datetime | None
    username: str | None
    name: str
    role: RoleOut
    must_change_password: bool
    has_password: bool
    password_changed_at: datetime | None
    google_linked: bool
    google_email: str | None
    avatar_url: str | None
    last_login_at: datetime | None
    created_at: datetime
    notification_prefs: dict[str, bool]

    @classmethod
    def from_user(cls, user: User) -> "UserOut":
        prefs = {**DEFAULT_NOTIFICATION_PREFS, **(user.preferences or {}).get("notifications", {})}
        return cls(
            id=user.id,
            email=user.email,
            email_verified_at=user.email_verified_at,
            username=user.username,
            name=user.name,
            role=RoleOut.model_validate(user.role),
            must_change_password=user.must_change_password,
            has_password=bool(user.password_hash),
            password_changed_at=user.password_changed_at,
            google_linked=bool(user.google_sub),
            google_email=user.google_email,
            avatar_url=user.avatar_url,
            last_login_at=user.last_login_at,
            created_at=user.created_at,
            notification_prefs=prefs,
        )


class UserBrief(ORMModel):
    id: int
    name: str
    email: str


class AuthResponse(BaseModel):
    user: UserOut
    csrf_token: str
    expires_at: datetime


class LoginRequest(BaseModel):
    # The account's email address. "email" is still accepted as the field name for older clients.
    identifier: str = Field(min_length=1, max_length=255, validation_alias=AliasChoices("identifier", "email"))
    password: str = Field(min_length=1, max_length=256)


class GoogleCredentialRequest(BaseModel):
    credential: str = Field(min_length=20, max_length=8192)


class ChangePasswordRequest(BaseModel):
    current_password: str | None = Field(default=None, max_length=256)
    new_password: str = Field(min_length=1, max_length=256)


class ProfileUpdate(BaseModel):
    name: str = Field(min_length=1, max_length=120)


class UsernameUpdate(BaseModel):
    # None (or an empty string) removes the User ID.
    username: str | None = Field(default=None, max_length=64)
    current_password: str | None = Field(default=None, max_length=256)


class NotificationPrefsUpdate(BaseModel):
    os_approvals: bool
    whatsapp_messages: bool
    task_assignments: bool
    call_events: bool


class SessionOut(BaseModel):
    id: int
    auth_method: str
    ip_address: str | None
    user_agent: str | None
    created_at: datetime
    last_seen_at: datetime
    expires_at: datetime
    current: bool


class EmailCodeRequest(BaseModel):
    # Omit (or send the current email) to verify the current address; send another address to change to it.
    email: EmailStr | None = None
    current_password: str | None = Field(default=None, max_length=256)


class EmailCodeOut(BaseModel):
    email: str
    expires_at: datetime
    resend_after_seconds: int
    # "log": development without SMTP; the code is printed in the backend log.
    delivery: Literal["email", "log"]


class EmailVerifyRequest(BaseModel):
    code: str = Field(pattern=r"^\d{6}$")


class SignInOut(BaseModel):
    id: int
    auth_method: str
    ip_address: str | None
    user_agent: str | None
    created_at: datetime
    last_seen_at: datetime
    status: str  # active | signed_out | expired
    current: bool


class AccountEventOut(BaseModel):
    id: int
    action: str
    summary: str
    created_at: datetime


class SecurityActivityOut(BaseModel):
    sign_ins: list[SignInOut]
    events: list[AccountEventOut]


class GoogleProviderOut(BaseModel):
    enabled: bool
    client_id: str | None
    ux_mode: str
    login_uri: str | None


class AuthProvidersOut(BaseModel):
    password: bool
    google: GoogleProviderOut
