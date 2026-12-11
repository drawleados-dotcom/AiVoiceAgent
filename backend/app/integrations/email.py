"""Outgoing email over SMTP. The settings come from app.services.email_settings
(saved in Settings → Email, or SMTP_* in backend/.env)."""

import logging
import smtplib
import ssl
from dataclasses import dataclass
from email.message import EmailMessage
from typing import Literal

from app.core.config import settings

log = logging.getLogger("aios.email")

Security = Literal["starttls", "ssl", "none"]


@dataclass(frozen=True)
class SmtpConfig:
    host: str = ""
    port: int = 587
    username: str = ""
    password: str = ""
    from_address: str = ""
    security: Security = "starttls"

    @property
    def enabled(self) -> bool:
        return bool(self.host and self.from_address)


class EmailDeliveryError(Exception):
    """`message` explains the failure for an admin (it names the host); show users a generic text."""

    def __init__(self, message: str):
        super().__init__(message)
        self.message = message


def _explain(exc: Exception, cfg: SmtpConfig) -> str:
    where = f"{cfg.host}:{cfg.port}"
    if isinstance(exc, smtplib.SMTPAuthenticationError):
        return "The SMTP server rejected the username or password. For Gmail, use an App Password, not your normal password."
    if isinstance(exc, smtplib.SMTPNotSupportedError):
        return f"{where} does not support STARTTLS. Try security SSL (port 465) or None."
    if isinstance(exc, smtplib.SMTPSenderRefused):
        return "The SMTP server refused the From address. Use an address this account is allowed to send from."
    if isinstance(exc, smtplib.SMTPRecipientsRefused):
        return "The SMTP server refused the recipient address."
    if isinstance(exc, smtplib.SMTPServerDisconnected):
        return f"{where} closed the connection. Check that the port matches the security mode (587 = STARTTLS, 465 = SSL)."
    if isinstance(exc, ssl.SSLError):
        return f"The secure connection to {where} failed. Check that the port matches the security mode (587 = STARTTLS, 465 = SSL)."
    if isinstance(exc, TimeoutError):
        return f"Timed out connecting to {where}. Check the host and port, and that the server can reach it."
    if isinstance(exc, OSError):
        return f"Could not connect to {where}. Check the host and port."
    return "The SMTP server could not send the email."


def send_email(cfg: SmtpConfig, to: str, subject: str, text: str) -> None:
    """Send a plain-text email. Raises EmailDeliveryError on any SMTP or network failure."""
    msg = EmailMessage()
    msg["From"] = cfg.from_address
    msg["To"] = to
    msg["Subject"] = subject
    msg.set_content(text)

    context = ssl.create_default_context()
    timeout = settings.smtp_timeout_seconds
    try:
        if cfg.security == "ssl":
            server: smtplib.SMTP = smtplib.SMTP_SSL(cfg.host, cfg.port, timeout=timeout, context=context)
        else:
            server = smtplib.SMTP(cfg.host, cfg.port, timeout=timeout)
        with server:
            if cfg.security == "starttls":
                server.starttls(context=context)
            if cfg.username:
                server.login(cfg.username, cfg.password)
            server.send_message(msg)
    except (smtplib.SMTPException, OSError) as exc:
        log.error("Email to %s via %s:%s failed: %s", to, cfg.host, cfg.port, exc.__class__.__name__)
        raise EmailDeliveryError(_explain(exc, cfg)) from exc
