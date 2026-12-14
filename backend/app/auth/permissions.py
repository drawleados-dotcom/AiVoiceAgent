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
USERS_MANAGE = "users.manage"
# The app theme (Settings -> Appearance). No default role lists it, so only "*" (the super admin) has it.
APPEARANCE_MANAGE = "appearance.manage"

SUPER_ADMIN_ROLE = "super_admin"
ADMIN_ROLE = "admin"
MEMBER_ROLE = "member"

# Missing roles are created at startup; existing roles are never modified.
DEFAULT_ROLES: dict[str, dict] = {
    SUPER_ADMIN_ROLE: {"label": "Super Admin", "permissions": ["*"]},
    ADMIN_ROLE: {
        "label": "Admin",
        "permissions": ["chat.*", "voice.*", "whatsapp.*", "os.*", "tracker.*", "settings.*", USERS_VIEW],
    },
    MEMBER_ROLE: {"label": "Member", "permissions": [CHAT, TRACKER_MANAGE, USERS_VIEW]},
}
