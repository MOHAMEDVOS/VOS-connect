"""KPIs: response = leads / mailed, interested = interested / leads, answer = answered / (answered + missed). Dates use the tenant's time zone."""

from datetime import date
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, status

from app.db import tenant_timezone, tenant_tx
from app.models.statuses import INTERESTED, NOT_INTERESTED
from app.services.auth_dep import CurrentUser, current_user
from app.services.filters import check_date_range
from app.services.responses import ok

router = APIRouter(prefix="/api/stats", tags=["stats"])

# $1 date_from, $2 date_to, $3 tenant timezone, $4 campaign id (NULL = no filter)
_DAY_START = "$1::date::timestamp AT TIME ZONE $3::text"
_DAY_AFTER_END = "($2::date + 1)::timestamp AT TIME ZONE $3::text"


def _in_range(column: str) -> str:
    return (
        f"($1::date IS NULL OR {column} >= {_DAY_START}) "
        f"AND ($2::date IS NULL OR {column} < {_DAY_AFTER_END})"
    )


_CONTACT_AGGREGATES = """
    count(*) FILTER (WHERE kind = 'call')                 AS calls,
    count(*) FILTER (WHERE kind = 'sms')                  AS texts,
    count(*) FILTER (WHERE kind = 'call' AND was_answered)      AS answered,
    count(*) FILTER (WHERE kind = 'call' AND NOT was_answered)  AS missed,
    round(avg(duration_seconds) FILTER (
        WHERE kind = 'call' AND was_answered AND duration_seconds IS NOT NULL
    ))::int                                               AS avg_call_seconds
"""

# separate subqueries: a joined row would drop a text from a lead first seen before the range
_CAMPAIGN_STATS = f"""
    SELECT c.id, c.name, c.list_name, c.mailed_at, c.mailed_count,
           coalesce(l.leads, 0)     AS leads,
           coalesce(l.interested, 0)     AS interested,
           coalesce(l.not_interested, 0) AS not_interested,
           coalesce(ct.calls, 0)    AS calls,
           coalesce(ct.texts, 0)    AS texts,
           coalesce(ct.answered, 0) AS answered,
           coalesce(ct.missed, 0)   AS missed,
           ct.avg_call_seconds,
           coalesce(bs.by_status, '{{}}'::jsonb) AS by_status
    FROM campaigns c
    LEFT JOIN (
        SELECT campaign_id,
               count(*)                                   AS leads,
               count(*) FILTER (WHERE status = '{INTERESTED}')     AS interested,
               count(*) FILTER (WHERE status = '{NOT_INTERESTED}') AS not_interested
        FROM leads
        WHERE {_in_range("first_contact_at")}
        GROUP BY campaign_id
    ) l ON l.campaign_id = c.id
    LEFT JOIN (
        SELECT campaign_id, jsonb_object_agg(status, n) AS by_status
        FROM (
            SELECT campaign_id, status, count(*) AS n
            FROM leads
            WHERE {_in_range("first_contact_at")}
            GROUP BY campaign_id, status
        ) s
        GROUP BY campaign_id
    ) bs ON bs.campaign_id = c.id
    LEFT JOIN (
        SELECT campaign_id, {_CONTACT_AGGREGATES}
        FROM contacts
        WHERE {_in_range("occurred_at")}
        GROUP BY campaign_id
    ) ct ON ct.campaign_id = c.id
    WHERE ($4::uuid IS NULL OR c.id = $4)
    ORDER BY c.mailed_at DESC NULLS LAST, c.created_at DESC
"""

def _with_rates(d: dict, mailed: int) -> dict:
    known = d["answered"] + d["missed"]
    return d | {
        "response_rate": round(d["leads"] / mailed, 4) if mailed else None,
        "interested_rate": round(d["interested"] / d["leads"], 4) if d["leads"] else None,
        "answer_rate": round(d["answered"] / known, 4) if known else None,
    }


@router.get("/campaigns")
async def campaign_stats(
    user: CurrentUser = Depends(current_user), rng: tuple = Depends(check_date_range)
):
    async with tenant_tx(user.tenant_id) as conn:
        rows = await conn.fetch(
            _CAMPAIGN_STATS, *rng, await tenant_timezone(conn, user.tenant_id), None
        )
    return ok([_with_rates(dict(r), r["mailed_count"]) for r in rows])


@router.get("/campaigns/{campaign_id}")
async def one_campaign_stats(
    campaign_id: UUID,
    user: CurrentUser = Depends(current_user),
    rng: tuple = Depends(check_date_range),
):
    async with tenant_tx(user.tenant_id) as conn:
        row = await conn.fetchrow(
            _CAMPAIGN_STATS, *rng, await tenant_timezone(conn, user.tenant_id), campaign_id
        )
    if row is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Campaign not found")
    return ok(_with_rates(dict(row), row["mailed_count"]))


@router.get("/summary")
async def summary(user: CurrentUser = Depends(current_user), rng: tuple = Depends(check_date_range)):
    """Totals across every campaign, for the dashboard header."""
    async with tenant_tx(user.tenant_id) as conn:
        row = await conn.fetchrow(
            f"""
            SELECT c.campaigns, c.mailed, l.leads, l.interested, ct.*
            FROM (SELECT count(*) AS campaigns, coalesce(sum(mailed_count), 0) AS mailed
                  FROM campaigns) c,
                 (SELECT count(*) AS leads,
                         count(*) FILTER (WHERE status = '{INTERESTED}') AS interested
                  FROM leads WHERE {_in_range("first_contact_at")}) l,
                 (SELECT {_CONTACT_AGGREGATES}
                  FROM contacts WHERE {_in_range("occurred_at")}) ct
            """,
            *rng, await tenant_timezone(conn, user.tenant_id),
        )
    return ok(_with_rates(dict(row), row["mailed"]))


_BUSIEST = f"""
    SELECT extract(hour   FROM occurred_at AT TIME ZONE $3::text)::int AS hour,
           extract(isodow FROM occurred_at AT TIME ZONE $3::text)::int AS dow,
           count(*) AS contacts
    FROM contacts
    WHERE ($4::uuid IS NULL OR campaign_id = $4) AND {_in_range("occurred_at")}
    GROUP BY 1, 2
"""


@router.get("/busiest")
async def busiest(
    user: CurrentUser = Depends(current_user),
    rng: tuple = Depends(check_date_range),
    campaign_id: UUID | None = None,
):
    """Contacts by hour (0-23) and weekday (1 = Monday) in the tenant's time zone, zeros included."""
    async with tenant_tx(user.tenant_id) as conn:
        tz = await tenant_timezone(conn, user.tenant_id)
        rows = await conn.fetch(_BUSIEST, *rng, tz, campaign_id)
    hours = [{"hour": h, "contacts": 0} for h in range(24)]
    weekdays = [{"dow": d, "contacts": 0} for d in range(1, 8)]
    for r in rows:
        hours[r["hour"]]["contacts"] += r["contacts"]
        weekdays[r["dow"] - 1]["contacts"] += r["contacts"]
    return ok({"timezone": tz, "hours": hours, "weekdays": weekdays})
