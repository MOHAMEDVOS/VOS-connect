"""Carrier connection status and the URLs a carrier needs to reach us.

Credentials live in env vars, not the database -- a secret in a table is a
secret in every backup. This reports whether they're set, never returns them.
"""

from fastapi import APIRouter, Depends

from app.config import get_settings
from app.services.auth_dep import CurrentUser, require_owner
from app.services.responses import ok
from app.services.twilio_client import is_configured, webhook_url

router = APIRouter(prefix="/api/integrations", tags=["integrations"])


@router.get("")
async def status(_: CurrentUser = Depends(require_owner)):
    s = get_settings()
    sid = s.twilio_account_sid
    return ok({
        "twilio": {
            "configured": is_configured(),
            # Enough to confirm which account is wired up, not enough to use.
            "account_sid_masked": f"{sid[:6]}…{sid[-4:]}" if len(sid) > 10 else None,
            "signature_verification": s.verify_webhook_signatures,
        },
        "public_base_url": s.public_base_url,
        "webhooks": {
            "twilio_voice": webhook_url("/webhooks/twilio/voice"),
            "twilio_sms": webhook_url("/webhooks/twilio/sms"),
        },
        "recording_announcement": s.recording_announcement,
    })
