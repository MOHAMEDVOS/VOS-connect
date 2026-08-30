"""Carrier connection status and the URLs a carrier needs to reach us.

Credentials live in environment variables, not the database -- they are the
platform's own carrier account, shared across every client, and a secret in a table is a
secret in every backup. This endpoint reports whether they are set and never
returns them.
"""

from fastapi import APIRouter, Depends

from app.config import get_settings
from app.services.auth_dep import CurrentUser, require_owner
from app.services.responses import ok

router = APIRouter(prefix="/api/integrations", tags=["integrations"])


@router.get("")
async def status(_: CurrentUser = Depends(require_owner)):
    s = get_settings()
    base = s.public_base_url.rstrip("/")
    sid = s.twilio_account_sid
    return ok({
        "twilio": {
            "configured": bool(sid and s.twilio_auth_token),
            # Enough to confirm which account is wired up, not enough to use.
            "account_sid_masked": f"{sid[:6]}…{sid[-4:]}" if len(sid) > 10 else None,
            "signature_verification": s.verify_webhook_signatures,
        },
        "public_base_url": s.public_base_url,
        "webhooks": {
            "twilio_voice": f"{base}/webhooks/twilio/voice",
            "twilio_sms": f"{base}/webhooks/twilio/sms",
        },
        "recording_announcement": s.recording_announcement,
    })
