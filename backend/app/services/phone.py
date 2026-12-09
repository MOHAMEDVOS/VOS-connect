import re

_DIGITS = re.compile(r"\D")


def to_e164(raw: str | None) -> str | None:
    """Normalise a carrier-supplied number to E.164.

    Twilio sends numbers in inconsistent formats depending on the source --
    +15551234567, 5551234567, or (555) 123-4567. Storing a single canonical form
    is what lets us match a homeowner across calls and texts.
    """
    if not raw:
        return None
    raw = raw.strip()
    if raw.startswith("+"):
        digits = _DIGITS.sub("", raw)
        return f"+{digits}" if digits else None

    digits = _DIGITS.sub("", raw)
    if not digits:
        return None
    if len(digits) == 10:
        return f"+1{digits}"
    if len(digits) == 11 and digits.startswith("1"):
        return f"+{digits}"
    return f"+{digits}"


def phone_search_clause(q: str | None, args: list, column: str) -> str | None:
    """SQL for "phone contains these digits", or None when q has no digits.

    Formatting is ignored: "(555) 888-12" and "+1 555 888 12" both reduce to
    digits and match inside the stored E.164 number. `args` gets the parameter.
    """
    digits = _DIGITS.sub("", q or "")
    if not digits:
        return None
    args.append(f"%{digits}%")
    return f"{column} LIKE ${len(args)}"
