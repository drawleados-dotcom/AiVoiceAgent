"""Google Sign-In: server-side verification of Google ID tokens (OpenID Connect)."""

from dataclasses import dataclass

from app.core.config import settings
from app.core.errors import AppError


@dataclass
class GoogleIdentity:
    sub: str
    email: str
    name: str | None
    picture: str | None


def google_enabled() -> bool:
    return bool(settings.google_client_id)


def verify_google_credential(credential: str) -> GoogleIdentity:
    if not google_enabled():
        raise AppError(503, "google_not_configured", "Google Sign-In is not configured on the server.")

    # Imported lazily so the app starts even if google-auth is not installed yet.
    from google.auth.transport import requests as google_requests
    from google.oauth2 import id_token

    try:
        info = id_token.verify_oauth2_token(
            credential, google_requests.Request(), settings.google_client_id, clock_skew_in_seconds=10
        )
    except ValueError as exc:
        raise AppError(401, "google_token_invalid", "Google sign-in could not be verified.") from exc

    if info.get("iss") not in ("accounts.google.com", "https://accounts.google.com"):
        raise AppError(401, "google_token_invalid", "Google sign-in could not be verified.")
    if not info.get("email") or not info.get("email_verified"):
        raise AppError(401, "google_email_unverified", "Your Google email address is not verified.")

    return GoogleIdentity(
        sub=str(info["sub"]),
        email=str(info["email"]).lower(),
        name=info.get("name"),
        picture=info.get("picture"),
    )
