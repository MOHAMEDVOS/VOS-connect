"""Carrier connection status, webhook URLs, and the platform settings only the owner can change.
Saved values (platform_config) replace the server environment's; Clear goes back to it. Secrets are only ever reported masked."""

from urllib.parse import urlsplit

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from app.config import get_settings
from app.services import platform_config as pc
from app.services.auth_dep import CurrentUser, require_owner
from app.services.responses import ok
from app.services.twilio_client import is_configured
from app.services.webhook_urls import SMS, VOICE, webhook_url

router = APIRouter(prefix="/api/integrations", tags=["integrations"])


class ApiKeyUpdate(BaseModel):
    api_key: str = Field(min_length=8, max_length=200)


class TwilioUpdate(BaseModel):
    account_sid: str = Field(pattern=r"^AC[0-9a-fA-F]{32}$")
    auth_token: str = Field(min_length=16, max_length=100)


class PublicUrlUpdate(BaseModel):
    url: str = Field(max_length=300)


class AnnouncementUpdate(BaseModel):
    text: str = Field(max_length=500)


def _state() -> dict:
    s = get_settings()
    sid = s.twilio_account_sid
    return {
        "assemblyai": {"configured": bool(s.assemblyai_api_key), "source": pc.source(pc.ASSEMBLYAI), "masked": pc.mask(s.assemblyai_api_key)},
        "twilio": {
            "configured": is_configured(),
            "source": pc.source(pc.TWILIO_TOKEN),
            "account_sid_masked": f"{sid[:6]}…{sid[-4:]}" if len(sid) > 10 else None,
            "signature_verification": s.verify_webhook_signatures,
        },
        "public_base_url": s.public_base_url,
        "public_base_url_source": pc.source(pc.PUBLIC_URL),
        "webhooks": {"twilio_voice": webhook_url(VOICE), "twilio_sms": webhook_url(SMS)},
        "recording_announcement": s.recording_announcement,
        "recording_announcement_source": pc.source(pc.ANNOUNCEMENT),
    }


@router.get("")
async def status(_: CurrentUser = Depends(require_owner)):
    return ok(_state())


@router.put("/assemblyai")
async def set_assemblyai_key(payload: ApiKeyUpdate, _: CurrentUser = Depends(require_owner)):
    key = payload.api_key.strip()
    if not await pc.assemblyai_key_works(key):
        raise HTTPException(422, "AssemblyAI rejected this key. Check it and try again.")
    await pc.save(pc.ASSEMBLYAI, key)
    return ok(_state())


@router.delete("/assemblyai")
async def reset_assemblyai_key(_: CurrentUser = Depends(require_owner)):
    await pc.clear(pc.ASSEMBLYAI)
    return ok(_state())


@router.put("/twilio")
async def set_twilio_credentials(payload: TwilioUpdate, _: CurrentUser = Depends(require_owner)):
    sid, token = payload.account_sid, payload.auth_token.strip()
    if not await pc.twilio_credentials_work(sid, token):
        raise HTTPException(422, "Twilio rejected this account SID and auth token. Check them and try again.")
    await pc.save(pc.TWILIO_SID, sid)
    await pc.save(pc.TWILIO_TOKEN, token)
    return ok(_state())


@router.delete("/twilio")
async def reset_twilio_credentials(_: CurrentUser = Depends(require_owner)):
    await pc.clear(pc.TWILIO_SID, pc.TWILIO_TOKEN)
    return ok(_state())


@router.put("/public-url")
async def set_public_url(payload: PublicUrlUpdate, _: CurrentUser = Depends(require_owner)):
    url = payload.url.strip().rstrip("/")
    parts = urlsplit(url)
    if parts.scheme not in ("http", "https") or not parts.netloc or parts.path or parts.query:
        raise HTTPException(422, "Enter the site address only, like https://app.example.com")
    await pc.save(pc.PUBLIC_URL, url)
    return ok(_state())


@router.delete("/public-url")
async def reset_public_url(_: CurrentUser = Depends(require_owner)):
    await pc.clear(pc.PUBLIC_URL)
    return ok(_state())


@router.put("/recording-announcement")
async def set_recording_announcement(payload: AnnouncementUpdate, _: CurrentUser = Depends(require_owner)):
    await pc.save(pc.ANNOUNCEMENT, payload.text.strip())
    return ok(_state())


@router.delete("/recording-announcement")
async def reset_recording_announcement(_: CurrentUser = Depends(require_owner)):
    await pc.clear(pc.ANNOUNCEMENT)
    return ok(_state())
