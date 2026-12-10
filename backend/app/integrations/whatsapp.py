"""Meta WhatsApp Cloud API client. All tokens stay on the server."""

import hashlib
import hmac
from typing import Any

import httpx

from app.core.config import settings


class WhatsAppError(Exception):
    def __init__(self, message: str, code: str = "whatsapp_error"):
        super().__init__(message)
        self.message = message
        self.code = code


def config_status() -> dict[str, bool]:
    return {
        "access_token": bool(settings.whatsapp_access_token),
        "phone_number_id": bool(settings.whatsapp_phone_number_id),
        "business_account_id": bool(settings.whatsapp_business_account_id),
        "verify_token": bool(settings.whatsapp_verify_token),
        "app_secret": bool(settings.whatsapp_app_secret),
    }


def can_send() -> bool:
    return bool(settings.whatsapp_access_token and settings.whatsapp_phone_number_id)


def can_receive() -> bool:
    return bool(settings.whatsapp_verify_token and settings.whatsapp_app_secret)


def _base() -> str:
    return f"{settings.whatsapp_graph_url.rstrip('/')}/{settings.whatsapp_api_version}"


def _headers() -> dict[str, str]:
    return {"Authorization": f"Bearer {settings.whatsapp_access_token}", "Content-Type": "application/json"}


def _raise_for(resp: httpx.Response) -> None:
    if resp.status_code < 400:
        return
    message = f"WhatsApp API returned {resp.status_code}."
    try:
        err = resp.json().get("error") or {}
        if err.get("message"):
            message = f"WhatsApp API: {err['message']}"
    except ValueError:
        pass
    raise WhatsAppError(message)


def _post_message(payload: dict[str, Any]) -> str:
    if not can_send():
        raise WhatsAppError("WhatsApp is not configured.", code="whatsapp_not_configured")
    try:
        resp = httpx.post(
            f"{_base()}/{settings.whatsapp_phone_number_id}/messages", json=payload, headers=_headers(), timeout=20
        )
    except httpx.HTTPError as exc:
        raise WhatsAppError(f"Could not reach WhatsApp API: {exc.__class__.__name__}") from exc
    _raise_for(resp)
    try:
        return str(resp.json()["messages"][0]["id"])
    except (KeyError, IndexError, ValueError) as exc:
        raise WhatsAppError("Unexpected response from WhatsApp API.") from exc


def send_text(to: str, body: str) -> str:
    return _post_message(
        {
            "messaging_product": "whatsapp",
            "recipient_type": "individual",
            "to": to,
            "type": "text",
            "text": {"preview_url": False, "body": body},
        }
    )


def send_template(to: str, name: str, language: str) -> str:
    return _post_message(
        {
            "messaging_product": "whatsapp",
            "to": to,
            "type": "template",
            "template": {"name": name, "language": {"code": language}},
        }
    )


def verify_connection() -> dict[str, Any]:
    """Validates credentials by reading the configured phone number from the Graph API."""
    if not can_send():
        raise WhatsAppError("WhatsApp is not configured.", code="whatsapp_not_configured")
    try:
        resp = httpx.get(
            f"{_base()}/{settings.whatsapp_phone_number_id}",
            params={"fields": "display_phone_number,verified_name,quality_rating"},
            headers=_headers(),
            timeout=15,
        )
    except httpx.HTTPError as exc:
        raise WhatsAppError(f"Could not reach WhatsApp API: {exc.__class__.__name__}") from exc
    _raise_for(resp)
    return resp.json()


def verify_signature(raw_body: bytes, signature_header: str | None) -> bool:
    if not settings.whatsapp_app_secret or not signature_header or not signature_header.startswith("sha256="):
        return False
    expected = hmac.new(settings.whatsapp_app_secret.encode(), raw_body, hashlib.sha256).hexdigest()
    return hmac.compare_digest(expected, signature_header.removeprefix("sha256="))
