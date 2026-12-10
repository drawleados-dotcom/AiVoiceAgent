import hmac
from collections.abc import Callable
from datetime import timedelta

from fastapi import Depends, Request
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.auth.sessions import extend_session
from app.core.config import settings
from app.core.errors import AppError
from app.core.security import hash_token
from app.database.base import utcnow
from app.database.session import get_db
from app.models.user import User, UserSession

SAFE_METHODS = {"GET", "HEAD", "OPTIONS"}
_SLIDE_EVERY = timedelta(seconds=60)


def load_session(request: Request, db: Session) -> UserSession | None:
    token = request.cookies.get(settings.session_cookie_name)
    if not token:
        return None
    sess = db.scalar(select(UserSession).where(UserSession.token_hash == hash_token(token)))
    now = utcnow()
    if (
        sess is None
        or sess.revoked_at is not None
        or sess.expires_at <= now
        or sess.absolute_expires_at <= now
        or not sess.user.is_active
    ):
        return None
    return sess


def check_csrf(request: Request, sess: UserSession) -> None:
    if request.method in SAFE_METHODS:
        return
    header = request.headers.get("x-csrf-token", "")
    if not header or not hmac.compare_digest(header, sess.csrf_token):
        raise AppError(403, "csrf_failed", "Security token missing or invalid. Reload the page and try again.")


def get_session(request: Request, db: Session = Depends(get_db)) -> UserSession:
    sess = load_session(request, db)
    if sess is None:
        raise AppError(401, "not_authenticated", "Your session has expired. Sign in again.")
    check_csrf(request, sess)
    if utcnow() - sess.last_seen_at > _SLIDE_EVERY:
        extend_session(db, sess)
    return sess


def get_user_allow_password_change(sess: UserSession = Depends(get_session)) -> User:
    return sess.user


def get_current_user(user: User = Depends(get_user_allow_password_change)) -> User:
    if user.must_change_password:
        raise AppError(403, "password_change_required", "Change your temporary password to continue.")
    return user


def require_permission(permission: str) -> Callable[..., User]:
    def dependency(user: User = Depends(get_current_user)) -> User:
        if not user.has_permission(permission):
            raise AppError(403, "forbidden", "You do not have permission to perform this action.")
        return user

    return dependency
