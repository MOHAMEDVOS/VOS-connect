import base64
import hashlib
import hmac

from app.config import get_settings


def verify_twilio(signature: str | None, url: str, params: dict[str, str]) -> bool:
    """Twilio signs the full URL plus every POST param (sorted, HMAC-SHA1).

    `url` must match exactly what Twilio requested -- rebuilt from
    PUBLIC_BASE_URL since Railway's proxy hides the real host.
    """
    settings = get_settings()
    if not settings.verify_webhook_signatures:
        return True
    if not signature or not settings.twilio_auth_token:
        return False

    payload = url + "".join(f"{k}{params[k]}" for k in sorted(params))
    digest = hmac.new(
        settings.twilio_auth_token.encode(), payload.encode("utf-8"), hashlib.sha1
    ).digest()
    return hmac.compare_digest(base64.b64encode(digest).decode(), signature)
