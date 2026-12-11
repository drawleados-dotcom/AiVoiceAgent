"""One-time email codes: prove ownership of an address before it is marked verified
(or before a user's sign-in email is changed to it)."""

import hashlib
import hmac
import logging
import secrets
from datetime import timedelta

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.errors import AppError
from app.database.base import utcnow
from app.integrations.email import EmailDeliveryError, send_email
from app.models.user import EmailVerification, User
from app.services.email_settings import active_config

log = logging.getLogger("aios.email")

CODE_TTL = timedelta(minutes=10)
RESEND_AFTER = timedelta(seconds=60)
MAX_CODES_PER_HOUR = 5
MAX_ATTEMPTS = 5


def _code_hash(user_id: int, email: str, code: str) -> str:
    message = f"{user_id}:{email}:{code}".encode()
    return hmac.new(settings.secret_key.encode(), message, hashlib.sha256).hexdigest()


def email_in_use(db: Session, email: str, *, exclude_user_id: int) -> bool:
    return db.scalar(select(User.id).where(User.email == email, User.id != exclude_user_id)) is not None


def send_code(db: Session, user: User, email: str) -> tuple[EmailVerification, str]:
    """Create a code for `email` and deliver it. Returns (verification, delivery) where
    delivery is "email", or "log" in development when SMTP is not configured."""
    smtp, _source = active_config(db)
    if not smtp.enabled and settings.is_production:
        raise AppError(
            503, "email_not_configured", "Email delivery isn't set up yet. An admin can set it up in Settings → Email."
        )

    now = utcnow()
    last = db.scalar(
        select(EmailVerification).where(EmailVerification.user_id == user.id).order_by(EmailVerification.id.desc()).limit(1)
    )
    if last is not None and now - last.created_at < RESEND_AFTER:
        wait = int((RESEND_AFTER - (now - last.created_at)).total_seconds()) + 1
        raise AppError(429, "code_cooldown", f"Wait {wait} seconds before requesting another code.", {"retry_after_seconds": wait})
    recent = db.scalar(
        select(func.count(EmailVerification.id)).where(
            EmailVerification.user_id == user.id, EmailVerification.created_at > now - timedelta(hours=1)
        )
    )
    if (recent or 0) >= MAX_CODES_PER_HOUR:
        raise AppError(429, "code_limit", "Too many codes requested. Try again in an hour.")

    # A new code replaces any earlier one.
    for old in db.scalars(
        select(EmailVerification).where(EmailVerification.user_id == user.id, EmailVerification.consumed_at.is_(None))
    ):
        old.consumed_at = now

    code = f"{secrets.randbelow(1_000_000):06d}"
    verification = EmailVerification(
        user_id=user.id,
        email=email,
        code_hash=_code_hash(user.id, email, code),
        created_at=now,
        expires_at=now + CODE_TTL,
    )
    db.add(verification)
    db.flush()

    minutes = int(CODE_TTL.total_seconds() // 60)
    if smtp.enabled:
        try:
            send_email(
                smtp,
                email,
                f"{code} is your {settings.app_name} verification code",
                f"Hi {user.name},\n\n"
                f"Your {settings.app_name} verification code is: {code}\n\n"
                f"It expires in {minutes} minutes. If you didn't request it, you can ignore this email.\n",
            )
        except EmailDeliveryError as exc:
            db.rollback()
            # The detailed reason (host, port) is logged; an admin sees it with Settings → Email → Send test email.
            raise AppError(
                502, "email_failed", "The email could not be sent. An admin can check Settings → Email."
            ) from exc
        delivery = "email"
    else:
        # Development only (production is refused above): no SMTP, so print the code for the developer.
        log.warning("SMTP is not configured. Development verification code for %s: %s", email, code)
        delivery = "log"
    db.commit()
    return verification, delivery


def check_code(db: Session, user: User, code: str) -> EmailVerification:
    """Validate `code` against the user's latest pending verification and consume it."""
    now = utcnow()
    verification = db.scalar(
        select(EmailVerification)
        .where(EmailVerification.user_id == user.id, EmailVerification.consumed_at.is_(None))
        .order_by(EmailVerification.id.desc())
        .limit(1)
    )
    if verification is None or verification.expires_at <= now:
        raise AppError(400, "code_expired", "This code has expired. Request a new one.")
    if verification.attempts >= MAX_ATTEMPTS:
        raise AppError(400, "code_locked", "Too many wrong attempts. Request a new code.")
    if not hmac.compare_digest(verification.code_hash, _code_hash(user.id, verification.email, code)):
        verification.attempts += 1
        left = MAX_ATTEMPTS - verification.attempts
        db.commit()
        if left <= 0:
            raise AppError(400, "code_locked", "Too many wrong attempts. Request a new code.")
        raise AppError(400, "invalid_code", f"Incorrect code. {left} attempt{'s' if left != 1 else ''} left.")
    verification.consumed_at = now
    return verification
