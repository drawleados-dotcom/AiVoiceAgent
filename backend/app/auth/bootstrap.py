import logging

from sqlalchemy import inspect, select
from sqlalchemy.orm import Session

from app.auth.permissions import DEFAULT_ROLES, SUPER_ADMIN_ROLE
from app.core.config import settings
from app.core.security import hash_password
from app.database.session import SessionLocal, engine
from app.models.user import Role, User

log = logging.getLogger("aios.bootstrap")


def ensure_roles(db: Session) -> dict[str, Role]:
    roles = {r.name: r for r in db.scalars(select(Role))}
    for name, spec in DEFAULT_ROLES.items():
        if name not in roles:
            role = Role(name=name, label=spec["label"], permissions=list(spec["permissions"]))
            db.add(role)
            roles[name] = role
    db.commit()
    return roles


def ensure_admin(db: Session) -> None:
    email = settings.admin_email.strip().lower()
    if not email:
        log.warning("ADMIN_EMAIL is not set; no administrator account was provisioned.")
        return
    roles = ensure_roles(db)
    user = db.scalar(select(User).where(User.email == email))
    if user is None:
        active_admin = db.scalar(
            select(User.id)
            .join(Role, User.role_id == Role.id)
            .where(Role.name == SUPER_ADMIN_ROLE, User.is_active.is_(True))
            .limit(1)
        )
        if active_admin is not None:
            # ADMIN_EMAIL only seeds the first Super Admin. One exists (it may have changed its email).
            log.info("No account uses ADMIN_EMAIL %s, but an active Super Admin exists; nothing provisioned.", email)
            return
        user = User(email=email, name=settings.admin_name, role_id=roles[SUPER_ADMIN_ROLE].id, preferences={})
        db.add(user)
        log.info("Provisioned Super Admin account %s", email)

    # Temporary development credential: only applied when the account has no password,
    # and always flagged for mandatory rotation on first sign-in.
    if settings.admin_bootstrap_password and not settings.is_production and not user.password_hash:
        user.password_hash = hash_password(settings.admin_bootstrap_password)
        user.must_change_password = True
        log.warning("Temporary admin password applied for %s; it must be changed at first sign-in.", email)
    db.commit()


def bootstrap() -> None:
    if not inspect(engine).has_table("users"):
        log.warning("Database tables are missing. Run `alembic upgrade head` in backend/.")
        return
    with SessionLocal() as db:
        ensure_admin(db)
