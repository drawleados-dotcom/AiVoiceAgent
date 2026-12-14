"""Voice calls: Exotel carries the phone call, Gemini Live listens and speaks in real time.

The AI model chosen in Settings → AI Models writes call summaries and WhatsApp follow-ups.
"""

from dataclasses import dataclass

from sqlalchemy.orm import Session

from app.core.config import settings

LANGUAGES = {"en": "English", "ta": "Tamil"}
LANGUAGE_LOCALES = {"en": "en-IN", "ta": "ta-IN"}

# Agent "voice" choice -> Gemini prebuilt voice. An agent's provider voice ID overrides it.
VOICE_NAMES = {"female": "Kore", "male": "Charon", "neutral": "Puck"}


class VoiceUnavailable(Exception):
    pass


def live_models() -> list[str]:
    return [m.strip() for m in settings.gemini_live_models.split(",") if m.strip()]


def live_available() -> bool:
    return bool(settings.gemini_api_key and live_models())


@dataclass
class PipelineStatus:
    telephony: bool  # Exotel connected
    voice_ai: bool  # Gemini Live (speech in and out)

    @property
    def ready(self) -> bool:
        return self.telephony and self.voice_ai


def pipeline_status(db: Session) -> PipelineStatus:
    from app.services.telephony_settings import active_config

    cfg, _ = active_config(db)
    return PipelineStatus(telephony=cfg.enabled, voice_ai=live_available())
