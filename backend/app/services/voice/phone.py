"""Phone number helpers shared by calls and WhatsApp (wa_id is digits with the country code)."""

import re


def digits(number: str | None) -> str:
    return re.sub(r"\D", "", number or "")


def dial_number(raw: str, country_code: str = "91") -> str:
    """International format for dialling, e.g. +919876543210. Raises ValueError."""
    s = (raw or "").strip()
    d = digits(s)
    if s.startswith("+"):
        out = d
    elif s.startswith("00"):
        out = d[2:]
    elif len(d) == 10:
        out = country_code + d
    elif len(d) == 11 and d.startswith("0"):
        out = country_code + d[1:]
    else:
        out = d
    if not 8 <= len(out) <= 15:
        raise ValueError("Enter a phone number, e.g. +91 98765 43210.")
    return "+" + out


def normalize_or_raw(raw: str, country_code: str = "91") -> str:
    try:
        return dial_number(raw, country_code)
    except ValueError:
        return (raw or "").strip()[:40]


def phone_key(number: str | None) -> str:
    """Last 10 digits: matches the same line written as 098..., +9198... or 9198..."""
    d = digits(number)
    return d[-10:] if len(d) >= 10 else d
