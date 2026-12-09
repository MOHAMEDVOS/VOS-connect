from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, status

from app.db import tenant_tx
from app.models.schemas import BulkDeleteRequest, LeadLabelsUpdate, LeadStatusUpdate
from app.routers.labels import fetch_labels_by_lead
from app.routers.recordings import audio_url
from app.services.auth_dep import CurrentUser, current_user, require_admin
from app.services.responses import deleted_and_skipped, ok

router = APIRouter(prefix="/api/leads", tags=["leads"])


@router.get("")
async def list_leads(
    user: CurrentUser = Depends(current_user),
    campaign_id: UUID | None = None,
    status_filter: str | None = Query(default=None, alias="status"),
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
    clause = f"WHERE {' AND '.join(where)}" if where else ""

    args.extend([limit, offset])
    async with tenant_tx(user.tenant_id) as conn:
        rows = await conn.fetch(
            f"""
            SELECT l.id, l.campaign_id, c.name AS campaign_name, l.phone_e164,
                   l.first_contact_at, l.last_contact_at, l.status, l.status_note,
                   count(ct.id)                                        AS contact_count,
                   count(ct.id) FILTER (WHERE ct.kind = 'call')        AS call_count,
                   count(ct.id) FILTER (WHERE ct.kind = 'sms')         AS sms_count
            FROM leads l
            JOIN campaigns c ON c.id = l.campaign_id
            LEFT JOIN contacts ct ON ct.lead_id = l.id
            {clause}
            GROUP BY l.id, c.name
            ORDER BY l.last_contact_at DESC
            LIMIT ${len(args) - 1} OFFSET ${len(args)}
            """,
            *args,
        )
        labels_by_lead = await fetch_labels_by_lead(conn, [r["id"] for r in rows])
        return ok([dict(r) | {"labels": labels_by_lead.get(r["id"], [])} for r in rows])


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
            SELECT id, kind, direction, occurred_at, duration_seconds,
                   recording_url, was_answered, body
            FROM contacts WHERE lead_id = $1 ORDER BY occurred_at DESC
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

        row = await conn.fetchrow(
            """
            UPDATE leads SET status = $2, status_note = $3,
                             status_updated_at = now(), status_updated_by = $4
            WHERE id = $1
            RETURNING id, status, status_note, status_updated_at
            """,
            lead_id, payload.status, payload.note, user.id,
        )
        await conn.execute(
            """
            INSERT INTO lead_status_events (tenant_id, lead_id, from_status,
                                            to_status, note, changed_by)
            VALUES ($1,$2,$3,$4,$5,$6)
            """,
            user.tenant_id, lead_id, previous, payload.status, payload.note, user.id,
        )
    return ok(dict(row))


@router.put("/{lead_id}/labels")
async def set_lead_labels(
    lead_id: UUID, payload: LeadLabelsUpdate, user: CurrentUser = Depends(current_user)
):
    async with tenant_tx(user.tenant_id) as conn:
        exists = await conn.fetchval("SELECT 1 FROM leads WHERE id = $1", lead_id)
        if not exists:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "Lead not found")

        if payload.label_ids:
            valid = await conn.fetch(
                "SELECT id FROM labels WHERE id = ANY($1::uuid[])", payload.label_ids
            )
            if len(valid) != len(set(payload.label_ids)):
                raise HTTPException(status.HTTP_400_BAD_REQUEST, "One or more labels not found")

        await conn.execute("DELETE FROM lead_labels WHERE lead_id = $1", lead_id)
        if payload.label_ids:
            await conn.executemany(
                "INSERT INTO lead_labels (tenant_id, lead_id, label_id) VALUES ($1,$2,$3)",
                [(user.tenant_id, lead_id, lid) for lid in payload.label_ids],
            )
    return ok({"label_ids": payload.label_ids})


@router.post("/bulk-delete")
async def bulk_delete(payload: BulkDeleteRequest, user: CurrentUser = Depends(require_admin)):
    """Hard delete. Cascades to that lead's contacts and status history --
    this removes the call/text record entirely, not just the lead row."""
    async with tenant_tx(user.tenant_id) as conn:
        deleted = await conn.fetch(
            "DELETE FROM leads WHERE id = ANY($1::uuid[]) RETURNING id", payload.ids
        )
    return ok(deleted_and_skipped(payload.ids, deleted))
