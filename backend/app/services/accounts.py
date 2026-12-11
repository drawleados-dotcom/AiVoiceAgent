"""Helpers shared by the self-service account API and User ID management."""

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.errors import AppError
from app.core.security import normalize_username, validate_username
from app.database.base import utcnow
from app.models.user import User, UserSession
from app.services.activity import log_activity


def clean_username(db: Session, raw: str | None, *, exclude_user_id: int | None = None) -> str | None:
    """Normalize and validate a requested User ID. Empty means "no User ID"."""
    if raw is None or not raw.strip():
        return None
    username = normalize_username(raw)
    problem = validate_username(username)
    if problem:
        raise AppError(400, "invalid_username", problem)
    query = select(User.id).where(User.username == username)
    if exclude_user_id is not None:
        query = query.where(User.id != exclude_user_id)
    if db.scalar(query) is not None:
        raise AppError(409, "username_taken", "That User ID is already in use.")
    return username


def revoke_sessions(db: Session, user_id: int, *, keep_session_id: int | None = None) -> int:
    """Revoke a user's open sessions (optionally keeping one). Returns how many were revoked."""
    query = select(UserSession).where(UserSession.user_id == user_id, UserSession.revoked_at.is_(None))
    if keep_session_id is not None:
        query = query.where(UserSession.id != keep_session_id)
    now = utcnow()
    count = 0
    for sess in db.scalars(query):
        sess.revoked_at = now
        count += 1
    return count


def log_account_event(db: Session, *, actor_id: int | None, target_id: int, action: str, summary: str) -> None:
    """Record a change to an account. The target's Security activity tab lists these."""
    log_activity(db, "account", action, summary, user_id=actor_id, entity_type="user", entity_id=target_id)
