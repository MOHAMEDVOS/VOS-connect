"""Campaign performance -- the reason the tracking numbers exist.

Rate definitions, stated once so the dashboard and any exported report agree:

* **response rate**  = homeowners who made contact / homeowners mailed.
  The denominator is `campaigns.mailed_count`, entered when the campaign is set
  up. Without it there is no rate, only a raw count.
* **qualified rate** = leads qualified / leads who made contact.

There is no conversion/close tracking here. That data lives outside this
system (the client's own CRM or pipeline), so a "converted" status would be a
field nobody keeps current -- worse than not having it.
"""

from uuid import UUID

from fastapi import APIRouter, Depends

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


def _with_rates(row) -> dict:
    d = dict(row) | {"id": str(row["id"])}
    leads, mailed = d["leads"], d["mailed_count"]
    d["response_rate"] = round(leads / mailed, 4) if mailed else None
    d["qualified_rate"] = round(d["qualified"] / leads, 4) if leads else None
    return d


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
    return ok(_with_rates(row) if row else None)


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
    d["response_rate"] = round(d["leads"] / d["mailed"], 4) if d["mailed"] else None
    d["qualified_rate"] = round(d["qualified"] / d["leads"], 4) if d["leads"] else None
    return ok(d)
