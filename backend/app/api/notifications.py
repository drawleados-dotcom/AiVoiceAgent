from fastapi import APIRouter, Depends
from sqlalchemy import func, select, update
from sqlalchemy.orm import Session

from app.auth.deps import get_current_user
from app.core.errors import not_found
from app.database.session import get_db
from app.models.system import Notification
from app.models.user import User
from app.schemas.common import OkResponse
from app.schemas.settings import NotificationList, NotificationOut

router = APIRouter(prefix="/notifications", tags=["notifications"])


@router.get("", response_model=NotificationList)
def list_notifications(user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> NotificationList:
    rows = db.scalars(
        select(Notification).where(Notification.user_id == user.id).order_by(Notification.id.desc()).limit(30)
    )
    unread = db.scalar(
        select(func.count(Notification.id)).where(Notification.user_id == user.id, Notification.is_read.is_(False))
    )
    return NotificationList(
        unread=unread or 0,
        items=[
            NotificationOut(
                id=n.id, type=n.type, title=n.title, body=n.body, link=n.link, is_read=n.is_read, created_at=n.created_at
            )
            for n in rows
        ],
    )


@router.post("/{notification_id}/read", response_model=OkResponse)
def mark_read(notification_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> OkResponse:
    n = db.get(Notification, notification_id)
    if n is None or n.user_id != user.id:
        raise not_found("Notification")
    n.is_read = True
    db.commit()
    return OkResponse()


@router.post("/read-all", response_model=OkResponse)
def mark_all_read(user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> OkResponse:
    db.execute(update(Notification).where(Notification.user_id == user.id, Notification.is_read.is_(False)).values(is_read=True))
    db.commit()
    return OkResponse()
