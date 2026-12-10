from datetime import timedelta

from fastapi import APIRouter, Depends, Query, Response
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.auth.deps import require_permission
from app.auth.permissions import OS_APPROVE, OS_MANAGE
from app.core.crypto import decrypt_json, encrypt_json
from app.core.errors import AppError, not_found
from app.database.base import utcnow
from app.database.session import get_db
from app.integrations import os_connector as connector
from app.models.os_manager import OsActionLog, OsActionRequest, OsConnection
from app.models.user import User
from app.schemas.os_manager import (
    OsActionCreate,
    OsActionOut,
    OsActionReview,
    OsAiPlanRequest,
    OsConnectionIn,
    OsConnectionOut,
    OsLogOut,
    OsOverview,
)
from app.services import os_service

router = APIRouter(prefix="/os", tags=["os"])
Manage = Depends(require_permission(OS_MANAGE))
Approve = Depends(require_permission(OS_APPROVE))


def _conn_out(c: OsConnection) -> OsConnectionOut:
    out = OsConnectionOut.model_validate(c)
    out.has_credentials = bool(decrypt_json(c.credentials_encrypted))
    return out


def _action_out(a: OsActionRequest) -> OsActionOut:
    out = OsActionOut.model_validate(a)
    out.connection_name = a.connection.name if a.connection else None
    return out


def _get_conn(db: Session, connection_id: int) -> OsConnection:
    conn = db.get(OsConnection, connection_id)
    if conn is None:
        raise not_found("Connection")
    return conn


def _apply(conn: OsConnection, payload: OsConnectionIn) -> None:
    try:
        conn.base_url = connector.validate_base_url(payload.base_url)
        conn.health_path = connector.validate_path(payload.health_path)
        conn.sync_path = connector.validate_path(payload.sync_path)
    except connector.OsConnectorError as exc:
        raise AppError(400, "invalid_connection", str(exc)) from exc
    conn.name = payload.name.strip()
    conn.category = payload.category
    conn.description = payload.description
    conn.api_notes = payload.api_notes
    conn.auth_header_name = payload.auth_header_name.strip() or "X-API-Key"
    conn.permissions = payload.permissions.model_dump()
    conn.is_active = payload.is_active
    if payload.auth_type != conn.auth_type:
        conn.credentials_encrypted = None
    conn.auth_type = payload.auth_type
    if payload.auth_type == "none":
        conn.credentials_encrypted = None
    elif payload.credentials:
        current = decrypt_json(conn.credentials_encrypted)
        updates = {k: v for k, v in payload.credentials.model_dump().items() if v}
        conn.credentials_encrypted = encrypt_json({**current, **updates}) if (current or updates) else None


@router.get("/overview", response_model=OsOverview)
def overview(_: User = Manage, db: Session = Depends(get_db)) -> OsOverview:
    rows = list(db.scalars(select(OsConnection)))
    since = utcnow() - timedelta(hours=24)
    return OsOverview(
        total=len(rows),
        healthy=sum(1 for c in rows if c.status in ("healthy", "degraded")),
        down=sum(1 for c in rows if c.status == "down"),
        unknown=sum(1 for c in rows if c.status == "unknown"),
        pending_approvals=db.scalar(select(func.count(OsActionRequest.id)).where(OsActionRequest.status == "pending")) or 0,
        executed_24h=db.scalar(
            select(func.count(OsActionRequest.id)).where(OsActionRequest.status == "executed", OsActionRequest.executed_at >= since)
        )
        or 0,
    )


@router.get("/connections", response_model=list[OsConnectionOut])
def list_connections(_: User = Manage, db: Session = Depends(get_db)) -> list[OsConnectionOut]:
    return [_conn_out(c) for c in db.scalars(select(OsConnection).order_by(OsConnection.name))]


@router.post("/connections", response_model=OsConnectionOut, status_code=201)
def create_connection(payload: OsConnectionIn, user: User = Manage, db: Session = Depends(get_db)) -> OsConnectionOut:
    conn = OsConnection(created_by=user.id, auth_type="none")
    _apply(conn, payload)
    db.add(conn)
    db.flush()
    os_service.audit(db, conn, "connection_created", f"Added {conn.name} ({conn.base_url})", user_id=user.id)
    db.commit()
    db.refresh(conn)
    return _conn_out(conn)


@router.get("/connections/{connection_id}", response_model=OsConnectionOut)
def get_connection(connection_id: int, _: User = Manage, db: Session = Depends(get_db)) -> OsConnectionOut:
    return _conn_out(_get_conn(db, connection_id))


@router.put("/connections/{connection_id}", response_model=OsConnectionOut)
def update_connection(connection_id: int, payload: OsConnectionIn, user: User = Manage, db: Session = Depends(get_db)) -> OsConnectionOut:
    conn = _get_conn(db, connection_id)
    _apply(conn, payload)
    os_service.audit(db, conn, "connection_updated", f"Updated {conn.name}", user_id=user.id)
    db.commit()
    return _conn_out(conn)


@router.delete("/connections/{connection_id}", status_code=204)
def delete_connection(connection_id: int, user: User = Manage, db: Session = Depends(get_db)) -> Response:
    conn = _get_conn(db, connection_id)
    os_service.audit(db, None, "connection_removed", f"Removed {conn.name} ({conn.base_url})", user_id=user.id)
    db.delete(conn)
    db.commit()
    return Response(status_code=204)


@router.post("/connections/{connection_id}/check", response_model=OsConnectionOut)
def check_connection(connection_id: int, user: User = Manage, db: Session = Depends(get_db)) -> OsConnectionOut:
    return _conn_out(os_service.check_health(db, _get_conn(db, connection_id), user.id))


@router.post("/connections/{connection_id}/sync", response_model=OsConnectionOut)
def sync_connection(connection_id: int, user: User = Manage, db: Session = Depends(get_db)) -> OsConnectionOut:
    return _conn_out(os_service.sync(db, _get_conn(db, connection_id), user.id))


@router.get("/activity", response_model=list[OsLogOut])
def activity(
    connection_id: int | None = None,
    limit: int = Query(default=200, ge=1, le=1000),
    _: User = Manage,
    db: Session = Depends(get_db),
) -> list[OsActionLog]:
    q = select(OsActionLog)
    if connection_id:
        q = q.where(OsActionLog.connection_id == connection_id)
    return list(db.scalars(q.order_by(OsActionLog.id.desc()).limit(limit)))


@router.get("/actions", response_model=list[OsActionOut])
def list_actions(
    status: str | None = Query(default=None, pattern="^(pending|approved|rejected|executed|failed)$"),
    _: User = Manage,
    db: Session = Depends(get_db),
) -> list[OsActionOut]:
    q = select(OsActionRequest)
    if status:
        q = q.where(OsActionRequest.status == status)
    return [_action_out(a) for a in db.scalars(q.order_by(OsActionRequest.id.desc()).limit(300))]


@router.post("/actions", response_model=OsActionOut, status_code=201)
def create_action(payload: OsActionCreate, user: User = Manage, db: Session = Depends(get_db)) -> OsActionOut:
    conn = _get_conn(db, payload.connection_id)
    try:
        action = os_service.create_action(
            db,
            conn,
            user,
            title=payload.title.strip(),
            action_type=payload.action_type,
            method=payload.method,
            path=payload.path.strip(),
            payload=payload.payload,
        )
    except connector.OsConnectorError as exc:
        raise AppError(400, "invalid_path", str(exc)) from exc
    return _action_out(action)


@router.post("/actions/ai-plan", response_model=OsActionOut, status_code=201)
def plan_action(payload: OsAiPlanRequest, user: User = Manage, db: Session = Depends(get_db)) -> OsActionOut:
    return _action_out(os_service.ai_plan(db, _get_conn(db, payload.connection_id), user, payload.instruction.strip()))


def _get_action(db: Session, action_id: int) -> OsActionRequest:
    action = db.get(OsActionRequest, action_id)
    if action is None:
        raise not_found("Action")
    return action


@router.post("/actions/{action_id}/approve", response_model=OsActionOut)
def approve_action(action_id: int, payload: OsActionReview, user: User = Approve, db: Session = Depends(get_db)) -> OsActionOut:
    action = _get_action(db, action_id)
    return _action_out(os_service.review(db, action, user, True, payload.confirm, payload.confirm_text))


@router.post("/actions/{action_id}/reject", response_model=OsActionOut)
def reject_action(action_id: int, user: User = Approve, db: Session = Depends(get_db)) -> OsActionOut:
    return _action_out(os_service.review(db, _get_action(db, action_id), user, False, False, None))
