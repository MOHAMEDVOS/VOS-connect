import re

_DIGITS = re.compile(r"\D")


def to_e164(raw: str | None) -> str | None:
    """Normalise a carrier number to E.164, so one homeowner matches across calls and texts."""
    if not raw:
        return None
    raw = raw.strip()
    if raw.startswith("+"):
        digits = _DIGITS.sub("", raw)
        return f"+{digits}" if digits else None

    digits = _DIGITS.sub("", raw)
    if not digits:
        return None
    return f"+1{digits}" if len(digits) == 10 else f"+{digits}"


def display_phone(e164: str | None) -> str:
    """'(602) 555-0123' for a US number; anything else is shown as stored."""
    if not e164:
        return ""
    digits = _DIGITS.sub("", e164)
    if len(digits) == 11 and digits[0] == "1":
        digits = digits[1:]
    if len(digits) == 10:
        return f"({digits[0:3]}) {digits[3:6]}-{digits[6:10]}"
    return e164


def phone_search_pattern(q: str | None) -> str | None:
    """LIKE pattern for "phone contains these digits" (formatting ignored), or None when q has no digits."""
    digits = _DIGITS.sub("", q or "")
    return f"%{digits}%" if digits else None
