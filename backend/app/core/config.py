from functools import lru_cache
from pathlib import Path
from typing import Literal

from pydantic_settings import BaseSettings, SettingsConfigDict

BACKEND_DIR = Path(__file__).resolve().parents[2]


class Settings(BaseSettings):
    """All configuration is read from environment variables (or backend/.env).

    Secrets in here never leave the server: API responses only expose whether a
    value is configured, never the value itself.
    """

    model_config = SettingsConfigDict(
        env_file=BACKEND_DIR / ".env", env_file_encoding="utf-8", extra="ignore", env_ignore_empty=True
    )

    # Application
    app_name: str = "Ai Voice Vision"
    app_env: Literal["development", "production"] = "development"
    app_version: str = "0.1.0"
    secret_key: str = ""
    database_url: str = "sqlite:///./aios_dev.db"

    # HTTP
    cors_origins: str = "http://localhost:5173,http://127.0.0.1:5173"
    trusted_hosts: str = ""
    public_api_url: str = "http://localhost:8000"
    frontend_url: str = "http://localhost:5173"

    # Sessions
    session_cookie_name: str = "aios_session"
    session_idle_minutes: int = 480
    session_absolute_hours: int = 168
    cookie_secure: bool | None = None

    # Admin bootstrap
    admin_email: str = ""
    admin_name: str = "Super Admin"
    # Development only. Ignored (and rejected) when APP_ENV=production.
    admin_bootstrap_password: str = ""

    # Email (SMTP), used for verification codes. Settings saved in Settings → Email take precedence.
    smtp_host: str = ""
    smtp_port: int = 587
    smtp_username: str = ""
    smtp_password: str = ""
    smtp_from: str = ""
    smtp_security: Literal["starttls", "ssl", "none"] = "starttls"
    smtp_timeout_seconds: float = 15

    # Google OAuth / OpenID Connect
    google_client_id: str = ""
    google_client_secret: str = ""
    google_redirect_uri: str = ""

    # AI providers
    ai_default_provider: str = ""
    openai_api_key: str = ""
    openai_base_url: str = "https://api.openai.com/v1"
    openai_model: str = ""
    gemini_api_key: str = ""
    gemini_base_url: str = "https://generativelanguage.googleapis.com/v1beta"
    gemini_model: str = ""
    # Spoken replies in AI Chat (voice mode): tried in order, so a busy or retired model falls through.
    gemini_tts_models: str = "gemini-3.8-flash-tts,gemini-3.8-flash-lite-tts"
    gemini_tts_voice: str = "Kore"
    local_llm_base_url: str = ""
    local_llm_api_key: str = ""
    local_llm_model: str = ""
    ai_request_timeout_seconds: float = 120

    # WhatsApp Cloud API
    whatsapp_access_token: str = ""
    whatsapp_phone_number_id: str = ""
    whatsapp_business_account_id: str = ""
    whatsapp_verify_token: str = ""
    whatsapp_app_secret: str = ""
    whatsapp_api_version: str = "v23.0"
    whatsapp_graph_url: str = "https://graph.facebook.com"

    # Voice calls: Exotel telephony. Settings saved in Voice → Voice Settings take precedence.
    telephony_provider: str = ""  # "exotel"
    telephony_account_id: str = ""  # Exotel account SID
    telephony_api_key: str = ""
    telephony_auth_token: str = ""  # Exotel API token
    telephony_phone_number: str = ""  # default ExoPhone (caller ID)
    telephony_api_host: str = "api.exotel.com"  # or api.in.exotel.com (Mumbai)
    telephony_app_id: str = ""  # optional: Exotel flow (app) with a Voicebot applet, for outgoing calls
    # Realtime speech on calls (Gemini Live): tried in order, so a busy or retired model falls through.
    gemini_live_models: str = "gemini-4-live,gemini-3.8-live,gemini-3.1-flash-live-preview"
    gemini_live_url: str = (
        "wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent"
    )

    # OS Manager
    os_request_timeout_seconds: float = 15
    os_max_response_bytes: int = 1_000_000

    @property
    def is_production(self) -> bool:
        return self.app_env == "production"

    @property
    def cors_origin_list(self) -> list[str]:
        return [o.strip().rstrip("/") for o in self.cors_origins.split(",") if o.strip()]

    @property
    def trusted_host_list(self) -> list[str]:
        return [h.strip() for h in self.trusted_hosts.split(",") if h.strip()]

    @property
    def secure_cookies(self) -> bool:
        return self.cookie_secure if self.cookie_secure is not None else self.is_production

    @property
    def is_sqlite(self) -> bool:
        return self.database_url.startswith("sqlite")


class ConfigurationError(RuntimeError):
    pass


def validate_settings(s: "Settings") -> list[str]:
    """Fail fast on unsafe configuration. Returns non-fatal warnings."""
    warnings: list[str] = []
    if len(s.secret_key) < 32:
        raise ConfigurationError(
            "SECRET_KEY must be set to a random value of at least 32 characters "
            "(python -c \"import secrets; print(secrets.token_urlsafe(48))\")."
        )
    if s.is_production:
        if s.admin_bootstrap_password:
            raise ConfigurationError(
                "ADMIN_BOOTSTRAP_PASSWORD is a development-only mechanism. Remove it before running in production."
            )
        if "*" in s.cors_origin_list:
            raise ConfigurationError("Wildcard CORS origins are not allowed in production.")
        if not s.secure_cookies:
            raise ConfigurationError("COOKIE_SECURE must be true in production.")
        if s.is_sqlite:
            warnings.append("SQLite is configured in production. Use PostgreSQL.")
        if not (s.smtp_host and s.smtp_from):
            warnings.append(
                "SMTP_HOST and SMTP_FROM are not set. Unless an admin sets up Settings → Email, "
                "email verification codes cannot be sent."
            )
    elif s.admin_bootstrap_password:
        warnings.append(
            "ADMIN_BOOTSTRAP_PASSWORD is set. It is a temporary credential and must be rotated after first login."
        )
    return warnings


@lru_cache
def get_settings() -> Settings:
    return Settings()


settings = get_settings()
