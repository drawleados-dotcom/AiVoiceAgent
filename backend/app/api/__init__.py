from fastapi import APIRouter

from app.api import appearance, auth, chat, notifications, os_manager, settings, system, tracker, users, voice, whatsapp
from app.api import new_voice

api_router = APIRouter()
api_router.include_router(system.router)
api_router.include_router(auth.router)
api_router.include_router(users.router)
api_router.include_router(chat.router)
api_router.include_router(voice.router)
api_router.include_router(whatsapp.router)
api_router.include_router(os_manager.router)
api_router.include_router(tracker.router)
api_router.include_router(settings.router)
api_router.include_router(notifications.router)
api_router.include_router(appearance.router)
api_router.include_router(new_voice.router)
