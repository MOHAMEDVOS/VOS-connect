import asyncio
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, status

from app.db import tenant_tx
from app.models.schemas import BulkDeleteRequest, LeadStatusUpdate, NoteCreate
from app.models.statuses import BUILTIN_STATUSES, NEW
from app.services.phone import phone_search_clause
from app.services.auth_dep import CurrentUser, current_user, require_admin
from app.services.google_sheets import EXPORT_ROW_LIMIT, Column, create_formatted_sheet
from app.services.responses import audio_url, deleted_and_skipped, ok

router = APIRouter(prefix="/api/leads", tags=["leads"])

# Quiet for 3 days after a new inquiry, or the last call went unanswered. Computed, never set by hand.
NEEDS_ATTENTION_SQL = (
    f"COALESCE((l.status = '{NEW}' AND l.last_contact_at < now() - interval '3 days') "
    "OR (lc.kind = 'call' AND lc.was_answered = false), false)"
)


_NOTES_SQL = """
    SELECT n.id, n.body, n.created_at, n.author_id, u.email::text AS author
    FROM lead_notes n LEFT JOIN users u ON u.id = n.author_id
"""


class LeadFilters:
    """The query filters the list and the Sheets export share."""

    def __init__(
        self,
        campaign_id: UUID | None = None,
        status: str | None = None,
        needs_attention: bool | None = None,
        q: str | None = None,
    ):
        self.campaign_id, self.lead_status = campaign_id, status
        self.needs_attention, self.q = needs_attention, q

    def sql(self) -> tuple[str, list]:
        """(WHERE clause, its arguments)."""
        args: list = []
        where = []
        if self.campaign_id:
            args.append(self.campaign_id)
            where.append(f"l.campaign_id = ${len(args)}")
        if self.lead_status:
            args.append(self.lead_status)
            where.append(f"l.status = ${len(args)}")
        if self.needs_attention is not None:
            args.append(self.needs_attention)
            where.append(f"({NEEDS_ATTENTION_SQL}) = ${len(args)}")
        if search := phone_search_clause(self.q, args, "l.phone_e164"):
            where.append(search)
        return (f"WHERE {' AND '.join(where)}" if where else ""), args


async def _fetch(tenant_id: UUID, filters: LeadFilters, limit: int, offset: int = 0):
    clause, args = filters.sql()
    args.extend([limit, offset])
    async with tenant_tx(tenant_id) as conn:
        return await conn.fetch(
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


@router.get("")
async def list_leads(
    user: CurrentUser = Depends(current_user),
    filters: LeadFilters = Depends(),
    limit: int = Query(default=100, le=500, ge=1),
    offset: int = Query(default=0, ge=0),
):
    return ok([dict(r) for r in await _fetch(user.tenant_id, filters, limit, offset)])


@router.get("/export")
async def export_leads(user: CurrentUser = Depends(current_user), filters: LeadFilters = Depends()):
    rows = await _fetch(user.tenant_id, filters, EXPORT_ROW_LIMIT + 1)
    truncated = len(rows) > EXPORT_ROW_LIMIT
    rows = rows[:EXPORT_ROW_LIMIT]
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
    # Everyone on the team gets every export, whoever made it.
    async with tenant_tx(user.tenant_id) as conn:
        team = [r["email"] for r in await conn.fetch("SELECT email::text AS email FROM users WHERE is_active")]
    url = await asyncio.to_thread(create_formatted_sheet, "Leads", columns, data_rows, user.email, team)
    return ok({"url": url, "truncated": truncated})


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
            user.tenant_id, lead_id, previous, new_status, payload.note, user.id,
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
        # Foreign keys bypass row-level security, so check the lead is visible to this tenant.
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
