"""Response rate = leads / campaigns.mailed_count. Qualified rate = qualified / leads.
No conversion tracking -- that lives in the client's own CRM."""

from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, status

from app.db import tenant_tx
from app.services.auth_dep import CurrentUser, current_user
from app.services.responses import ok

router = APIRouter(prefix="/api/stats", tags=["stats"])

_CAMPAIGN_STATS = """
    SELECT c.id, c.name, c.list_name, c.mailed_at, c.mailed_count,
           count(DISTINCT l.id)                                     AS leads,
           count(DISTINCT l.id) FILTER (WHERE l.status = 'qualified') AS qualified,
           count(DISTINCT l.id) FILTER (WHERE l.status = 'lost')    AS lost,
           count(ct.id) FILTER (WHERE ct.kind = 'call')             AS calls,
           count(ct.id) FILTER (WHERE ct.kind = 'sms')              AS texts
    FROM campaigns c
    LEFT JOIN leads l    ON l.campaign_id = c.id
    LEFT JOIN contacts ct ON ct.lead_id = l.id
    {where}
    GROUP BY c.id
    ORDER BY c.mailed_at DESC NULLS LAST, c.created_at DESC
"""


def _rates(*, leads: int, qualified: int, mailed: int) -> dict:
    return {
        "response_rate": round(leads / mailed, 4) if mailed else None,
        "qualified_rate": round(qualified / leads, 4) if leads else None,
    }


def _with_rates(row) -> dict:
    d = dict(row)
    return d | _rates(leads=d["leads"], qualified=d["qualified"], mailed=d["mailed_count"])


@router.get("/campaigns")
async def campaign_stats(user: CurrentUser = Depends(current_user)):
    async with tenant_tx(user.tenant_id) as conn:
        rows = await conn.fetch(_CAMPAIGN_STATS.format(where=""))
    return ok([_with_rates(r) for r in rows])


@router.get("/campaigns/{campaign_id}")
async def one_campaign_stats(campaign_id: UUID, user: CurrentUser = Depends(current_user)):
    async with tenant_tx(user.tenant_id) as conn:
        row = await conn.fetchrow(
            _CAMPAIGN_STATS.format(where="WHERE c.id = $1"), campaign_id
        )
    if row is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Campaign not found")
    return ok(_with_rates(row))


@router.get("/summary")
async def summary(user: CurrentUser = Depends(current_user)):
    """Totals across every campaign, for the dashboard header."""
    async with tenant_tx(user.tenant_id) as conn:
        row = await conn.fetchrow(
            """
            SELECT
                (SELECT count(*) FROM campaigns)                          AS campaigns,
                (SELECT coalesce(sum(mailed_count), 0) FROM campaigns)    AS mailed,
                (SELECT count(*) FROM leads)                              AS leads,
                (SELECT count(*) FROM leads WHERE status = 'qualified')   AS qualified,
                (SELECT count(*) FROM contacts WHERE kind = 'call')       AS calls,
                (SELECT count(*) FROM contacts WHERE kind = 'sms')        AS texts
            """
        )
    d = dict(row)
    return ok(d | _rates(leads=d["leads"], qualified=d["qualified"], mailed=d["mailed"]))
