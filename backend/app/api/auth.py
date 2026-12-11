import hmac

from fastapi import APIRouter, Depends, Form, Request, Response
from fastapi.responses import RedirectResponse
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.auth import rate_limit
from app.auth.deps import check_csrf, get_current_user, get_session, get_user_allow_password_change, load_session
from app.auth.google import GoogleIdentity, google_enabled, verify_google_credential
from app.auth.sessions import (
    auth_response,
    clear_session_cookie,
    client_ip,
    create_session,
    extend_session,
    set_session_cookie,
)
from app.core.config import settings
from app.core.errors import AppError, not_found
from app.core.security import hash_password, normalize_username, validate_password_strength, verify_password
from app.database.base import utcnow
from app.database.session import get_db
from app.models.system import ActivityLog
from app.models.user import User, UserSession
from app.schemas.auth import (
    AccountEventOut,
    AuthProvidersOut,
    AuthResponse,
    ChangePasswordRequest,
    EmailCodeOut,
    EmailCodeRequest,
    EmailVerifyRequest,
    GoogleCredentialRequest,
    GoogleProviderOut,
    LoginRequest,
    NotificationPrefsUpdate,
    ProfileUpdate,
    SecurityActivityOut,
    SessionOut,
    SignInOut,
    UserOut,
    UsernameUpdate,
)
from app.schemas.common import OkResponse
from app.services.accounts import clean_username, log_account_event, revoke_sessions
from app.services.email_verification import RESEND_AFTER, check_code, email_in_use, send_code

router = APIRouter(prefix="/auth", tags=["auth"])

_INVALID_LOGIN = "Incorrect email, User ID or password."


@router.get("/providers", response_model=AuthProvidersOut)
def providers() -> AuthProvidersOut:
    enabled = google_enabled()
    redirect = bool(settings.google_redirect_uri)
    return AuthProvidersOut(
        password=True,
        google=GoogleProviderOut(
            enabled=enabled,
            client_id=settings.google_client_id if enabled else None,
            ux_mode="redirect" if redirect else "popup",
            login_uri=settings.google_redirect_uri if (enabled and redirect) else None,
        ),
    )


@router.post("/login", response_model=AuthResponse)
def login(payload: LoginRequest, request: Request, response: Response, db: Session = Depends(get_db)) -> AuthResponse:
    identifier = payload.identifier.strip().lower()
    key = f"{client_ip(request)}|{identifier}"
    rate_limit.check(key)

    # User IDs cannot contain "@", so the two lookups never overlap.
    if "@" in identifier:
        user = db.scalar(select(User).where(User.email == identifier))
    else:
        user = db.scalar(select(User).where(User.username == normalize_username(identifier)))
    if user is None or not user.is_active or not verify_password(payload.password, user.password_hash if user else None):
        rate_limit.record_failure(key)
        raise AppError(401, "invalid_credentials", _INVALID_LOGIN)

    rate_limit.reset(key)
    sess, token = create_session(db, user, request, "password")
    set_session_cookie(response, token)
    return auth_response(sess)


def _google_user(db: Session, identity: GoogleIdentity) -> User:
    user = db.scalar(select(User).where(User.google_sub == identity.sub))
    if user is None:
        # Only pre-authorized accounts may sign in; Google sign-in never creates users.
        user = db.scalar(select(User).where(User.email == identity.email))
        if user is None or (user.google_sub and user.google_sub != identity.sub):
            raise AppError(403, "google_not_authorized", "This Google account is not authorized for AIOS.")
        user.google_sub = identity.sub
        user.google_email = identity.email
    if not user.is_active:
        raise AppError(403, "account_disabled", "This account is disabled.")
    if identity.picture:
        user.avatar_url = identity.picture
    return user


@router.post("/google", response_model=AuthResponse)
def google_login(
    payload: GoogleCredentialRequest, request: Request, response: Response, db: Session = Depends(get_db)
) -> AuthResponse:
    identity = verify_google_credential(payload.credential)
    user = _google_user(db, identity)
    sess, token = create_session(db, user, request, "google")
    set_session_cookie(response, token)
    return auth_response(sess)


@router.post("/google/callback", include_in_schema=False)
def google_redirect_callback(
    request: Request,
    credential: str = Form(...),
    g_csrf_token: str = Form(...),
    db: Session = Depends(get_db),
) -> RedirectResponse:
    """Google Identity Services redirect mode (used when GOOGLE_REDIRECT_URI is set)."""
    cookie = request.cookies.get("g_csrf_token", "")
    target = settings.frontend_url.rstrip("/")
    if not cookie or not hmac.compare_digest(cookie, g_csrf_token):
        return RedirectResponse(f"{target}/login?error=google_csrf", status_code=303)
    try:
        user = _google_user(db, verify_google_credential(credential))
    except AppError as exc:
        return RedirectResponse(f"{target}/login?error={exc.code}", status_code=303)
    _, token = create_session(db, user, request, "google")
    resp = RedirectResponse(f"{target}/", status_code=303)
    set_session_cookie(resp, token)
    return resp


@router.post("/logout", response_model=OkResponse)
def logout(request: Request, response: Response, db: Session = Depends(get_db)) -> OkResponse:
    sess = load_session(request, db)
    if sess is not None:
        check_csrf(request, sess)
        sess.revoked_at = utcnow()
        db.commit()
    clear_session_cookie(response)
    return OkResponse()


@router.get("/me", response_model=AuthResponse)
def me(sess: UserSession = Depends(get_session)) -> AuthResponse:
    return auth_response(sess)


@router.post("/refresh", response_model=AuthResponse)
def refresh(sess: UserSession = Depends(get_session), db: Session = Depends(get_db)) -> AuthResponse:
    extend_session(db, sess)
    return auth_response(sess)


@router.post("/change-password", response_model=AuthResponse)
def change_password(
    payload: ChangePasswordRequest,
    sess: UserSession = Depends(get_session),
    db: Session = Depends(get_db),
) -> AuthResponse:
    user = sess.user
    if user.password_hash and not verify_password(payload.current_password or "", user.password_hash):
        raise AppError(400, "invalid_current_password", "Current password is incorrect.")
    problem = validate_password_strength(payload.new_password)
    if problem:
        raise AppError(400, "weak_password", problem)
    if payload.current_password and payload.new_password == payload.current_password:
        raise AppError(400, "password_reused", "Choose a password different from the current one.")

    had_password = bool(user.password_hash)
    user.password_hash = hash_password(payload.new_password)
    user.password_changed_at = utcnow()
    user.must_change_password = False
    # Revoke every other session after a password change.
    revoke_sessions(db, user.id, keep_session_id=sess.id)
    log_account_event(
        db,
        actor_id=user.id,
        target_id=user.id,
        action="password_changed" if had_password else "password_set",
        summary="Password changed; other sessions were signed out." if had_password else "Password set.",
    )
    db.commit()
    return auth_response(sess)


@router.put("/username", response_model=UserOut)
def update_username(
    payload: UsernameUpdate, user: User = Depends(get_current_user), db: Session = Depends(get_db)
) -> UserOut:
    if user.password_hash and not verify_password(payload.current_password or "", user.password_hash):
        raise AppError(400, "invalid_current_password", "Current password is incorrect.")
    username = clean_username(db, payload.username, exclude_user_id=user.id)
    if username == user.username:
        return UserOut.from_user(user)
    previous = user.username
    user.username = username
    if username is None:
        summary = f"User ID {previous} removed."
    elif previous is None:
        summary = f"User ID set to {username}."
    else:
        summary = f"User ID changed from {previous} to {username}."
    log_account_event(db, actor_id=user.id, target_id=user.id, action="username_changed", summary=summary)
    db.commit()
    return UserOut.from_user(user)


@router.put("/profile", response_model=UserOut)
def update_profile(
    payload: ProfileUpdate, user: User = Depends(get_user_allow_password_change), db: Session = Depends(get_db)
) -> UserOut:
    if user.must_change_password:
        raise AppError(403, "password_change_required", "Change your temporary password to continue.")
    user.name = payload.name.strip()
    db.commit()
    return UserOut.from_user(user)


@router.put("/notification-preferences", response_model=UserOut)
def update_notification_prefs(
    payload: NotificationPrefsUpdate,
    user: User = Depends(get_user_allow_password_change),
    db: Session = Depends(get_db),
) -> UserOut:
    if user.must_change_password:
        raise AppError(403, "password_change_required", "Change your temporary password to continue.")
    user.preferences = {**(user.preferences or {}), "notifications": payload.model_dump()}
    db.commit()
    return UserOut.from_user(user)


@router.get("/sessions", response_model=list[SessionOut])
def list_sessions(sess: UserSession = Depends(get_session), db: Session = Depends(get_db)) -> list[SessionOut]:
    now = utcnow()
    rows = db.scalars(
        select(UserSession)
        .where(UserSession.user_id == sess.user_id, UserSession.revoked_at.is_(None), UserSession.expires_at > now)
        .order_by(UserSession.last_seen_at.desc())
    )
    return [
        SessionOut(
            id=s.id,
            auth_method=s.auth_method,
            ip_address=s.ip_address,
            user_agent=s.user_agent,
            created_at=s.created_at,
            last_seen_at=s.last_seen_at,
            expires_at=s.expires_at,
            current=s.id == sess.id,
        )
        for s in rows
    ]


@router.delete("/sessions/{session_id}", response_model=OkResponse)
def revoke_session(session_id: int, sess: UserSession = Depends(get_session), db: Session = Depends(get_db)) -> OkResponse:
    target = db.get(UserSession, session_id)
    if target is None or target.user_id != sess.user_id:
        raise not_found("Session")
    if target.id == sess.id:
        raise AppError(400, "current_session", "Use sign out to end the current session.")
    target.revoked_at = utcnow()
    db.commit()
    return OkResponse()


@router.post("/email/send-code", response_model=EmailCodeOut)
def send_email_code(
    payload: EmailCodeRequest, user: User = Depends(get_current_user), db: Session = Depends(get_db)
) -> EmailCodeOut:
    target = (payload.email or user.email).strip().lower()
    if target == user.email:
        if user.email_verified_at is not None:
            raise AppError(400, "already_verified", "This email is already verified.")
    else:
        # Changing the sign-in email: confirm it's really the account owner.
        if user.password_hash and not verify_password(payload.current_password or "", user.password_hash):
            raise AppError(400, "invalid_current_password", "Current password is incorrect.")
        if email_in_use(db, target, exclude_user_id=user.id):
            raise AppError(409, "email_taken", "Another account already uses this email.")
    verification, delivery = send_code(db, user, target)
    return EmailCodeOut(
        email=target,
        expires_at=verification.expires_at,
        resend_after_seconds=int(RESEND_AFTER.total_seconds()),
        delivery=delivery,
    )


@router.post("/email/verify", response_model=UserOut)
def verify_email_code(
    payload: EmailVerifyRequest, user: User = Depends(get_current_user), db: Session = Depends(get_db)
) -> UserOut:
    verification = check_code(db, user, payload.code)
    if verification.email != user.email:
        if email_in_use(db, verification.email, exclude_user_id=user.id):
            db.commit()
            raise AppError(409, "email_taken", "Another account already uses this email.")
        action, summary = "email_changed", f"Email changed from {user.email} to {verification.email} and verified."
        user.email = verification.email
    else:
        action, summary = "email_verified", f"Email {user.email} verified."
    user.email_verified_at = utcnow()
    log_account_event(db, actor_id=user.id, target_id=user.id, action=action, summary=summary)
    db.commit()
    return UserOut.from_user(user)


@router.post("/sessions/revoke-others", response_model=OkResponse)
def revoke_other_sessions(sess: UserSession = Depends(get_session), db: Session = Depends(get_db)) -> OkResponse:
    count = revoke_sessions(db, sess.user_id, keep_session_id=sess.id)
    if count:
        log_account_event(
            db,
            actor_id=sess.user_id,
            target_id=sess.user_id,
            action="sessions_revoked",
            summary=f"Signed out {count} other session{'s' if count != 1 else ''}.",
        )
    db.commit()
    return OkResponse()


@router.get("/security-activity", response_model=SecurityActivityOut)
def security_activity(sess: UserSession = Depends(get_session), db: Session = Depends(get_db)) -> SecurityActivityOut:
    now = utcnow()
    sessions = db.scalars(
        select(UserSession).where(UserSession.user_id == sess.user_id).order_by(UserSession.created_at.desc()).limit(25)
    )
    sign_ins = []
    for s in sessions:
        if s.revoked_at is not None:
            status = "signed_out"
        elif s.expires_at <= now or s.absolute_expires_at <= now:
            status = "expired"
        else:
            status = "active"
        sign_ins.append(
            SignInOut(
                id=s.id,
                auth_method=s.auth_method,
                ip_address=s.ip_address,
                user_agent=s.user_agent,
                created_at=s.created_at,
                last_seen_at=s.last_seen_at,
                status=status,
                current=s.id == sess.id,
            )
        )
    logs = db.scalars(
        select(ActivityLog)
        .where(
            ActivityLog.module == "account",
            ActivityLog.entity_type == "user",
            ActivityLog.entity_id == sess.user_id,
        )
        .order_by(ActivityLog.id.desc())
        .limit(30)
    )
    events = [AccountEventOut(id=e.id, action=e.action, summary=e.summary, created_at=e.created_at) for e in logs]
    return SecurityActivityOut(sign_ins=sign_ins, events=events)


@router.post("/google/link", response_model=UserOut)
def link_google(
    payload: GoogleCredentialRequest, sess: UserSession = Depends(get_session), db: Session = Depends(get_db)
) -> UserOut:
    user = sess.user
    identity = verify_google_credential(payload.credential)
    if identity.email != user.email:
        raise AppError(400, "google_email_mismatch", "The Google account email must match your AIOS email.")
    existing = db.scalar(select(User).where(User.google_sub == identity.sub, User.id != user.id))
    if existing is not None:
        raise AppError(409, "google_already_linked", "This Google account is linked to another user.")
    user.google_sub = identity.sub
    user.google_email = identity.email
    if identity.picture:
        user.avatar_url = identity.picture
    log_account_event(db, actor_id=user.id, target_id=user.id, action="google_linked", summary=f"Google account {identity.email} linked.")
    db.commit()
    return UserOut.from_user(user)


@router.delete("/google/link", response_model=UserOut)
def unlink_google(sess: UserSession = Depends(get_session), db: Session = Depends(get_db)) -> UserOut:
    user = sess.user
    if not user.password_hash:
        raise AppError(400, "no_password", "Set a password before unlinking Google, or you will be locked out.")
    log_account_event(
        db, actor_id=user.id, target_id=user.id, action="google_unlinked", summary=f"Google account {user.google_email} unlinked."
    )
    user.google_sub = None
    user.google_email = None
    db.commit()
    return UserOut.from_user(user)
