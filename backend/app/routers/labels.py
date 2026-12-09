"""Tenant-defined tags a lead can carry, independent of leads.status."""

from uuid import UUID

import asyncpg
from fastapi import APIRouter, Depends, HTTPException, status

from app.db import tenant_tx
from app.models.schemas import LabelCreate
from app.services.auth_dep import CurrentUser, current_user, require_admin
from app.services.responses import ok

router = APIRouter(prefix="/api/labels", tags=["labels"])


async def fetch_labels_by_lead(conn: asyncpg.Connection, lead_ids: list[UUID]) -> dict[UUID, list[dict]]:
    if not lead_ids:
        return {}
    rows = await conn.fetch(
        """
        SELECT ll.lead_id, l.id, l.name, l.color
        FROM lead_labels ll JOIN labels l ON l.id = ll.label_id
        WHERE ll.lead_id = ANY($1::uuid[])
        ORDER BY l.name
        """,
        lead_ids,
    )
    out: dict[UUID, list[dict]] = {}
    for r in rows:
        out.setdefault(r["lead_id"], []).append({"id": r["id"], "name": r["name"], "color": r["color"]})
    return out


@router.get("")
async def list_labels(user: CurrentUser = Depends(current_user)):
    async with tenant_tx(user.tenant_id) as conn:
        rows = await conn.fetch("SELECT id, name::text AS name, color FROM labels ORDER BY name")
    return ok([dict(r) for r in rows])


@router.post("", status_code=status.HTTP_201_CREATED)
async def create_label(payload: LabelCreate, user: CurrentUser = Depends(require_admin)):
    async with tenant_tx(user.tenant_id) as conn:
        try:
            row = await conn.fetchrow(
                "INSERT INTO labels (tenant_id, name, color) VALUES ($1,$2,$3) "
                "RETURNING id, name::text AS name, color",
                user.tenant_id, payload.name, payload.color,
            )
        except asyncpg.UniqueViolationError:
            raise HTTPException(status.HTTP_400_BAD_REQUEST, f'A label named "{payload.name}" already exists')
    return ok(dict(row))


@router.delete("/{label_id}")
async def delete_label(label_id: UUID, user: CurrentUser = Depends(require_admin)):
    async with tenant_tx(user.tenant_id) as conn:
        row = await conn.fetchval("DELETE FROM labels WHERE id = $1 RETURNING id", label_id)
    if row is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Label not found")
    return ok({"id": row})
