# Security model

## Authentication

- **Password sign-in**: passwords are hashed with scrypt (random salt per hash) and stored server-side only. Password rules: 12+ characters, upper and lower case, a number.
- **Super Admin**: created at startup from `ADMIN_EMAIL`. No password is created automatically. Set one with `python -m app.cli set-password --email <email> --temporary`, which forces rotation at first sign-in.
- **Temporary bootstrap password** (`ADMIN_BOOTSTRAP_PASSWORD`): development only, applied once when the account has no password, always marked for rotation, and rejected by startup validation in production. Remove it from `.env` after first use.
- **Google Sign-In**: the browser receives a Google ID token, and the backend verifies its signature, audience, issuer and `email_verified`. Only existing, active AIOS accounts can sign in. The Google subject ID is stored for linked accounts, and linking requires the Google email to match the AIOS email.
- **User IDs**: optional sign-in names (3–32 characters: lowercase letters, numbers, `.`, `_`, `-`, starting with a letter). A user can sign in with their email or User ID plus their password. Setting or changing your own User ID requires your current password.
- **Account management** (Account → User ID, `users.manage`): a Super Admin creates accounts with a temporary password that must be changed at first sign-in, and can edit, disable, reset or delete them. Disabling an account or resetting its password signs it out everywhere. You can't change your own role or disable/delete yourself, at least one active Super Admin must remain, and the `ADMIN_EMAIL` account can't be deleted (it is re-created at startup).
- **Rate limiting**: 5 failed sign-ins per email or User ID and IP in 15 minutes.

## Sessions

- Opaque random token in an `httpOnly`, `SameSite=Lax` cookie (`Secure` in production); only its SHA-256 hash is stored.
- 8-hour idle timeout (sliding) and 7-day absolute limit. Sessions can be listed and revoked in Account → Sessions, and changing the password revokes all other sessions. Account → Security Activity lists recent sign-ins and account changes.
- **CSRF**: every state-changing request must send the per-session token in `X-CSRF-Token`.
- **CORS**: explicit origin list with credentials; wildcards are rejected in production.

## Authorization

Roles hold permission lists (`chat.use`, `voice.manage`, `whatsapp.manage`, `os.manage`, `os.approve`, `tracker.manage`, `settings.manage`, `users.view`, `users.manage`). Built-in roles, created at startup if missing:

| Role | Access |
| --- | --- |
| Super Admin | `*`: everything, including account management |
| Admin | Every module and settings; no account management |
| Member | AI Chat and Progress Tracker |

Every protected API route checks permissions server-side; the frontend guards only control navigation.

## Credentials

- All provider keys (AI, Google, WhatsApp, voice) are read from `backend/.env` and never returned to the browser.
- OS Manager connection credentials are encrypted at rest (Fernet, key derived from `SECRET_KEY`) and are write-only in the API.
- Rotating `SECRET_KEY` invalidates stored OS credentials, which must then be entered again.

## OS Manager safeguards

- Requests are restricted to the connection's own host and to relative paths.
- Each connection has per-operation permissions (read / create / update / delete / automation), checked before planning and before execution.
- Non-GET requests and all AI-planned requests require approval by a user with `os.approve`, plus an explicit confirmation; DELETE also needs the typed word `DELETE`.
- Responses are size-limited and validated, and every check, sync, request, approval, rejection and execution is logged.

## Before going live

1. Set `APP_ENV=production`, a fresh `SECRET_KEY`, PostgreSQL `DATABASE_URL`, `CORS_ORIGINS`, `TRUSTED_HOSTS`, `PUBLIC_API_URL`, `FRONTEND_URL`.
2. Remove `ADMIN_BOOTSTRAP_PASSWORD` and confirm the admin password has been rotated.
3. Serve only over HTTPS. Port 8000 must stay bound to `127.0.0.1`.
4. Configure Google OAuth authorized origins for the production domain only.
5. Back up PostgreSQL and `backend/.env` (needed to decrypt OS credentials).
