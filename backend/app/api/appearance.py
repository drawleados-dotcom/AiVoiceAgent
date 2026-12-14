from datetime import datetime
from typing import Any, Literal

from fastapi import APIRouter, Body, Depends
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.auth.deps import require_permission
from app.auth.permissions import APPEARANCE_MANAGE
from app.database.session import get_db
from app.models.user import User
from app.services import app_theme
from app.services.activity import log_activity

router = APIRouter(tags=["appearance"])
# Only the highest admin: APPEARANCE_MANAGE is granted by "*" alone.
Manage = Depends(require_permission(APPEARANCE_MANAGE))

MODE_LABELS = {"default": "Default Theme", "dark": "Dark Theme", "custom": "Multi Theme"}


class ThemeColours(BaseModel):
    primary: str
    background: str
    surface: str
    text: str
    border: str


class AppThemeOut(BaseModel):
    mode: Literal["default", "dark", "custom"]
    custom: ThemeColours
    allow_user_choice: bool


class AdminAppThemeOut(AppThemeOut):
    updated_by: int | None
    updated_at: datetime | None


@router.get("/app-theme", response_model=AppThemeOut)
def read_app_theme(db: Session = Depends(get_db)) -> dict[str, Any]:
    """Public: the login page is themed too. Only the theme itself, never who changed it."""
    return app_theme.get_theme(db)


@router.get("/admin/app-theme", response_model=AdminAppThemeOut)
def read_admin_app_theme(_: User = Manage, db: Session = Depends(get_db)) -> dict[str, Any]:
    return app_theme.get_admin_theme(db)


@router.put("/admin/app-theme", response_model=AdminAppThemeOut)
def update_app_theme(payload: Any = Body(...), user: User = Manage, db: Session = Depends(get_db)) -> dict[str, Any]:
    value = app_theme.validate(payload)
    app_theme.save_theme(db, value, user.id)
    choice = "users may pick their own" if value["allow_user_choice"] else "users may not pick their own"
    log_activity(db, "settings", "theme_updated", f"App theme set to {MODE_LABELS[value['mode']]}; {choice}.", user_id=user.id)
    db.commit()
    return app_theme.get_admin_theme(db)
