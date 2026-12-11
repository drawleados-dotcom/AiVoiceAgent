"""Outgoing email over SMTP (configured in backend/.env)."""

import logging
import smtplib
import ssl
from email.message import EmailMessage

from app.core.config import settings

log = logging.getLogger("aios.email")


class EmailDeliveryError(Exception):
    pass


def send_email(to: str, subject: str, text: str) -> None:
    """Send a plain-text email. Raises EmailDeliveryError on any SMTP or network failure."""
    msg = EmailMessage()
    msg["From"] = settings.smtp_from
    msg["To"] = to
    msg["Subject"] = subject
    msg.set_content(text)

    context = ssl.create_default_context()
    timeout = settings.smtp_timeout_seconds
    try:
        if settings.smtp_security == "ssl":
            server: smtplib.SMTP = smtplib.SMTP_SSL(settings.smtp_host, settings.smtp_port, timeout=timeout, context=context)
        else:
            server = smtplib.SMTP(settings.smtp_host, settings.smtp_port, timeout=timeout)
        with server:
            if settings.smtp_security == "starttls":
                server.starttls(context=context)
            if settings.smtp_username:
                server.login(settings.smtp_username, settings.smtp_password)
            server.send_message(msg)
    except (smtplib.SMTPException, OSError) as exc:
        log.error("Email to %s failed: %s", to, exc.__class__.__name__)
        raise EmailDeliveryError("The email could not be sent. Check the SMTP settings on the server.") from exc
