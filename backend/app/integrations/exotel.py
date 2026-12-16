"""Exotel Voice API client (v1). Credentials stay on the server.

Outgoing calls connect the customer either straight to the Ai Voice Vision voice stream
(Connect Voice AI: StreamUrl) or to an Exotel flow that holds a Voicebot applet
pointing at the same stream (Url = the flow). Incoming calls reach the stream
through a flow on the ExoPhone.
"""

from dataclasses import dataclass
from typing import Any

import httpx

HOSTS = ("api.exotel.com", "api.in.exotel.com")


class ExotelError(Exception):
    def __init__(self, message: str, status: int | None = None):
        super().__init__(message)
        self.message = message
        self.status = status


@dataclass(frozen=True)
class ExotelConfig:
    account_sid: str = ""
    api_key: str = ""
    api_token: str = ""
    api_host: str = HOSTS[0]
    caller_id: str = ""  # default ExoPhone
    app_id: str = ""  # optional flow ID for outgoing calls

    @property
    def enabled(self) -> bool:
        return bool(self.account_sid and self.api_key and self.api_token and self.caller_id)


def _error_message(resp: httpx.Response) -> str:
    if resp.status_code == 401:
        return "Exotel rejected the API key or token (401)."
    if resp.status_code == 404:
        return "Exotel did not find this account. Check the Account SID and the region (subdomain)."
    try:
        data = resp.json()
        exc = data.get("RestException") or data.get("error") or {}
        if isinstance(exc, dict) and exc.get("Message"):
            return f"Exotel: {exc['Message']}"
        if isinstance(exc, dict) and exc.get("message"):
            return f"Exotel: {exc['message']}"
    except ValueError:
        pass
    return f"Exotel returned HTTP {resp.status_code}."


def _request(cfg: ExotelConfig, method: str, path: str, **kwargs: Any) -> dict[str, Any]:
    host = cfg.api_host if cfg.api_host in HOSTS else HOSTS[0]
    url = f"https://{host}/v1/Accounts/{cfg.account_sid}/{path}"
    try:
        resp = httpx.request(method, url, auth=(cfg.api_key, cfg.api_token), timeout=20, **kwargs)
    except httpx.HTTPError as exc:
        raise ExotelError(f"Could not reach Exotel: {exc.__class__.__name__}") from exc
    if resp.status_code >= 400:
        raise ExotelError(_error_message(resp), status=resp.status_code)
    try:
        data = resp.json()
    except ValueError as exc:
        raise ExotelError("Unexpected response from Exotel.") from exc
    return data if isinstance(data, dict) else {}


def check_credentials(cfg: ExotelConfig) -> None:
    """Raises ExotelError unless Exotel accepts the account SID, API key and token."""
    if not (cfg.account_sid and cfg.api_key and cfg.api_token):
        raise ExotelError("Enter the Account SID, API key and API token.")
    _request(cfg, "GET", "Calls.json", params={"PageSize": 1})


def _call_sid(data: dict[str, Any]) -> str:
    call = data.get("Call") or {}
    sid = call.get("Sid") if isinstance(call, dict) else None
    if not sid:
        raise ExotelError("Exotel did not return a call ID.")
    return str(sid)


def call_to_stream(
    cfg: ExotelConfig,
    *,
    to: str,
    caller_id: str,
    stream_url: str,
    status_callback: str,
    custom_field: str,
    time_limit: int,
    record: bool,
) -> str:
    """Connect Voice AI: dial `to` and connect the answered call to the bot WebSocket. Returns the call SID."""
    data = {
        "From": to,
        "CallerId": caller_id,
        "StreamUrl": stream_url,
        "StreamType": "bidirectional",
        "StreamName": f"aios-{custom_field}"[:32],
        "StatusCallback": status_callback,
        "StatusCallbackEvents[]": "terminal",
        "StatusCallbackContentType": "application/json",
        "CustomField": custom_field[:128],
        "TimeLimit": str(time_limit),
        "Record": "true" if record else "false",
    }
    return _call_sid(_request(cfg, "POST", "Calls/connect.json", data=data))


def call_to_flow(
    cfg: ExotelConfig,
    *,
    to: str,
    caller_id: str,
    status_callback: str,
    custom_field: str,
    time_limit: int,
) -> str:
    """Dial `to` and run the configured flow (with its Voicebot applet). Returns the call SID."""
    data = {
        "From": to,
        "CallerId": caller_id,
        "Url": f"http://my.exotel.com/{cfg.account_sid}/exoml/start_voice/{cfg.app_id}",
        "CallType": "trans",
        "TimeLimit": str(time_limit),
        "TimeOut": "30",
        "StatusCallback": status_callback,
        "CustomField": custom_field[:128],
    }
    return _call_sid(_request(cfg, "POST", "Calls/connect.json", data=data))
