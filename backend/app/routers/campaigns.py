from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, status

from app.db import build_set_clause, tenant_tx
from app.models.schemas import BulkDeleteRequest, CampaignCreate, CampaignUpdate
from app.services.auth_dep import CurrentUser, current_user, require_admin
from app.services.responses import ok

router = APIRouter(prefix="/api/campaigns", tags=["campaigns"])


@router.post("", status_code=status.HTTP_201_CREATED)
async def create_campaign(
    payload: CampaignCreate, user: CurrentUser = Depends(require_admin)
):
    async with tenant_tx(user.tenant_id) as conn:
        row = await conn.fetchrow(
            """
            INSERT INTO campaigns (tenant_id, name, list_name, mailed_at, mailed_count, notes)
            VALUES ($1,$2,$3,$4,$5,$6)
            RETURNING id, name, list_name, mailed_at, mailed_count, notes, created_at
            """,
            user.tenant_id, payload.name, payload.list_name,
            payload.mailed_at, payload.mailed_count, payload.notes,
        )
    return ok(dict(row))


@router.get("/{campaign_id}")
async def get_campaign(campaign_id: UUID, user: CurrentUser = Depends(current_user)):
    async with tenant_tx(user.tenant_id) as conn:
        row = await conn.fetchrow("SELECT * FROM campaigns WHERE id = $1", campaign_id)
        if row is None:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "Campaign not found")
        numbers = await conn.fetch(
            """
            SELECT id, phone_e164, destination_e164, provider, is_active
            FROM tracking_numbers WHERE campaign_id = $1 ORDER BY created_at
            """,
            campaign_id,
        )
    return ok(dict(row) | {"tracking_numbers": [dict(n) for n in numbers]})


@router.patch("/{campaign_id}")
async def update_campaign(
    campaign_id: UUID,
    payload: CampaignUpdate,
    user: CurrentUser = Depends(require_admin),
):
    fields = payload.model_dump(exclude_unset=True)
    if not fields:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "No fields to update")

    sets = build_set_clause(fields)
    async with tenant_tx(user.tenant_id) as conn:
        row = await conn.fetchrow(
            f"UPDATE campaigns SET {sets} WHERE id = $1 RETURNING *",
            campaign_id, *fields.values(),
        )
    if row is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Campaign not found")
    return ok(dict(row))


@router.post("/bulk-delete")
async def bulk_delete(payload: BulkDeleteRequest, user: CurrentUser = Depends(require_admin)):
    """Hard delete, cascading to leads/contacts/history. Skips a campaign with
    an active number instead -- release it first, or the next call fails
    "not in service" with no clear error."""
    deleted, blocked = [], []
    async with tenant_tx(user.tenant_id) as conn:
        for campaign_id in payload.ids:
            active = await conn.fetchval(
                "SELECT count(*) FROM tracking_numbers WHERE campaign_id = $1 AND is_active",
                campaign_id,
            )
            if active:
                blocked.append(campaign_id)
                continue
            row = await conn.fetchval(
                "DELETE FROM campaigns WHERE id = $1 RETURNING id", campaign_id
            )
            if row:
                deleted.append(row)
    return ok({
        "deleted": deleted,
        "blocked": blocked,
        "blocked_reason": "Has an active tracking number -- release it first." if blocked else None,
    })
