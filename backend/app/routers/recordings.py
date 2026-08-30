"""Call recordings, listed on their own rather than buried per-lead.

Twilio recording URLs need the account credentials to play, so they are proxied
through this app instead of handed to the browser raw -- otherwise the dashboard
would have to ship Twilio credentials to the client to play anything.
"""

import logging
from uuid import UUID

import httpx
from fastapi import APIRouter, Depends, HTTPException, Query, Response, status

from app.config import get_settings
from app.db import tenant_tx
from app.models.schemas import BulkDeleteRequest
from app.services.auth_dep import CurrentUser, current_user, require_admin
from app.services.responses import ok

log = logging.getLogger(__name__)
router = APIRouter(prefix="/api/recordings", tags=["recordings"])


@router.get("")
async def list_recordings(
    user: CurrentUser = Depends(current_user),
    campaign_id: UUID | None = None,
    limit: int = Query(default=100, le=500, ge=1),
    offset: int = Query(default=0, ge=0),
):
    args: list = []
    where = ["c.recording_url IS NOT NULL"]
    if campaign_id:
        args.append(campaign_id)
        where.append(f"c.campaign_id = ${len(args)}")

    args.extend([limit, offset])
    async with tenant_tx(user.tenant_id) as conn:
        rows = await conn.fetch(
            f"""
            SELECT c.id, c.occurred_at, c.duration_seconds, c.was_answered,
                   c.lead_id, l.phone_e164, l.status AS lead_status,
                   c.campaign_id, ca.name AS campaign_name,
                   n.phone_e164 AS tracking_number
            FROM contacts c
            JOIN leads l      ON l.id = c.lead_id
            JOIN campaigns ca ON ca.id = c.campaign_id
            LEFT JOIN tracking_numbers n ON n.id = c.tracking_number_id
            WHERE {' AND '.join(where)}
            ORDER BY c.occurred_at DESC
            LIMIT ${len(args) - 1} OFFSET ${len(args)}
            """,
            *args,
        )
    return ok([
        dict(r)
        | {
            "id": str(r["id"]),
            "lead_id": str(r["lead_id"]),
            "campaign_id": str(r["campaign_id"]),
            # The browser plays this, not the carrier URL.
            "audio_url": f"/api/recordings/{r['id']}/audio",
        }
        for r in rows
    ])


@router.get("/{contact_id}/audio")
async def stream_audio(contact_id: UUID, user: CurrentUser = Depends(current_user)):
    """Fetch the recording from the carrier and hand it to the browser.

    The tenant check happens here, so one client can never play another's calls
    by guessing a contact id.
    """
    async with tenant_tx(user.tenant_id) as conn:
        url = await conn.fetchval(
            "SELECT recording_url FROM contacts WHERE id = $1", contact_id
        )
    if not url:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Recording not found")

    settings = get_settings()
    auth = (
        (settings.twilio_account_sid, settings.twilio_auth_token)
        if settings.twilio_account_sid and "twilio.com" in url
        else None
    )
    try:
        async with httpx.AsyncClient(timeout=30, follow_redirects=True) as client:
            resp = await client.get(url if url.endswith(".mp3") else f"{url}.mp3", auth=auth)
    except httpx.HTTPError as exc:
        log.error("recording fetch failed for %s: %s", contact_id, exc)
        raise HTTPException(status.HTTP_502_BAD_GATEWAY, "Could not load recording") from exc

    if resp.status_code >= 300:
        raise HTTPException(status.HTTP_502_BAD_GATEWAY, "Could not load recording")

    return Response(
        content=resp.content,
        media_type="audio/mpeg",
        headers={"Cache-Control": "private, max-age=3600"},
    )


@router.post("/bulk-delete")
async def bulk_delete(payload: BulkDeleteRequest, user: CurrentUser = Depends(require_admin)):
    """Deletes the call event itself, not just the recording URL -- there is
    nothing else on that row worth keeping once the recording is gone. Scoped
    to rows that actually have a recording, so this can't be used to delete an
    arbitrary text message through the Recordings page."""
    async with tenant_tx(user.tenant_id) as conn:
        deleted = await conn.fetch(
            "DELETE FROM contacts WHERE id = ANY($1::uuid[]) AND recording_url IS NOT NULL RETURNING id",
            payload.ids,
        )
    deleted_ids = {str(r["id"]) for r in deleted}
    skipped = [str(i) for i in payload.ids if str(i) not in deleted_ids]
    return ok({"deleted": list(deleted_ids), "skipped": skipped})
