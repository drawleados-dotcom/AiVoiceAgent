"""Permission names. Roles hold a list of these; "*" grants everything and
"<module>.*" grants every permission of a module."""

CHAT = "chat.use"
VOICE_MANAGE = "voice.manage"
WHATSAPP_MANAGE = "whatsapp.manage"
OS_MANAGE = "os.manage"
OS_APPROVE = "os.approve"
TRACKER_MANAGE = "tracker.manage"
SETTINGS_MANAGE = "settings.manage"
USERS_VIEW = "users.view"

SUPER_ADMIN_ROLE = "super_admin"

DEFAULT_ROLES: dict[str, dict] = {
    SUPER_ADMIN_ROLE: {"label": "Super Admin", "permissions": ["*"]},
}
