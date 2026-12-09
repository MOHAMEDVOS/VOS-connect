"""Call recordings, listed on their own rather than buried per-lead.

Twilio URLs need account credentials to play, so they're proxied through this
app instead of shipping those credentials to the browser.
"""

import asyncio
import logging
from datetime import date, timedelta
from uuid import UUID

import httpx
from fastapi import APIRouter, Depends, HTTPException, Query, Response, status

from app.db import tenant_tx
from app.models.schemas import BulkDeleteRequest
from app.services import twilio_client
from app.services.phone import phone_search_clause
from app.services.auth_dep import CurrentUser, current_user, require_admin
from app.services.google_sheets import Column, create_formatted_sheet
from app.services.responses import deleted_and_skipped, ok

log = logging.getLogger(__name__)


def _fmt_duration(seconds: int | None) -> str:
    if not seconds:
        return ""
    return f"{seconds // 60}:{seconds % 60:02d}"
router = APIRouter(prefix="/api/recordings", tags=["recordings"])


def audio_url(contact_id) -> str:
    """The browser plays this, not the carrier URL -- see stream_audio below."""
    return f"/api/recordings/{contact_id}/audio"


@router.get("")
async def list_recordings(
    user: CurrentUser = Depends(current_user),
    campaign_id: UUID | None = None,
    status: str | None = None,
    kind: str | None = None,
    date_from: date | None = None,
    date_to: date | None = None,
    q: str | None = None,
    limit: int = Query(default=100, le=500, ge=1),
    offset: int = Query(default=0, ge=0),
):
    args: list = []
    where = []
    if campaign_id:
        args.append(campaign_id)
        where.append(f"c.campaign_id = ${len(args)}")
    if status:
        args.append(status)
        where.append(f"l.status = ${len(args)}")
    if kind:
        args.append(kind)
        where.append(f"c.kind = ${len(args)}")
    if date_from:
        args.append(date_from)
        where.append(f"c.occurred_at >= ${len(args)}")
    if date_to:
        args.append(date_to)
        where.append(f"c.occurred_at < ${len(args)}::date + interval '1 day'")
    if search := phone_search_clause(q, args, "l.phone_e164"):
        where.append(search)
    clause = f"WHERE {' AND '.join(where)}" if where else ""

    args.extend([limit, offset])
    async with tenant_tx(user.tenant_id) as conn:
        rows = await conn.fetch(
            f"""
            SELECT c.id, c.kind, c.occurred_at, c.duration_seconds, c.was_answered,
                   c.recording_url, c.lead_id, l.phone_e164, l.status AS lead_status,
                   c.campaign_id, ca.name AS campaign_name,
                   n.phone_e164 AS tracking_number,
                   t.status AS transcript_status, t.summary, t.intent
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

    out = []
    for r in rows:
        d = dict(r)
        has_recording = d.pop("recording_url") is not None
        if has_recording:
            d["audio_url"] = audio_url(d["id"])
        out.append(d)
    return ok(out)


@router.get("/export")
async def export_recordings(
    user: CurrentUser = Depends(current_user),
    campaign_id: UUID | None = None,
    status_filter: str | None = Query(default=None, alias="status"),
    kind: str | None = None,
    date_from: date | None = None,
    date_to: date | None = None,
    q: str | None = None,
):
    args: list = []
    where = []
    if campaign_id:
        args.append(campaign_id)
        where.append(f"c.campaign_id = ${len(args)}")
    if status_filter:
        args.append(status_filter)
        where.append(f"l.status = ${len(args)}")
    if kind:
        args.append(kind)
        where.append(f"c.kind = ${len(args)}")
    if date_from:
        args.append(date_from)
        where.append(f"c.occurred_at >= ${len(args)}")
    if date_to:
        args.append(date_to)
        where.append(f"c.occurred_at < ${len(args)}::date + interval '1 day'")
    if search := phone_search_clause(q, args, "l.phone_e164"):
        where.append(search)
    clause = f"WHERE {' AND '.join(where)}" if where else ""

    async with tenant_tx(user.tenant_id) as conn:
        rows = await conn.fetch(
            f"""
            SELECT c.kind, c.occurred_at, l.phone_e164, ca.name AS campaign_name,
                   c.duration_seconds, c.was_answered, l.status AS lead_status
            FROM contacts c
            JOIN leads l      ON l.id = c.lead_id
            JOIN campaigns ca ON ca.id = c.campaign_id
            {clause}
            ORDER BY c.occurred_at DESC
            LIMIT 5000
            """,
            *args,
        )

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
    name = "E-mail Audit"
    url = await asyncio.to_thread(create_formatted_sheet, name, columns, data_rows, user.email)
    return ok({"url": url})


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
