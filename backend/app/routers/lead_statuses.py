"""Tenant-defined statuses, alongside the built-in ones in app.models.statuses. Custom statuses never count toward interested_rate."""

from uuid import UUID

import asyncpg
from fastapi import APIRouter, Depends, HTTPException, status

from app.db import tenant_tx
from app.models.schemas import BuiltinStatusUpdate, LeadStatusCreate, StatusDescriptionUpdate
from app.models.statuses import BUILTIN_DEFAULTS
from app.services.auth_dep import CurrentUser, current_user, require_admin
from app.services.lead_status import builtin_status
from app.services.responses import ok

router = APIRouter(prefix="/api/lead-statuses", tags=["lead_statuses"])


def clean_description(text: str | None) -> str | None:
    return (text or "").strip() or None


@router.get("")
async def list_lead_statuses(user: CurrentUser = Depends(current_user)):
    async with tenant_tx(user.tenant_id) as conn:
        rows = await conn.fetch(
            "SELECT id, name::text AS name, color, description FROM lead_statuses ORDER BY name"
        )
    return ok([dict(r) for r in rows])


@router.get("/builtin")
async def list_builtin_statuses(user: CurrentUser = Depends(current_user)):
    async with tenant_tx(user.tenant_id) as conn:
        rows = await conn.fetch("SELECT key, label, color, description FROM builtin_status_overrides")
    edited = {r["key"]: r for r in rows}
    return ok([
        {"key": key, "label": (e := edited.get(key)) and e["label"] or key.capitalize(),
         "color": e["color"] if e else color, "description": e["description"] if e else hint}
        for key, (color, hint) in BUILTIN_DEFAULTS.items()
    ])


@router.put("/builtin/{key}")
async def update_builtin_status(key: str, payload: BuiltinStatusUpdate, user: CurrentUser = Depends(require_admin)):
    if key not in BUILTIN_DEFAULTS:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Status not found")
    async with tenant_tx(user.tenant_id) as conn:
        await conn.execute(
            "INSERT INTO builtin_status_overrides (tenant_id, key, label, color, description) VALUES ($1,$2,$3,$4,$5) "
            "ON CONFLICT (tenant_id, key) DO UPDATE SET label = $3, color = $4, description = $5",
            user.tenant_id, key, payload.label.strip(), payload.color, clean_description(payload.description),
        )
    return ok({"key": key})


@router.post("", status_code=status.HTTP_201_CREATED)
async def create_lead_status(payload: LeadStatusCreate, user: CurrentUser = Depends(require_admin)):
    if builtin_status(payload.name):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, f'"{payload.name}" is already a built-in status')
    async with tenant_tx(user.tenant_id) as conn:
        try:
            row = await conn.fetchrow(
                "INSERT INTO lead_statuses (tenant_id, name, color, description) VALUES ($1,$2,$3,$4) "
                "RETURNING id, name::text AS name, color, description",
                user.tenant_id, payload.name, payload.color, clean_description(payload.description),
            )
        except asyncpg.UniqueViolationError:
            raise HTTPException(status.HTTP_400_BAD_REQUEST, f'A status named "{payload.name}" already exists')
    return ok(dict(row))


@router.patch("/{status_id}")
async def update_lead_status(status_id: UUID, payload: StatusDescriptionUpdate, user: CurrentUser = Depends(require_admin)):
    async with tenant_tx(user.tenant_id) as conn:
        row = await conn.fetchrow(
            "UPDATE lead_statuses SET description = $2 WHERE id = $1 "
            "RETURNING id, name::text AS name, color, description",
            status_id, clean_description(payload.description),
        )
    if row is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Status not found")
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
