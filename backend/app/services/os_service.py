import json
import re
from typing import Any

from sqlalchemy.orm import Session

from app.auth.permissions import OS_APPROVE
from app.core.errors import AppError
from app.database.base import utcnow
from app.integrations import os_connector as connector
from app.models.os_manager import OsActionLog, OsActionRequest, OsConnection
from app.models.user import User
from app.services.activity import notify
from app.services.ai import AIMessage, build_provider
from app.services.settings_service import get_setting

METHOD_PERMISSION = {"GET": "read", "POST": "create", "PUT": "update", "PATCH": "update", "DELETE": "delete"}


def audit(
    db: Session,
    conn: OsConnection | None,
    event: str,
    detail: str,
    *,
    user_id: int | None = None,
    action_id: int | None = None,
    success: bool = True,
) -> None:
    db.add(
        OsActionLog(
            connection_id=conn.id if conn else None,
            connection_name=conn.name if conn else "",
            action_id=action_id,
            event=event,
            detail=detail[:4000],
            success=success,
            user_id=user_id,
        )
    )


def required_permission(action_type: str, method: str) -> str:
    if action_type == "trigger_automation":
        return "automation"
    return METHOD_PERMISSION[method]


def ensure_allowed(conn: OsConnection, action_type: str, method: str) -> None:
    if not conn.is_active:
        raise AppError(400, "connection_inactive", "This connection is disabled.")
    perm = required_permission(action_type, method)
    if not (conn.permissions or {}).get(perm):
        raise AppError(403, "os_permission_denied", f"“{perm}” is not permitted for {conn.name}. Change it in the connection settings.")


def _timeout(db: Session) -> float:
    return float(get_setting(db, "os").get("request_timeout_seconds") or 15)


def check_health(db: Session, conn: OsConnection, user_id: int | None) -> OsConnection:
    now = utcnow()
    try:
        resp = connector.request(conn, "GET", conn.health_path or "/", timeout=_timeout(db))
        conn.last_latency_ms = resp.latency_ms
        if resp.ok:
            conn.status = "degraded" if resp.latency_ms > 3000 else "healthy"
            conn.last_error = None
        else:
            conn.status = "down"
            conn.last_error = f"HTTP {resp.status_code}"
    except connector.OsConnectorError as exc:
        conn.status = "down"
        conn.last_latency_ms = None
        conn.last_error = str(exc)
    conn.last_checked_at = now
    audit(db, conn, "health_check", f"Status: {conn.status}" + (f" ({conn.last_error})" if conn.last_error else ""), user_id=user_id, success=conn.status != "down")
    db.commit()
    return conn


def sync(db: Session, conn: OsConnection, user_id: int | None) -> OsConnection:
    if not conn.sync_path:
        raise AppError(400, "sync_not_configured", "Set a sync path for this connection first.")
    ensure_allowed(conn, "view_records", "GET")
    try:
        resp = connector.request(conn, "GET", conn.sync_path, timeout=_timeout(db))
        ok = resp.ok
        detail = f"HTTP {resp.status_code} in {resp.latency_ms} ms"
    except connector.OsConnectorError as exc:
        ok, detail = False, str(exc)
    conn.sync_status = "ok" if ok else "failed"
    if ok:
        conn.last_synced_at = utcnow()
    audit(db, conn, "sync", detail, user_id=user_id, success=ok)
    db.commit()
    return conn


def execute(db: Session, action: OsActionRequest, user_id: int | None) -> OsActionRequest:
    conn = action.connection
    ensure_allowed(conn, action.action_type, action.method)
    try:
        resp = connector.request(conn, action.method, action.path, action.payload, timeout=_timeout(db))
        action.response_status = resp.status_code
        action.response_body = resp.body_text
        action.status = "executed" if resp.ok else "failed"
        action.error = None if resp.ok else f"External system returned HTTP {resp.status_code}."
        if resp.ok and "json" not in resp.content_type and resp.body_text:
            action.error = "Response was not JSON."
    except connector.OsConnectorError as exc:
        action.status = "failed"
        action.error = str(exc)
    action.executed_at = utcnow()
    audit(
        db,
        conn,
        "action_executed" if action.status == "executed" else "action_failed",
        f"{action.method} {action.path} — {action.title}" + (f" ({action.error})" if action.error else ""),
        user_id=user_id,
        action_id=action.id,
        success=action.status == "executed",
    )
    db.commit()
    return action


def create_action(
    db: Session,
    conn: OsConnection,
    user: User,
    *,
    title: str,
    action_type: str,
    method: str,
    path: str,
    payload: Any,
    source: str = "manual",
    instruction: str | None = None,
) -> OsActionRequest:
    connector.validate_path(path)
    ensure_allowed(conn, action_type, method)
    # Reads requested by a person run immediately. Every write, and every AI-proposed
    # action, waits for explicit approval.
    requires_approval = method != "GET" or source == "ai"
    action = OsActionRequest(
        connection_id=conn.id,
        title=title,
        action_type=action_type,
        method=method,
        path=path,
        payload=payload if method != "GET" else None,
        source=source,
        instruction=instruction,
        status="pending" if requires_approval else "approved",
        requires_approval=requires_approval,
        requested_by=user.id,
    )
    db.add(action)
    db.flush()
    audit(db, conn, "action_requested", f"{method} {path} — {title}", user_id=user.id, action_id=action.id)
    if requires_approval:
        notify(
            db,
            pref_key="os_approvals",
            type="os_approval",
            title=f"Approval needed: {title}",
            body=f"{conn.name}: {method} {path}",
            link="/os/actions",
            permission=OS_APPROVE,
        )
        db.commit()
        return action
    action.reviewed_by = user.id
    action.reviewed_at = utcnow()
    db.commit()
    return execute(db, action, user.id)


def review(db: Session, action: OsActionRequest, user: User, approve: bool, confirm: bool, confirm_text: str | None) -> OsActionRequest:
    if action.status != "pending":
        raise AppError(409, "already_reviewed", "This request has already been reviewed.")
    if not approve:
        action.status = "rejected"
        action.reviewed_by = user.id
        action.reviewed_at = utcnow()
        audit(db, action.connection, "action_rejected", f"{action.method} {action.path} — {action.title}", user_id=user.id, action_id=action.id)
        db.commit()
        return action
    if not confirm:
        raise AppError(400, "confirmation_required", "Confirm the action before approving it.")
    if action.method == "DELETE" and (confirm_text or "").strip().upper() != "DELETE":
        raise AppError(400, "confirmation_required", "Type DELETE to approve a delete operation.")
    action.status = "approved"
    action.reviewed_by = user.id
    action.reviewed_at = utcnow()
    audit(db, action.connection, "action_approved", f"{action.method} {action.path} — {action.title}", user_id=user.id, action_id=action.id)
    db.commit()
    return execute(db, action, user.id)


_PLAN_PROMPT = """You convert an operator's request into exactly one HTTP call against an external business system.
Respond with a single JSON object and nothing else:
{"title": "<short title>", "action_type": "<read_dashboard|get_report|check_status|view_records|create_task|trigger_automation|api_call>",
 "method": "<GET|POST|PUT|PATCH|DELETE>", "path": "/relative/path?query", "payload": <object or null>}
Rules: the path must be relative and start with '/'. Prefer GET when the request only reads data.
Only use endpoints described in the API notes. If the request cannot be mapped, return {"error": "<reason>"}."""


def ai_plan(db: Session, conn: OsConnection, user: User, instruction: str) -> OsActionRequest:
    if not get_setting(db, "os").get("ai_planning_enabled", True):
        raise AppError(400, "ai_planning_disabled", "AI planning is disabled in OS Manager settings.")
    provider, _ = build_provider(db)
    context = (
        f"System: {conn.name} ({conn.category})\nBase URL: {conn.base_url}\n"
        f"Health path: {conn.health_path or '-'}\nSync path: {conn.sync_path or '-'}\n"
        f"Allowed: {', '.join(k for k, v in (conn.permissions or {}).items() if v) or 'none'}\n"
        f"API notes:\n{conn.api_notes or '(none provided)'}"
    )
    raw = provider.complete([AIMessage(role="user", content=f"{context}\n\nRequest: {instruction}")], _PLAN_PROMPT)
    match = re.search(r"\{.*\}", raw, re.DOTALL)
    try:
        plan = json.loads(match.group(0)) if match else {}
    except ValueError:
        plan = {}
    if not plan or plan.get("error"):
        raise AppError(422, "ai_plan_failed", plan.get("error") or "The AI could not map this request to an API call.")
    method = str(plan.get("method", "GET")).upper()
    action_type = str(plan.get("action_type", "api_call"))
    if method not in METHOD_PERMISSION or action_type not in {
        "read_dashboard", "get_report", "check_status", "view_records", "create_task", "trigger_automation", "api_call"
    }:
        raise AppError(422, "ai_plan_failed", "The AI proposed an unsupported action.")
    try:
        path = connector.validate_path(str(plan.get("path", "")))
    except connector.OsConnectorError as exc:
        raise AppError(422, "ai_plan_failed", f"The AI proposed an invalid path: {exc}") from exc
    if not path:
        raise AppError(422, "ai_plan_failed", "The AI did not propose a path.")
    payload = plan.get("payload") if isinstance(plan.get("payload"), (dict, list)) else None
    return create_action(
        db,
        conn,
        user,
        title=str(plan.get("title") or instruction)[:200],
        action_type=action_type,
        method=method,
        path=path,
        payload=payload,
        source="ai",
        instruction=instruction,
    )
