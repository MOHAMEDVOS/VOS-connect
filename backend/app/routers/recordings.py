"""Call recordings. Twilio URLs need our credentials, so audio is proxied through this app."""

import logging
from datetime import date
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Response, status

from app.db import fetch_page, tenant_tx
from app.models.schemas import BulkDeleteRequest
from app.services import recording_store
from app.services.auth_dep import CurrentUser, current_user, require_admin
from app.services.filters import Where, check_date_range
from app.services.responses import deleted_and_skipped, ok, with_audio_url
from app.services.route_paths import RECORDING_AUDIO_ROUTE, RECORDINGS_PREFIX

log = logging.getLogger(__name__)


router = APIRouter(prefix=RECORDINGS_PREFIX, tags=["recordings"])


class RecordingFilters:
    """The Call History list's query filters."""

    def __init__(
        self,
        campaign_id: UUID | None = None,
        status: str | None = None,
        kind: str | None = None,
        date_from: date | None = None,
        date_to: date | None = None,
        q: str | None = None,
    ):
        self.campaign_id, self.lead_status, self.kind = campaign_id, status, kind
        self.date_from, self.date_to = check_date_range(date_from, date_to)
        self.q = q

    def sql(self) -> tuple[str, list]:
        w = Where()
        w.equals("c.campaign_id", self.campaign_id)
        w.equals("l.status", self.lead_status)
        w.equals("c.kind", self.kind)
        w.day_range("c.occurred_at", self.date_from, self.date_to)
        w.phone(self.q, "l.phone_e164")
        return w.sql()


async def _fetch(tenant_id: UUID, filters: RecordingFilters, limit: int, offset: int = 0):
    return await fetch_page(tenant_id, """
            SELECT c.id, c.kind, c.occurred_at, c.duration_seconds, c.was_answered,
                   c.recording_url, c.lead_id, l.phone_e164, l.status AS lead_status,
                   c.campaign_id, ca.name AS campaign_name,
                   n.phone_e164 AS tracking_number,
                   t.status AS transcript_status, t.summary, t.intent, t.caller_name
            FROM contacts c
            JOIN leads l      ON l.id = c.lead_id
            JOIN campaigns ca ON ca.id = c.campaign_id
            LEFT JOIN tracking_numbers n ON n.id = c.tracking_number_id
            LEFT JOIN call_transcripts t ON t.contact_id = c.id
            """, filters, "ORDER BY c.occurred_at DESC", limit, offset)


@router.get("")
async def list_recordings(
    user: CurrentUser = Depends(current_user),
    filters: RecordingFilters = Depends(),
    limit: int = Query(default=100, le=500, ge=1),
    offset: int = Query(default=0, ge=0),
):
    out = []
    for r in await _fetch(user.tenant_id, filters, limit, offset):
        out.append(with_audio_url(dict(r)))
    return ok(out)


@router.get(RECORDING_AUDIO_ROUTE)
async def stream_audio(contact_id: UUID, user: CurrentUser = Depends(current_user)):
    """Serve the stored or freshly fetched recording; the tenant check stops guessed ids."""
    async with tenant_tx(user.tenant_id) as conn:
        url = await recording_store.recording_url(conn, contact_id)
    if not url:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Recording not found")

    try:
        audio = await recording_store.load_audio(user.tenant_id, contact_id, url)
    except recording_store.RecordingUnavailable as exc:
        log.error("recording fetch failed for %s: %s", contact_id, exc)
        raise HTTPException(status.HTTP_502_BAD_GATEWAY, "Could not load recording") from exc

    if audio is None:
        raise HTTPException(status.HTTP_502_BAD_GATEWAY, "Could not load recording")

    return Response(
        content=audio,
        media_type="audio/mpeg",
        headers={"Cache-Control": "private, max-age=3600"},
    )


@router.post("/bulk-delete")
async def bulk_delete(payload: BulkDeleteRequest, user: CurrentUser = Depends(require_admin)):
    """Deletes the call row (calls only), so this page cannot delete texts."""
    async with tenant_tx(user.tenant_id) as conn:
        deleted = await conn.fetch(
            "DELETE FROM contacts WHERE id = ANY($1::uuid[]) AND kind = 'call' RETURNING id",
            payload.ids,
        )
    return ok(deleted_and_skipped(payload.ids, deleted))
