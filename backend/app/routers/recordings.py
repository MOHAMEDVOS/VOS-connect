"""Call recordings, listed on their own rather than buried per-lead.

Twilio URLs need account credentials to play, so they're proxied through this
app instead of shipping those credentials to the browser.
"""

import asyncio
import logging
from datetime import UTC, date, datetime, timedelta
from uuid import UUID

import httpx
from fastapi import APIRouter, Depends, HTTPException, Query, Response, status

from app.db import tenant_tx
from app.models.schemas import BulkDeleteRequest
from app.services import twilio_client
from app.services.phone import phone_search_clause
from app.services.auth_dep import CurrentUser, current_user, require_admin
from app.services.google_sheets import EXPORT_ROW_LIMIT, Column, create_formatted_sheet
from app.services.responses import audio_url, deleted_and_skipped, ok

log = logging.getLogger(__name__)


router = APIRouter(prefix="/api/recordings", tags=["recordings"])


class RecordingFilters:
    """The query filters the list and the Sheets export share."""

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
        self.date_from, self.date_to, self.q = date_from, date_to, q

    def sql(self) -> tuple[str, list]:
        """(WHERE clause, its arguments)."""
        args: list = []
        where = []
        if self.campaign_id:
            args.append(self.campaign_id)
            where.append(f"c.campaign_id = ${len(args)}")
        if self.lead_status:
            args.append(self.lead_status)
            where.append(f"l.status = ${len(args)}")
        if self.kind:
            args.append(self.kind)
            where.append(f"c.kind = ${len(args)}")
        if self.date_from:
            args.append(self.date_from)
            where.append(f"c.occurred_at >= ${len(args)}")
        if self.date_to:
            args.append(self.date_to)
            where.append(f"c.occurred_at < ${len(args)}::date + interval '1 day'")
        if search := phone_search_clause(self.q, args, "l.phone_e164"):
            where.append(search)
        return (f"WHERE {' AND '.join(where)}" if where else ""), args


async def _fetch(tenant_id: UUID, filters: RecordingFilters, limit: int, offset: int = 0):
    clause, args = filters.sql()
    args.extend([limit, offset])
    async with tenant_tx(tenant_id) as conn:
        return await conn.fetch(
            f"""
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
            {clause}
            ORDER BY c.occurred_at DESC
            LIMIT ${len(args) - 1} OFFSET ${len(args)}
            """,
            *args,
        )


@router.get("")
async def list_recordings(
    user: CurrentUser = Depends(current_user),
    filters: RecordingFilters = Depends(),
    limit: int = Query(default=100, le=500, ge=1),
    offset: int = Query(default=0, ge=0),
):
    out = []
    for r in await _fetch(user.tenant_id, filters, limit, offset):
        d = dict(r)
        if d.pop("recording_url") is not None:
            d["audio_url"] = audio_url(d["id"])
        out.append(d)
    return ok(out)


@router.get("/export")
async def export_recordings(user: CurrentUser = Depends(current_user), filters: RecordingFilters = Depends()):
    rows = await _fetch(user.tenant_id, filters, EXPORT_ROW_LIMIT + 1)
    truncated = len(rows) > EXPORT_ROW_LIMIT
    rows = rows[:EXPORT_ROW_LIMIT]
    columns = [
        Column("Phone", "phone"), Column("Campaign", "text"), Column("Type", "text"), Column("Answered", "flag_ok"),
        Column("First Contact", "datetime"), Column("Last Contact", "datetime"),
        Column("Duration", "text"), Column("Status", "status"),
    ]
    data_rows = [
        [r["phone_e164"], r["campaign_name"], r["kind"].upper(), r["was_answered"],
         r["occurred_at"], r["occurred_at"] + timedelta(seconds=r["duration_seconds"] or 0),
         _fmt_duration(r["duration_seconds"]), r["lead_status"]]
        for r in rows
    ]
    name = f"VOS Connect Call History — {datetime.now(UTC):%Y-%m-%d %H:%M}"
    url = await asyncio.to_thread(create_formatted_sheet, name, columns, data_rows, user.email)
    return ok({"url": url, "truncated": truncated})


def _fmt_duration(seconds: int | None) -> str:
    return f"{seconds // 60}:{seconds % 60:02d}" if seconds else ""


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

    try:
        resp = await twilio_client.fetch_recording(url)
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
    nothing else on that row worth keeping once it's gone. Scoped to calls
    (recorded or not), so this can't be used to delete an arbitrary text
    message through the Recordings page."""
    async with tenant_tx(user.tenant_id) as conn:
        deleted = await conn.fetch(
            "DELETE FROM contacts WHERE id = ANY($1::uuid[]) AND kind = 'call' RETURNING id",
            payload.ids,
        )
    return ok(deleted_and_skipped(payload.ids, deleted))
