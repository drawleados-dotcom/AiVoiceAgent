from datetime import timedelta

from fastapi import Request, Response
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.security import hash_token, new_token
from app.database.base import utcnow
from app.models.user import User, UserSession
from app.schemas.auth import AuthResponse, UserOut


def client_ip(request: Request) -> str | None:
    # Behind nginx, uvicorn --proxy-headers sets request.client from X-Forwarded-For.
    return request.client.host if request.client else None


def create_session(db: Session, user: User, request: Request, method: str) -> tuple[UserSession, str]:
    token = new_token(32)
    now = utcnow()
    absolute = now + timedelta(hours=settings.session_absolute_hours)
    sess = UserSession(
        user_id=user.id,
        token_hash=hash_token(token),
        csrf_token=new_token(24),
        auth_method=method,
        ip_address=client_ip(request),
        user_agent=(request.headers.get("user-agent") or "")[:300] or None,
        created_at=now,
        last_seen_at=now,
        expires_at=min(now + timedelta(minutes=settings.session_idle_minutes), absolute),
        absolute_expires_at=absolute,
    )
    user.last_login_at = now
    db.add(sess)
    db.commit()
    db.refresh(sess)
    return sess, token


def set_session_cookie(response: Response, token: str) -> None:
    response.set_cookie(
        key=settings.session_cookie_name,
        value=token,
        max_age=settings.session_absolute_hours * 3600,
        httponly=True,
        secure=settings.secure_cookies,
        samesite="lax",
        path="/",
    )


def clear_session_cookie(response: Response) -> None:
    response.delete_cookie(
        key=settings.session_cookie_name,
        path="/",
        httponly=True,
        secure=settings.secure_cookies,
        samesite="lax",
    )


def auth_response(sess: UserSession) -> AuthResponse:
    return AuthResponse(user=UserOut.from_user(sess.user), csrf_token=sess.csrf_token, expires_at=sess.expires_at)


def extend_session(db: Session, sess: UserSession) -> None:
    now = utcnow()
    sess.last_seen_at = now
    sess.expires_at = min(now + timedelta(minutes=settings.session_idle_minutes), sess.absolute_expires_at)
    db.commit()
