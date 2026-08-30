from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, status

from app.db import tenant_tx
from app.models.schemas import BulkDeleteRequest, CampaignCreate, CampaignUpdate, TrackingNumberCreate
from app.services.auth_dep import CurrentUser, current_user, require_admin
from app.services.phone import to_e164
from app.services.responses import ok

router = APIRouter(prefix="/api/campaigns", tags=["campaigns"])


@router.get("")
async def list_campaigns(user: CurrentUser = Depends(current_user)):
    async with tenant_tx(user.tenant_id) as conn:
        rows = await conn.fetch(
            """
            SELECT c.id, c.name, c.list_name, c.mailed_at, c.mailed_count,
                   c.notes, c.created_at,
                   count(DISTINCT l.id)                                  AS lead_count,
                   count(DISTINCT l.id) FILTER (
                       WHERE l.status = 'qualified')                     AS qualified_count
            FROM campaigns c
            LEFT JOIN leads l ON l.campaign_id = c.id
            GROUP BY c.id
            ORDER BY c.created_at DESC
            """
        )
    return ok([dict(r) | {"id": str(r["id"])} for r in rows])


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
    return ok(dict(row) | {"id": str(row["id"])})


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
    return ok(
        dict(row)
        | {
            "id": str(row["id"]),
            "tenant_id": str(row["tenant_id"]),
            "tracking_numbers": [dict(n) | {"id": str(n["id"])} for n in numbers],
        }
    )


@router.patch("/{campaign_id}")
async def update_campaign(
    campaign_id: UUID,
    payload: CampaignUpdate,
    user: CurrentUser = Depends(require_admin),
):
    fields = payload.model_dump(exclude_unset=True)
    if not fields:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "No fields to update")

    sets = ", ".join(f"{k} = ${i + 2}" for i, k in enumerate(fields))
    async with tenant_tx(user.tenant_id) as conn:
        row = await conn.fetchrow(
            f"UPDATE campaigns SET {sets} WHERE id = $1 RETURNING *",
            campaign_id, *fields.values(),
        )
    if row is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Campaign not found")
    return ok(dict(row) | {"id": str(row["id"]), "tenant_id": str(row["tenant_id"])})


@router.post("/{campaign_id}/numbers", status_code=status.HTTP_201_CREATED)
async def attach_number(
    campaign_id: UUID,
    payload: TrackingNumberCreate,
    user: CurrentUser = Depends(require_admin),
):
    phone = to_e164(payload.phone_e164)
    destination = to_e164(payload.destination_e164)
    if not phone or not destination:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Invalid phone number")

    async with tenant_tx(user.tenant_id) as conn:
        if not await conn.fetchval("SELECT 1 FROM campaigns WHERE id = $1", campaign_id):
            raise HTTPException(status.HTTP_404_NOT_FOUND, "Campaign not found")
        try:
            row = await conn.fetchrow(
                """
                INSERT INTO tracking_numbers (tenant_id, campaign_id, phone_e164,
                                              destination_e164, provider, provider_number_id)
                VALUES ($1,$2,$3,$4,$5,$6)
                RETURNING id, phone_e164, destination_e164, provider, is_active
                """,
                user.tenant_id, campaign_id, phone, destination,
                payload.provider, payload.provider_number_id,
            )
        except Exception as exc:  # unique violation on phone_e164
            if "tracking_numbers_phone_e164_key" in str(exc):
                raise HTTPException(
                    status.HTTP_409_CONFLICT, "That number is already in use"
                ) from exc
            raise
    return ok(dict(row) | {"id": str(row["id"])})


@router.post("/bulk-delete")
async def bulk_delete(payload: BulkDeleteRequest, user: CurrentUser = Depends(require_admin)):
    """Hard delete. Cascades to that campaign's leads, contacts, and status
    history -- this is permanent.

    A campaign with an active tracking number attached is skipped rather than
    deleted: that number is a real, paid Twilio resource still routing live
    calls, and orphaning it silently (campaign_id -> NULL) would make the next
    inbound call fail with "not in service" instead of a clear error here.
    Release the number first (Settings -> Tracking numbers), then delete.
    """
    deleted, blocked = [], []
    async with tenant_tx(user.tenant_id) as conn:
        for campaign_id in payload.ids:
            active = await conn.fetchval(
                "SELECT count(*) FROM tracking_numbers WHERE campaign_id = $1 AND is_active",
                campaign_id,
            )
            if active:
                blocked.append(str(campaign_id))
                continue
            row = await conn.fetchval(
                "DELETE FROM campaigns WHERE id = $1 RETURNING id", campaign_id
            )
            if row:
                deleted.append(str(row))
    return ok({
        "deleted": deleted,
        "blocked": blocked,
        "blocked_reason": "Has an active tracking number -- release it first." if blocked else None,
    })
