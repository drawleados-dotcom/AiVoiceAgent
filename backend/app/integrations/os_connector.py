"""HTTP connector for external OS / ERP systems.

Credentials are decrypted only inside this module, only for the outgoing request.
Requests are constrained to the connection's own host.
"""

import json
import time
from dataclasses import dataclass
from typing import Any
from urllib.parse import urlsplit

import httpx

from app.core.config import settings
from app.core.crypto import decrypt_json
from app.models.os_manager import OsConnection

ALLOWED_METHODS = {"GET", "POST", "PUT", "PATCH", "DELETE"}
STORED_BODY_LIMIT = 20_000


class OsConnectorError(Exception):
    pass


@dataclass
class OsResponse:
    status_code: int
    ok: bool
    latency_ms: int
    content_type: str
    body_text: str
    json_body: Any | None


def validate_base_url(url: str) -> str:
    parts = urlsplit(url.strip())
    if parts.scheme not in ("http", "https") or not parts.netloc:
        raise OsConnectorError("Connection URL must be an absolute http(s) URL.")
    if parts.username or parts.password:
        raise OsConnectorError("Do not put credentials in the URL. Use the authentication settings.")
    if settings.is_production and parts.scheme != "https":
        raise OsConnectorError("HTTPS is required for external systems in production.")
    return url.strip().rstrip("/")


def validate_path(path: str) -> str:
    path = (path or "").strip()
    if not path:
        return ""
    if not path.startswith("/") or "://" in path or path.startswith("//") or "\\" in path:
        raise OsConnectorError("Path must be relative to the connection URL and start with '/'.")
    if any(seg == ".." for seg in path.split("?")[0].split("/")):
        raise OsConnectorError("Path may not contain '..'.")
    return path


def build_url(base_url: str, path: str) -> str:
    url = validate_base_url(base_url) + validate_path(path)
    if urlsplit(url).netloc != urlsplit(base_url).netloc:
        raise OsConnectorError("Request host does not match the connection host.")
    return url


def _auth(conn: OsConnection) -> tuple[dict[str, str], httpx.BasicAuth | None]:
    creds = decrypt_json(conn.credentials_encrypted)
    headers: dict[str, str] = {}
    auth = None
    if conn.auth_type == "api_key" and creds.get("api_key"):
        headers[conn.auth_header_name or "X-API-Key"] = creds["api_key"]
    elif conn.auth_type == "bearer" and creds.get("token"):
        headers["Authorization"] = f"Bearer {creds['token']}"
    elif conn.auth_type == "basic" and creds.get("username"):
        auth = httpx.BasicAuth(creds["username"], creds.get("password", ""))
    return headers, auth


def request(
    conn: OsConnection,
    method: str,
    path: str,
    payload: Any | None = None,
    timeout: float | None = None,
) -> OsResponse:
    method = method.upper()
    if method not in ALLOWED_METHODS:
        raise OsConnectorError(f"Method {method} is not allowed.")
    url = build_url(conn.base_url, path)
    headers, auth = _auth(conn)
    headers["Accept"] = "application/json, text/plain;q=0.9, */*;q=0.5"
    started = time.perf_counter()
    try:
        with httpx.Client(timeout=timeout or settings.os_request_timeout_seconds, follow_redirects=False) as client:
            with client.stream(
                method,
                url,
                headers=headers,
                auth=auth,
                json=payload if method != "GET" and payload is not None else None,
            ) as resp:
                chunks: list[bytes] = []
                size = 0
                for chunk in resp.iter_bytes():
                    size += len(chunk)
                    if size > settings.os_max_response_bytes:
                        raise OsConnectorError("Response exceeded the maximum allowed size.")
                    chunks.append(chunk)
                raw = b"".join(chunks)
                status = resp.status_code
                content_type = resp.headers.get("content-type", "")
    except httpx.TimeoutException as exc:
        raise OsConnectorError("Request timed out.") from exc
    except httpx.HTTPError as exc:
        raise OsConnectorError(f"Connection failed: {exc.__class__.__name__}") from exc

    latency = int((time.perf_counter() - started) * 1000)
    text = raw.decode("utf-8", errors="replace")
    parsed = None
    if "json" in content_type:
        try:
            parsed = json.loads(text) if text else None
        except ValueError:
            parsed = None
    return OsResponse(
        status_code=status,
        ok=200 <= status < 300,
        latency_ms=latency,
        content_type=content_type,
        body_text=text[:STORED_BODY_LIMIT],
        json_body=parsed,
    )
