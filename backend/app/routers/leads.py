import asyncio
from datetime import datetime, timezone
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, status

from app.db import tenant_tx
from app.models.schemas import BUILTIN_STATUSES, BulkDeleteRequest, LeadStatusUpdate, NoteCreate
from app.routers.recordings import audio_url
from app.services.phone import phone_search_clause
from app.services.auth_dep import CurrentUser, current_user, require_admin
from app.services.google_sheets import Column, create_formatted_sheet
from app.services.responses import deleted_and_skipped, ok

router = APIRouter(prefix="/api/leads", tags=["leads"])

# A lead needs a human's attention when it's gone quiet after a new inquiry,
# or its most recent contact was a call nobody picked up. Purely computed
# from existing columns -- no new table, no field anyone has to set by hand.
NEEDS_ATTENTION_SQL = (
    "COALESCE((l.status = 'new' AND l.last_contact_at < now() - interval '3 days') "
    "OR (lc.kind = 'call' AND lc.was_answered = false), false)"
)


_NOTES_SQL = """
    SELECT n.id, n.body, n.created_at, n.author_id, u.email::text AS author
    FROM lead_notes n LEFT JOIN users u ON u.id = n.author_id
"""


@router.get("")
async def list_leads(
    user: CurrentUser = Depends(current_user),
    campaign_id: UUID | None = None,
    status_filter: str | None = Query(default=None, alias="status"),
    needs_attention: bool | None = None,
    q: str | None = None,
    limit: int = Query(default=100, le=500, ge=1),
    offset: int = Query(default=0, ge=0),
):
    where, args = [], []
    if campaign_id:
        args.append(campaign_id)
        where.append(f"l.campaign_id = ${len(args)}")
    if status_filter:
        args.append(status_filter)
        where.append(f"l.status = ${len(args)}")
    if needs_attention is not None:
        args.append(needs_attention)
        where.append(f"({NEEDS_ATTENTION_SQL}) = ${len(args)}")
    if search := phone_search_clause(q, args, "l.phone_e164"):
        where.append(search)
    clause = f"WHERE {' AND '.join(where)}" if where else ""

    args.extend([limit, offset])
    async with tenant_tx(user.tenant_id) as conn:
        rows = await conn.fetch(
            f"""
            SELECT l.id, l.campaign_id, c.name AS campaign_name, l.phone_e164,
                   l.first_contact_at, l.last_contact_at, l.status, l.status_note,
                   count(ct.id)                                        AS contact_count,
                   count(ct.id) FILTER (WHERE ct.kind = 'call')        AS call_count,
                   count(ct.id) FILTER (WHERE ct.kind = 'sms')         AS sms_count,
                   {NEEDS_ATTENTION_SQL} AS needs_attention
            FROM leads l
            JOIN campaigns c ON c.id = l.campaign_id
            LEFT JOIN contacts ct ON ct.lead_id = l.id
            LEFT JOIN LATERAL (
                SELECT kind, was_answered FROM contacts
                WHERE lead_id = l.id ORDER BY occurred_at DESC LIMIT 1
            ) lc ON true
            {clause}
            GROUP BY l.id, c.name, lc.kind, lc.was_answered
            ORDER BY {NEEDS_ATTENTION_SQL} DESC, l.last_contact_at DESC
            LIMIT ${len(args) - 1} OFFSET ${len(args)}
            """,
            *args,
        )
    return ok([dict(r) for r in rows])


@router.get("/export")
async def export_leads(
    user: CurrentUser = Depends(current_user),
    campaign_id: UUID | None = None,
    status_filter: str | None = Query(default=None, alias="status"),
    needs_attention: bool | None = None,
    q: str | None = None,
):
    where, args = [], []
    if campaign_id:
        args.append(campaign_id)
        where.append(f"l.campaign_id = ${len(args)}")
    if status_filter:
        args.append(status_filter)
        where.append(f"l.status = ${len(args)}")
    if needs_attention is not None:
        args.append(needs_attention)
        where.append(f"({NEEDS_ATTENTION_SQL}) = ${len(args)}")
    if search := phone_search_clause(q, args, "l.phone_e164"):
        where.append(search)
    clause = f"WHERE {' AND '.join(where)}" if where else ""

    async with tenant_tx(user.tenant_id) as conn:
        rows = await conn.fetch(
            f"""
            SELECT l.id, l.phone_e164, c.name AS campaign_name, l.status,
                   l.first_contact_at, l.last_contact_at,
                   count(ct.id) FILTER (WHERE ct.kind = 'call') AS call_count,
                   count(ct.id) FILTER (WHERE ct.kind = 'sms')  AS sms_count,
                   {NEEDS_ATTENTION_SQL} AS needs_attention
            FROM leads l
            JOIN campaigns c ON c.id = l.campaign_id
            LEFT JOIN contacts ct ON ct.lead_id = l.id
            LEFT JOIN LATERAL (
                SELECT kind, was_answered FROM contacts
                WHERE lead_id = l.id ORDER BY occurred_at DESC LIMIT 1
            ) lc ON true
            {clause}
            GROUP BY l.id, c.name, lc.kind, lc.was_answered
            ORDER BY {NEEDS_ATTENTION_SQL} DESC, l.last_contact_at DESC
            LIMIT 5000
            """,
            *args,
        )

    columns = [
        Column("Phone", "phone"), Column("Campaign", "text"), Column("Status", "status"),
        Column("First Contact", "datetime"), Column("Last Contact", "datetime"),
        Column("Calls", "number"), Column("Texts", "number"), Column("Needs Attention", "flag"),
    ]
    data_rows = [
        [r["phone_e164"], r["campaign_name"], r["status"],
         r["first_contact_at"], r["last_contact_at"],
         r["call_count"], r["sms_count"], r["needs_attention"]]
        for r in rows
    ]
    name = f"VOS Connect Leads — {datetime.now(timezone.utc):%Y-%m-%d %H:%M}"
    url = await asyncio.to_thread(create_formatted_sheet, name, columns, data_rows, user.email)
    return ok({"url": url})


@router.get("/{lead_id}")
async def get_lead(lead_id: UUID, user: CurrentUser = Depends(current_user)):
    async with tenant_tx(user.tenant_id) as conn:
        lead = await conn.fetchrow(
            """
            SELECT l.*, c.name AS campaign_name
            FROM leads l JOIN campaigns c ON c.id = l.campaign_id
            WHERE l.id = $1
            """,
            lead_id,
        )
        if lead is None:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "Lead not found")
        contacts = await conn.fetch(
            """
            SELECT c.id, c.kind, c.direction, c.occurred_at, c.duration_seconds,
                   c.recording_url, c.was_answered, c.body,
                   t.status AS transcript_status, t.summary, t.intent
            FROM contacts c LEFT JOIN call_transcripts t ON t.contact_id = c.id
            WHERE c.lead_id = $1 ORDER BY c.occurred_at DESC
            """,
            lead_id,
        )
        history = await conn.fetch(
            """
            SELECT e.from_status, e.to_status, e.note, e.changed_at, u.email::text AS changed_by
            FROM lead_status_events e
            LEFT JOIN users u ON u.id = e.changed_by
            WHERE e.lead_id = $1 ORDER BY e.changed_at DESC
            """,
            lead_id,
        )
    return ok({
        **dict(lead),
        "contacts": [
            dict(c) | ({"audio_url": audio_url(c["id"])} if c["recording_url"] else {})
            for c in contacts
        ],
        "status_history": [dict(h) for h in history],
    })


@router.patch("/{lead_id}/status")
async def update_status(
    lead_id: UUID,
    payload: LeadStatusUpdate,
    user: CurrentUser = Depends(current_user),
):
    """Move a lead through the funnel and record who did it.

    The status change and its audit event are written in one transaction, so
    the history can never disagree with the current status.
    """
    async with tenant_tx(user.tenant_id) as conn:
        previous = await conn.fetchval(
            "SELECT status FROM leads WHERE id = $1 FOR UPDATE", lead_id
        )
        if previous is None:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "Lead not found")

        new_status = payload.status
        if new_status not in BUILTIN_STATUSES:
            canonical = await conn.fetchval(
                "SELECT name::text FROM lead_statuses WHERE name = $1", new_status
            )
            if canonical is None:
                raise HTTPException(status.HTTP_400_BAD_REQUEST, f'Unknown status "{new_status}"')
            new_status = canonical

        row = await conn.fetchrow(
            """
            UPDATE leads SET status = $2, status_note = $3,
                             status_updated_at = now(), status_updated_by = $4
            WHERE id = $1
            RETURNING id, status, status_note, status_updated_at
            """,
            lead_id, new_status, payload.note, user.id,
        )
        await conn.execute(
            """
            INSERT INTO lead_status_events (tenant_id, lead_id, from_status,
                                            to_status, note, changed_by, changed_at)
            VALUES ($1,$2,$3,$4,$5,$6, clock_timestamp())
            """,
            user.tenant_id, lead_id, previous, payload.status, payload.note, user.id,
        )
    return ok(dict(row))


@router.get("/{lead_id}/notes")
async def list_notes(lead_id: UUID, user: CurrentUser = Depends(current_user)):
    async with tenant_tx(user.tenant_id) as conn:
        rows = await conn.fetch(_NOTES_SQL + " WHERE n.lead_id = $1 ORDER BY n.created_at DESC", lead_id)
    return ok([dict(r) for r in rows])


@router.post("/{lead_id}/notes", status_code=status.HTTP_201_CREATED)
async def add_note(lead_id: UUID, payload: NoteCreate, user: CurrentUser = Depends(current_user)):
    async with tenant_tx(user.tenant_id) as conn:
        # Foreign keys are not subject to row-level security, so check the lead
        # is visible to this tenant instead of trusting the id.
        if not await conn.fetchval("SELECT 1 FROM leads WHERE id = $1", lead_id):
            raise HTTPException(status.HTTP_404_NOT_FOUND, "Lead not found")
        note_id = await conn.fetchval(
            "INSERT INTO lead_notes (tenant_id, lead_id, author_id, body) VALUES ($1,$2,$3,$4) RETURNING id",
            user.tenant_id, lead_id, user.id, payload.body,
        )
        row = await conn.fetchrow(_NOTES_SQL + " WHERE n.id = $1", note_id)
    return ok(dict(row))


@router.delete("/{lead_id}/notes/{note_id}")
async def delete_note(lead_id: UUID, note_id: UUID, user: CurrentUser = Depends(current_user)):
    """The author can remove their own note; owners and admins can remove any."""
    async with tenant_tx(user.tenant_id) as conn:
        note = await conn.fetchrow(
            "SELECT author_id FROM lead_notes WHERE id = $1 AND lead_id = $2", note_id, lead_id
        )
        if note is None:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "Note not found")
        if note["author_id"] != user.id and user.role not in ("owner", "admin"):
            raise HTTPException(status.HTTP_403_FORBIDDEN, "Only the author or an admin can delete this note")
        await conn.execute("DELETE FROM lead_notes WHERE id = $1", note_id)
    return ok({"id": note_id})


@router.post("/bulk-delete")
async def bulk_delete(payload: BulkDeleteRequest, user: CurrentUser = Depends(require_admin)):
    """Hard delete. Cascades to that lead's contacts and status history --
    this removes the call/text record entirely, not just the lead row."""
    async with tenant_tx(user.tenant_id) as conn:
        deleted = await conn.fetch(
            "DELETE FROM leads WHERE id = ANY($1::uuid[]) RETURNING id", payload.ids
        )
    return ok(deleted_and_skipped(payload.ids, deleted))
