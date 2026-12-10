from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.system import ActivityLog, Notification
from app.models.user import User
from app.schemas.auth import DEFAULT_NOTIFICATION_PREFS


def log_activity(
    db: Session,
    module: str,
    action: str,
    summary: str,
    *,
    user_id: int | None = None,
    entity_type: str | None = None,
    entity_id: int | None = None,
    commit: bool = False,
) -> None:
    db.add(
        ActivityLog(
            module=module,
            action=action,
            summary=summary[:2000],
            user_id=user_id,
            entity_type=entity_type,
            entity_id=entity_id,
        )
    )
    if commit:
        db.commit()


def notify(
    db: Session,
    *,
    pref_key: str,
    type: str,
    title: str,
    body: str = "",
    link: str | None = None,
    permission: str | None = None,
    user_ids: list[int] | None = None,
    exclude_user_id: int | None = None,
) -> None:
    """Create in-app notifications for users who opted in (preference `pref_key`)."""
    query = select(User).where(User.is_active.is_(True))
    if user_ids is not None:
        query = query.where(User.id.in_(user_ids))
    for user in db.scalars(query):
        if exclude_user_id is not None and user.id == exclude_user_id:
            continue
        if permission and not user.has_permission(permission):
            continue
        prefs = {**DEFAULT_NOTIFICATION_PREFS, **(user.preferences or {}).get("notifications", {})}
        if not prefs.get(pref_key, True):
            continue
        db.add(Notification(user_id=user.id, type=type, title=title[:200], body=body[:1000], link=link))
