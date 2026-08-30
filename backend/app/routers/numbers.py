"""Tracking number management -- the setup flow.

Search a number, pick a destination, set call options, activate. Buying here
also configures the number's webhooks, so nothing has to be pasted into the
Twilio console afterward.
"""

from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, status

from app.db import tenant_tx
from app.models.schemas import NumberUpdate, PurchaseNumberRequest
from app.services import twilio_client
from app.services.auth_dep import CurrentUser, current_user, require_admin
from app.services.phone import to_e164
from app.services.responses import ok

router = APIRouter(prefix="/api/numbers", tags=["numbers"])


@router.get("")
async def list_numbers(user: CurrentUser = Depends(current_user)):
    async with tenant_tx(user.tenant_id) as conn:
        rows = await conn.fetch(
            """
            SELECT n.id, n.name, n.phone_e164, n.destination_e164, n.provider,
                   n.provider_number_id, n.is_active, n.whisper_message,
                   n.record_calls, n.forward_sms, n.campaign_id, n.created_at,
                   c.name AS campaign_name,
                   count(ct.id) AS contact_count
            FROM tracking_numbers n
            LEFT JOIN campaigns c  ON c.id = n.campaign_id
            LEFT JOIN contacts ct  ON ct.tracking_number_id = n.id
            GROUP BY n.id, c.name
            ORDER BY n.created_at DESC
            """
        )
    return ok([
        dict(r)
        | {"id": str(r["id"]), "campaign_id": str(r["campaign_id"]) if r["campaign_id"] else None}
        for r in rows
    ])


@router.get("/available")
async def search_available(
    area_code: str | None = Query(default=None, min_length=3, max_length=3),
    contains: str | None = Query(default=None, max_length=10),
    _: CurrentUser = Depends(require_admin),
):
    """Numbers you could buy right now. Voice + SMS capable only."""
    try:
        return ok(await twilio_client.search_available_numbers(
            area_code=area_code, contains=contains
        ))
    except twilio_client.TwilioNotConfigured as exc:
        raise HTTPException(status.HTTP_409_CONFLICT, str(exc)) from exc
    except twilio_client.TwilioError as exc:
        raise HTTPException(status.HTTP_502_BAD_GATEWAY, str(exc)) from exc


@router.post("/purchase", status_code=status.HTTP_201_CREATED)
async def purchase(
    payload: PurchaseNumberRequest, user: CurrentUser = Depends(require_admin)
):
    """Buy a number from Twilio and attach it to a campaign.

    Twilio is charged first, then we record it. If the insert failed after a
    successful purchase we would be paying for a number we do not know about,
    so a failure here releases it back rather than leaking the rental.
    """
    phone = to_e164(payload.phone_e164)
    destination = to_e164(payload.destination_e164)
    if not phone or not destination:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Invalid phone number")

    async with tenant_tx(user.tenant_id) as conn:
        campaign = await conn.fetchrow(
            "SELECT id, name FROM campaigns WHERE id = $1", payload.campaign_id
        )
    if campaign is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Campaign not found")

    label = payload.name or f"{campaign['name']} tracking"
    try:
        provider_number_id, already_owned = await twilio_client.buy_number(
            phone_e164=phone, label=label
        )
    except twilio_client.TwilioNotConfigured as exc:
        raise HTTPException(status.HTTP_409_CONFLICT, str(exc)) from exc
    except twilio_client.TwilioError as exc:
        raise HTTPException(status.HTTP_502_BAD_GATEWAY, str(exc)) from exc

    try:
        async with tenant_tx(user.tenant_id) as conn:
            row = await conn.fetchrow(
                """
                INSERT INTO tracking_numbers (
                    tenant_id, campaign_id, name, phone_e164, destination_e164,
                    provider, provider_number_id, whisper_message, record_calls, forward_sms
                )
                VALUES ($1,$2,$3,$4,$5,'twilio',$6,$7,$8,$9)
                RETURNING id, name, phone_e164, destination_e164, provider,
                          is_active, whisper_message, record_calls, forward_sms
                """,
                user.tenant_id, payload.campaign_id, label, phone, destination,
                provider_number_id, payload.whisper_message,
                payload.record_calls, payload.forward_sms,
            )
    except Exception:
        # Only give the number back if this call actually bought it -- a
        # pre-existing number (trial free number, one bought outside this
        # app) should stay in the account even if the local insert fails.
        if not already_owned:
            await twilio_client.release_number(provider_number_id)
        raise

    return ok(dict(row) | {"id": str(row["id"])})


@router.patch("/{number_id}")
async def update_number(
    number_id: UUID, payload: NumberUpdate, user: CurrentUser = Depends(require_admin)
):
    fields = payload.model_dump(exclude_unset=True)
    if "destination_e164" in fields:
        dest = to_e164(fields["destination_e164"])
        if not dest:
            raise HTTPException(status.HTTP_400_BAD_REQUEST, "Invalid destination number")
        fields["destination_e164"] = dest
    if not fields:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "No fields to update")

    sets = ", ".join(f"{k} = ${i + 2}" for i, k in enumerate(fields))
    async with tenant_tx(user.tenant_id) as conn:
        row = await conn.fetchrow(
            f"""UPDATE tracking_numbers SET {sets} WHERE id = $1
                RETURNING id, name, phone_e164, destination_e164, is_active,
                          whisper_message, record_calls, forward_sms, campaign_id""",
            number_id, *fields.values(),
        )
    if row is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Number not found")
    return ok(
        dict(row)
        | {"id": str(row["id"]),
           "campaign_id": str(row["campaign_id"]) if row["campaign_id"] else None}
    )


@router.delete("/{number_id}")
async def release(number_id: UUID, user: CurrentUser = Depends(require_admin)):
    """Release a number back to Twilio and mark it inactive.

    The row is kept, not deleted -- leads already attributed to it would lose
    their history otherwise.
    """
    async with tenant_tx(user.tenant_id) as conn:
        row = await conn.fetchrow(
            "SELECT provider, provider_number_id FROM tracking_numbers WHERE id = $1",
            number_id,
        )
        if row is None:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "Number not found")

        if row["provider"] == "twilio" and row["provider_number_id"]:
            try:
                await twilio_client.release_number(row["provider_number_id"])
            except twilio_client.TwilioNotConfigured:
                pass  # nothing to release against; still deactivate locally
            except twilio_client.TwilioError as exc:
                raise HTTPException(status.HTTP_502_BAD_GATEWAY, str(exc)) from exc

        await conn.execute(
            "UPDATE tracking_numbers SET is_active = false WHERE id = $1", number_id
        )
    return ok({"id": str(number_id), "is_active": False})
