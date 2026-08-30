"""Turning a carrier webhook into a tracked lead.

One entry point, `record_contact`, used by every provider. The provider-specific
routers do nothing but translate their payload into these arguments.

Two properties matter here and are worth stating plainly:

* **Idempotent.** Carriers retry webhooks, and a single call produces several
  callbacks (answered, completed, recording ready). Everything upserts on
  (provider, provider_event_id), so replays update one row instead of inflating
  the lead counts the whole product exists to measure.
* **Attribution before routing.** The lead is written before the caller is
  forwarded. If the client's line is busy or the homeowner hangs up, we still
  captured the interest -- which is the entire point of the tracking number.
"""

import logging
from dataclasses import dataclass
from datetime import datetime
from uuid import UUID

import asyncpg

from app.db import tenant_tx, unscoped_tx

log = logging.getLogger(__name__)


class UnknownTrackingNumber(Exception):
    """The dialled number is not one of ours, or has been deactivated."""


@dataclass(frozen=True)
class TrackingTarget:
    tracking_number_id: UUID
    tenant_id: UUID
    campaign_id: UUID | None
    destination_e164: str
    provider: str
    whisper_message: str | None = None
    record_calls: bool = True
    forward_sms: bool = True


async def resolve_target(tracking_e164: str) -> TrackingTarget:
    async with unscoped_tx() as conn:
        row = await conn.fetchrow(
            "SELECT * FROM resolve_tracking_number($1)", tracking_e164
        )
    if row is None:
        raise UnknownTrackingNumber(tracking_e164)
    return TrackingTarget(
        tracking_number_id=row["tracking_number_id"],
        tenant_id=row["tenant_id"],
        campaign_id=row["campaign_id"],
        destination_e164=row["destination_e164"],
        provider=row["provider"],
        whisper_message=row["whisper_message"],
        record_calls=row["record_calls"],
        forward_sms=row["forward_sms"],
    )


async def record_contact(
    *,
    target: TrackingTarget,
    homeowner_e164: str,
    kind: str,
    direction: str,
    occurred_at: datetime,
    provider_event_id: str,
    provider: str,
    body: str | None = None,
    duration_seconds: int | None = None,
    recording_url: str | None = None,
    was_answered: bool | None = None,
    raw: str | None = None,
) -> dict:
    """Upsert the lead and the individual call/text. Returns ids for logging."""
    if target.campaign_id is None:
        # A number with no campaign can still forward, but it cannot be
        # attributed -- that is a setup mistake worth surfacing loudly.
        raise UnknownTrackingNumber(
            f"tracking number {target.tracking_number_id} has no campaign attached"
        )

    async with tenant_tx(target.tenant_id) as conn:
        lead_id = await _upsert_lead(
            conn, target.tenant_id, target.campaign_id, homeowner_e164, occurred_at
        )

        contact_id = await conn.fetchval(
            """
            INSERT INTO contacts (
                tenant_id, lead_id, campaign_id, tracking_number_id,
                kind, direction, occurred_at,
                duration_seconds, recording_url, was_answered, body,
                provider, provider_event_id, raw
            )
            VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14::jsonb)
            ON CONFLICT (provider, provider_event_id) DO UPDATE SET
                -- Later callbacks fill in detail; never null out what we have.
                duration_seconds = COALESCE(EXCLUDED.duration_seconds,
                                            contacts.duration_seconds),
                recording_url    = COALESCE(EXCLUDED.recording_url,
                                            contacts.recording_url),
                was_answered     = COALESCE(EXCLUDED.was_answered,
                                            contacts.was_answered),
                body             = COALESCE(EXCLUDED.body, contacts.body),
                raw              = COALESCE(EXCLUDED.raw, contacts.raw)
            RETURNING id
            """,
            target.tenant_id, lead_id, target.campaign_id, target.tracking_number_id,
            kind, direction, occurred_at,
            duration_seconds, recording_url, was_answered, body,
            provider, provider_event_id, raw,
        )

    return {"lead_id": str(lead_id), "contact_id": str(contact_id)}


async def _upsert_lead(
    conn: asyncpg.Connection,
    tenant_id: UUID,
    campaign_id: UUID,
    phone_e164: str,
    occurred_at: datetime,
) -> UUID:
    """One row per homeowner per campaign.

    first_contact_at is pinned to the earliest event seen, so an out-of-order
    webhook cannot make a lead look newer than it is.
    """
    return await conn.fetchval(
        """
        INSERT INTO leads (tenant_id, campaign_id, phone_e164,
                           first_contact_at, last_contact_at)
        VALUES ($1, $2, $3, $4, $4)
        ON CONFLICT (campaign_id, phone_e164) DO UPDATE SET
            first_contact_at = LEAST(leads.first_contact_at, EXCLUDED.first_contact_at),
            last_contact_at  = GREATEST(leads.last_contact_at, EXCLUDED.last_contact_at)
        RETURNING id
        """,
        tenant_id, campaign_id, phone_e164, occurred_at,
    )


async def attach_recording(
    *,
    provider: str,
    provider_event_id: str,
    recording_url: str,
    duration_seconds: int | None = None,
) -> bool:
    """Attach a recording to a call already on record.

    Recording callbacks identify the call but carry no To/From, so there is no
    tracking number to resolve a tenant from. We update by the provider's own
    event id and let the existing row supply the tenant.
    """
    async with unscoped_tx() as conn:
        updated = await conn.fetchval(
            "SELECT attach_call_recording($1, $2, $3, $4)",
            provider, provider_event_id, recording_url, duration_seconds,
        )
    if updated is None:
        # Recording arrived before the call row, or for a call we never logged.
        log.warning("recording for unknown %s call %s", provider, provider_event_id)
    return updated is not None


async def whisper_for_number(number_id: str) -> str | None:
    """The message to play to the client when they answer this number."""
    from uuid import UUID

    try:
        parsed = UUID(number_id)
    except (ValueError, AttributeError):
        return None
    async with unscoped_tx() as conn:
        return await conn.fetchval("SELECT whisper_for_number($1)", parsed)
