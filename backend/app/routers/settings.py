"""Small per-tenant settings. Today that is the time zone charts are drawn in."""

from fastapi import APIRouter, Depends, HTTPException, status

from app.db import tenant_timezone, tenant_tx
from app.models.schemas import TimezoneUpdate
from app.services.auth_dep import CurrentUser, current_user, require_admin
from app.services.responses import ok

router = APIRouter(prefix="/api/settings", tags=["settings"])


@router.get("")
async def read_settings(user: CurrentUser = Depends(current_user)):
    async with tenant_tx(user.tenant_id) as conn:
        return ok({"timezone": await tenant_timezone(conn, user.tenant_id)})


@router.put("")
async def update_settings(payload: TimezoneUpdate, user: CurrentUser = Depends(require_admin)):
    async with tenant_tx(user.tenant_id) as conn:
        saved = await conn.fetchval("SELECT set_tenant_timezone($1)", payload.timezone)
    if saved is None:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, f'Unknown time zone "{payload.timezone}"')
    return ok({"timezone": saved})
