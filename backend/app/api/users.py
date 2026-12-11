"""User ID management: create sign-in accounts for other people and control them.

Requires `users.manage` (Super Admin). Self-service changes live in /auth.
"""

from fastapi import APIRouter, Depends, Response
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.auth.deps import require_permission
from app.auth.permissions import SUPER_ADMIN_ROLE, USERS_MANAGE
from app.core.config import settings
from app.core.errors import AppError, not_found
from app.core.security import hash_password, validate_password_strength
from app.database.base import utcnow
from app.database.session import get_db
from app.models.user import Role, User
from app.schemas.auth import RoleOut
from app.schemas.users import ManagedUserCreate, ManagedUserOut, ManagedUserUpdate, PasswordResetRequest
from app.services.accounts import clean_username, log_account_event, revoke_sessions

router = APIRouter(prefix="/admin", tags=["users"])

Manage = Depends(require_permission(USERS_MANAGE))


def _label(user: User) -> str:
    return user.username or user.email


def _get_user(db: Session, user_id: int) -> User:
    user = db.get(User, user_id)
    if user is None:
        raise not_found("User")
    return user


def _get_role(db: Session, name: str) -> Role:
    role = db.scalar(select(Role).where(Role.name == name))
    if role is None:
        raise AppError(400, "invalid_role", "Unknown role.")
    return role


def _strong_password(password: str) -> str:
    problem = validate_password_strength(password)
    if problem:
        raise AppError(400, "weak_password", problem)
    return password


def _ensure_other_super_admin(db: Session, user: User) -> None:
    """Refuse a change that would leave no active Super Admin."""
    if user.role.name != SUPER_ADMIN_ROLE or not user.is_active:
        return
    others = db.scalar(
        select(func.count(User.id))
        .join(Role, User.role_id == Role.id)
        .where(Role.name == SUPER_ADMIN_ROLE, User.is_active.is_(True), User.id != user.id)
    )
    if not others:
        raise AppError(400, "last_super_admin", "At least one active Super Admin must remain.")


@router.get("/roles", response_model=list[RoleOut])
def list_roles(_: User = Manage, db: Session = Depends(get_db)) -> list[Role]:
    return list(db.scalars(select(Role).order_by(Role.id)))


@router.get("/users", response_model=list[ManagedUserOut])
def list_managed_users(_: User = Manage, db: Session = Depends(get_db)) -> list[ManagedUserOut]:
    users = db.scalars(select(User).order_by(User.is_active.desc(), User.name))
    return [ManagedUserOut.from_user(u) for u in users]


@router.post("/users", response_model=ManagedUserOut, status_code=201)
def create_managed_user(payload: ManagedUserCreate, admin: User = Manage, db: Session = Depends(get_db)) -> ManagedUserOut:
    email = payload.email.strip().lower()
    if db.scalar(select(User.id).where(User.email == email)) is not None:
        raise AppError(409, "email_taken", "An account with this email already exists.")
    username = clean_username(db, payload.username)
    role = _get_role(db, payload.role)
    user = User(
        email=email,
        name=payload.name.strip(),
        username=username,
        role_id=role.id,
        password_hash=hash_password(_strong_password(payload.temporary_password)),
        password_changed_at=utcnow(),
        must_change_password=True,
        is_active=True,
        preferences={},
    )
    db.add(user)
    db.flush()
    log_account_event(
        db, actor_id=admin.id, target_id=user.id, action="user_created", summary=f"Account created by {admin.name} as {role.label}."
    )
    db.commit()
    db.refresh(user)
    return ManagedUserOut.from_user(user)


@router.patch("/users/{user_id}", response_model=ManagedUserOut)
def update_managed_user(
    user_id: int, payload: ManagedUserUpdate, admin: User = Manage, db: Session = Depends(get_db)
) -> ManagedUserOut:
    user = _get_user(db, user_id)
    sent = payload.model_fields_set
    changes: list[str] = []

    if "name" in sent and payload.name is not None and payload.name.strip() != user.name:
        user.name = payload.name.strip()
        changes.append("name updated")

    if "username" in sent:
        username = clean_username(db, payload.username, exclude_user_id=user.id)
        if username != user.username:
            user.username = username
            changes.append(f"User ID set to {username}" if username else "User ID removed")

    if "role" in sent and payload.role is not None and payload.role != user.role.name:
        if user.id == admin.id:
            raise AppError(400, "self_role", "You can't change your own role.")
        _ensure_other_super_admin(db, user)
        role = _get_role(db, payload.role)
        user.role_id = role.id
        user.role = role
        changes.append(f"role changed to {role.label}")

    if "is_active" in sent and payload.is_active is not None and payload.is_active != user.is_active:
        if user.id == admin.id:
            raise AppError(400, "self_disable", "You can't disable your own account.")
        if not payload.is_active:
            _ensure_other_super_admin(db, user)
            revoke_sessions(db, user.id)
        user.is_active = payload.is_active
        changes.append("account enabled" if payload.is_active else "account disabled and signed out")

    if changes:
        summary = f"{admin.name}: " + "; ".join(changes) + "."
        log_account_event(db, actor_id=admin.id, target_id=user.id, action="user_updated", summary=summary)
        db.commit()
    return ManagedUserOut.from_user(user)


@router.post("/users/{user_id}/reset-password", response_model=ManagedUserOut)
def reset_managed_user_password(
    user_id: int, payload: PasswordResetRequest, admin: User = Manage, db: Session = Depends(get_db)
) -> ManagedUserOut:
    user = _get_user(db, user_id)
    if user.id == admin.id:
        raise AppError(400, "self_reset", "Change your own password in Account → Password.")
    user.password_hash = hash_password(_strong_password(payload.temporary_password))
    user.password_changed_at = utcnow()
    user.must_change_password = True
    revoke_sessions(db, user.id)
    log_account_event(
        db,
        actor_id=admin.id,
        target_id=user.id,
        action="password_reset",
        summary=f"Temporary password issued by {admin.name}; all sessions were signed out.",
    )
    db.commit()
    return ManagedUserOut.from_user(user)


@router.delete("/users/{user_id}", status_code=204)
def delete_managed_user(user_id: int, admin: User = Manage, db: Session = Depends(get_db)) -> Response:
    user = _get_user(db, user_id)
    if user.id == admin.id:
        raise AppError(400, "self_delete", "You can't delete your own account.")
    if user.email == settings.admin_email.strip().lower():
        raise AppError(
            400, "bootstrap_admin", "This account is set as ADMIN_EMAIL in backend/.env. Disable it instead, or change ADMIN_EMAIL first."
        )
    _ensure_other_super_admin(db, user)
    summary = f"{admin.name} deleted the account for {_label(user)}."
    db.delete(user)
    # The target is gone, so record the deletion against the admin who did it.
    log_account_event(db, actor_id=admin.id, target_id=admin.id, action="user_deleted", summary=summary)
    db.commit()
    return Response(status_code=204)
