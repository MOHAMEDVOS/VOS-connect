"""Tenant-defined extra statuses a lead can be set to, alongside the fixed
New / Interested / Not interested outcomes that drive the KPI math -- see
app.models.statuses.BUILTIN_STATUSES. A custom status never counts toward
interested_rate; it is just an extra bucket to filter and report by.
"""

from uuid import UUID

import asyncpg
from fastapi import APIRouter, Depends, HTTPException, status

from app.db import tenant_tx
from app.models.schemas import LeadStatusCreate
from app.models.statuses import BUILTIN_STATUSES
from app.services.auth_dep import CurrentUser, current_user, require_admin
from app.services.responses import ok

router = APIRouter(prefix="/api/lead-statuses", tags=["lead_statuses"])


@router.get("")
async def list_lead_statuses(user: CurrentUser = Depends(current_user)):
    async with tenant_tx(user.tenant_id) as conn:
        rows = await conn.fetch("SELECT id, name::text AS name, color FROM lead_statuses ORDER BY name")
    return ok([dict(r) for r in rows])


@router.post("", status_code=status.HTTP_201_CREATED)
async def create_lead_status(payload: LeadStatusCreate, user: CurrentUser = Depends(require_admin)):
    if payload.name.lower() in BUILTIN_STATUSES:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, f'"{payload.name}" is already a built-in status')
    async with tenant_tx(user.tenant_id) as conn:
        try:
            row = await conn.fetchrow(
                "INSERT INTO lead_statuses (tenant_id, name, color) VALUES ($1,$2,$3) "
                "RETURNING id, name::text AS name, color",
                user.tenant_id, payload.name, payload.color,
            )
        except asyncpg.UniqueViolationError:
            raise HTTPException(status.HTTP_400_BAD_REQUEST, f'A status named "{payload.name}" already exists')
    return ok(dict(row))


@router.delete("/{status_id}")
async def delete_lead_status(status_id: UUID, user: CurrentUser = Depends(require_admin)):
    async with tenant_tx(user.tenant_id) as conn:
        name = await conn.fetchval("SELECT name FROM lead_statuses WHERE id = $1", status_id)
        if name is None:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "Status not found")
        in_use = await conn.fetchval("SELECT 1 FROM leads WHERE status = $1 LIMIT 1", name)
        if in_use:
            raise HTTPException(
                status.HTTP_400_BAD_REQUEST,
                f'"{name}" is still set on one or more leads -- move them to another status first',
            )
        await conn.execute("DELETE FROM lead_statuses WHERE id = $1", status_id)
    return ok({"id": status_id})
