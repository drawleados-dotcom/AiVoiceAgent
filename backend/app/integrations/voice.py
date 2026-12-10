"""Voice pipeline architecture: Speech-to-Text -> AI model -> Text-to-Speech.

Concrete STT / TTS / telephony adapters are added per provider once credentials
exist. Until then the pipeline reports itself as unavailable and no calls are placed.
"""

from abc import ABC, abstractmethod
from dataclasses import dataclass

from app.core.config import settings

LANGUAGES = {"en": "English", "ta": "Tamil"}
LANGUAGE_LOCALES = {"en": "en-IN", "ta": "ta-IN"}


class VoiceUnavailable(Exception):
    pass


class SpeechToText(ABC):
    @abstractmethod
    async def transcribe(self, audio: bytes, language: str) -> str: ...


class TextToSpeech(ABC):
    @abstractmethod
    async def synthesize(self, text: str, language: str, voice: str) -> bytes: ...


class TelephonyProvider(ABC):
    @abstractmethod
    def place_call(self, to_number: str, from_number: str, agent_id: int) -> str:
        """Returns the provider call id."""


@dataclass
class PipelineStatus:
    stt: bool
    tts: bool
    telephony: bool

    @property
    def ready(self) -> bool:
        return self.stt and self.tts and self.telephony


def pipeline_status() -> PipelineStatus:
    return PipelineStatus(
        stt=bool(settings.stt_provider and settings.stt_api_key),
        tts=bool(settings.tts_provider and settings.tts_api_key),
        telephony=bool(
            settings.telephony_provider and settings.telephony_account_id and settings.telephony_auth_token
        ),
    )


# Registry of provider adapters, keyed by TELEPHONY_PROVIDER / STT_PROVIDER / TTS_PROVIDER.
TELEPHONY_ADAPTERS: dict[str, type[TelephonyProvider]] = {}
STT_ADAPTERS: dict[str, type[SpeechToText]] = {}
TTS_ADAPTERS: dict[str, type[TextToSpeech]] = {}


def get_telephony() -> TelephonyProvider:
    status = pipeline_status()
    if not status.telephony:
        raise VoiceUnavailable("Telephony is not configured.")
    adapter = TELEPHONY_ADAPTERS.get(settings.telephony_provider.lower())
    if adapter is None:
        raise VoiceUnavailable(f"No adapter is installed for telephony provider '{settings.telephony_provider}'.")
    return adapter()
