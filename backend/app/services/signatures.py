import base64
import hashlib
import hmac

from app.config import get_settings


def verify_twilio(signature: str | None, url: str, params: dict[str, str]) -> bool:
    """Twilio signs the full URL plus every POST param, sorted by key, HMAC-SHA1.

    `url` must be exactly the URL Twilio requested, including scheme and host.
    Behind Railway's proxy the request object sees an internal host, so we
    rebuild it from PUBLIC_BASE_URL -- a mismatch here is the usual cause of
    signature failures in deployed environments.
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
