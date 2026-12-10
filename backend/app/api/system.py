from fastapi import APIRouter, Depends
from sqlalchemy import select, text
from sqlalchemy.orm import Session

from app.auth.deps import get_current_user, require_permission
from app.auth.permissions import USERS_VIEW
from app.core.config import settings
from app.database.session import get_db
from app.models.user import User
from app.schemas.auth import UserBrief

router = APIRouter(tags=["system"])


@router.get("/system/health")
def health(db: Session = Depends(get_db)) -> dict:
    try:
        db.execute(text("SELECT 1"))
        database = "ok"
    except Exception:  # noqa: BLE001 - report, never raise from a health probe
        database = "unavailable"
    return {
        "status": "ok" if database == "ok" else "degraded",
        "database": database,
        "version": settings.app_version,
        "environment": settings.app_env,
    }


@router.get("/users", response_model=list[UserBrief])
def list_users(_: User = Depends(require_permission(USERS_VIEW)), db: Session = Depends(get_db)) -> list[User]:
    return list(db.scalars(select(User).where(User.is_active.is_(True)).order_by(User.name)))


@router.get("/users/me/permissions")
def my_permissions(user: User = Depends(get_current_user)) -> dict:
    return {"role": user.role.name, "permissions": user.role.permissions}
