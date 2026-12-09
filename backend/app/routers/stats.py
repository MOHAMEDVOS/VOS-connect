"""Response rate = leads / campaigns.mailed_count. Qualified rate = qualified / leads.
No conversion tracking -- that lives in the client's own CRM.

Every endpoint takes an optional date_from / date_to (inclusive). With a range:
  * contacts (calls, texts) count when they happened in the range;
  * leads count when their FIRST contact was in the range;
  * mailed_count never changes, so response rate = "homeowners who first got in
    touch in the range" / "everyone mailed" and reads lower than the all-time rate.
Days, weeks and hours are the tenant's own (tenants.timezone), never UTC.

Answer rate = answered / (answered + missed) calls. A call whose was_answered is
NULL is unknown and counts in neither. Average call length covers answered calls
only: a missed call is 0 seconds and would drag the average down.
"""

from datetime import date
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, status

from app.db import tenant_timezone, tenant_tx
from app.services.auth_dep import CurrentUser, current_user
from app.services.responses import ok

router = APIRouter(prefix="/api/stats", tags=["stats"])

# $1 = date_from, $2 = date_to, $3 = tenant timezone, $4 = campaign id. Every
# query below binds the same parameters (NULL = no limit); the summary has no $4.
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

# Leads and contacts are counted in separate subqueries: joined together, a text
# sent in the range by someone who first called before it would be dropped.
_CAMPAIGN_STATS = f"""
    SELECT c.id, c.name, c.list_name, c.mailed_at, c.mailed_count,
           coalesce(l.leads, 0)     AS leads,
           coalesce(l.qualified, 0) AS qualified,
           coalesce(l.lost, 0)      AS lost,
           coalesce(ct.calls, 0)    AS calls,
           coalesce(ct.texts, 0)    AS texts,
           coalesce(ct.answered, 0) AS answered,
           coalesce(ct.missed, 0)   AS missed,
           ct.avg_call_seconds
    FROM campaigns c
    LEFT JOIN (
        SELECT campaign_id,
               count(*)                                   AS leads,
               count(*) FILTER (WHERE status = 'qualified') AS qualified,
               count(*) FILTER (WHERE status = 'lost')    AS lost
        FROM leads
        WHERE {_in_range("first_contact_at")}
        GROUP BY campaign_id
    ) l ON l.campaign_id = c.id
    LEFT JOIN (
        SELECT campaign_id, {_CONTACT_AGGREGATES}
        FROM contacts
        WHERE {_in_range("occurred_at")}
        GROUP BY campaign_id
    ) ct ON ct.campaign_id = c.id
    WHERE ($4::uuid IS NULL OR c.id = $4)
    ORDER BY c.mailed_at DESC NULLS LAST, c.created_at DESC
"""

# Longest span returned for "all time", so a years-old tenant doesn't produce a
# thousand-bar chart. An explicit range is never trimmed.
_MAX_DAILY_DAYS = 730

_DAILY = f"""
    WITH bounds AS (
        SELECT coalesce($2::date, (now() AT TIME ZONE $3::text)::date) AS last_day,
               $1::date AS first_day
    ), span AS (
        SELECT greatest(
                   coalesce(first_day, (SELECT min(occurred_at AT TIME ZONE $3::text)::date
                                        FROM contacts WHERE $4::uuid IS NULL OR campaign_id = $4)),
                   CASE WHEN first_day IS NULL THEN last_day - {_MAX_DAILY_DAYS} END
               ) AS first_day, last_day
        FROM bounds
    )
    SELECT d::date AS day,
           count(ct.id) FILTER (WHERE ct.kind = 'call') AS calls,
           count(ct.id) FILTER (WHERE ct.kind = 'sms')  AS texts
    FROM span, generate_series(span.first_day::timestamp, span.last_day::timestamp,
                               interval '1 day') d
    LEFT JOIN contacts ct
           ON (ct.occurred_at AT TIME ZONE $3::text)::date = d::date
          AND ($4::uuid IS NULL OR ct.campaign_id = $4)
    GROUP BY d ORDER BY d
"""


def _date_range(date_from: date | None = None, date_to: date | None = None) -> tuple:
    if date_from and date_to and date_from > date_to:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "From date is after To date")
    return date_from, date_to


def _rates(*, leads: int, qualified: int, mailed: int) -> dict:
    return {
        "response_rate": round(leads / mailed, 4) if mailed else None,
        "qualified_rate": round(qualified / leads, 4) if leads else None,
    }


def _answer_rate(d: dict) -> dict:
    known = d["answered"] + d["missed"]
    return {"answer_rate": round(d["answered"] / known, 4) if known else None}


def _with_rates(row) -> dict:
    d = dict(row)
    return (
        d
        | _rates(leads=d["leads"], qualified=d["qualified"], mailed=d["mailed_count"])
        | _answer_rate(d)
    )


@router.get("/campaigns")
async def campaign_stats(
    user: CurrentUser = Depends(current_user), rng: tuple = Depends(_date_range)
):
    async with tenant_tx(user.tenant_id) as conn:
        rows = await conn.fetch(
            _CAMPAIGN_STATS, *rng, await tenant_timezone(conn, user.tenant_id), None
        )
    return ok([_with_rates(r) for r in rows])


@router.get("/campaigns/{campaign_id}")
async def one_campaign_stats(
    campaign_id: UUID,
    user: CurrentUser = Depends(current_user),
    rng: tuple = Depends(_date_range),
):
    async with tenant_tx(user.tenant_id) as conn:
        row = await conn.fetchrow(
            _CAMPAIGN_STATS, *rng, await tenant_timezone(conn, user.tenant_id), campaign_id
        )
    if row is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Campaign not found")
    return ok(_with_rates(row))


@router.get("/summary")
async def summary(user: CurrentUser = Depends(current_user), rng: tuple = Depends(_date_range)):
    """Totals across every campaign, for the dashboard header."""
    async with tenant_tx(user.tenant_id) as conn:
        row = await conn.fetchrow(
            f"""
            SELECT c.campaigns, c.mailed, l.leads, l.qualified, ct.*
            FROM (SELECT count(*) AS campaigns, coalesce(sum(mailed_count), 0) AS mailed
                  FROM campaigns) c,
                 (SELECT count(*) AS leads,
                         count(*) FILTER (WHERE status = 'qualified') AS qualified
                  FROM leads WHERE {_in_range("first_contact_at")}) l,
                 (SELECT {_CONTACT_AGGREGATES}
                  FROM contacts WHERE {_in_range("occurred_at")}) ct
            """,
            *rng, await tenant_timezone(conn, user.tenant_id),
        )
    d = dict(row)
    return ok(
        d
        | _rates(leads=d["leads"], qualified=d["qualified"], mailed=d["mailed"])
        | _answer_rate(d)
    )


@router.get("/daily")
async def daily(
    user: CurrentUser = Depends(current_user),
    rng: tuple = Depends(_date_range),
    campaign_id: UUID | None = None,
):
    """Calls and texts per day, one row for every day in the range (zeros included)."""
    async with tenant_tx(user.tenant_id) as conn:
        rows = await conn.fetch(
            _DAILY, *rng, await tenant_timezone(conn, user.tenant_id), campaign_id
        )
    return ok([dict(r) for r in rows])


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
    rng: tuple = Depends(_date_range),
    campaign_id: UUID | None = None,
):
    """Contacts (calls + texts) by hour of day (0-23) and weekday (1 = Monday .. 7 = Sunday),
    in the tenant's time zone. Every hour and weekday is present, zeros included."""
    async with tenant_tx(user.tenant_id) as conn:
        tz = await tenant_timezone(conn, user.tenant_id)
        rows = await conn.fetch(_BUSIEST, *rng, tz, campaign_id)
    hours = [{"hour": h, "contacts": 0} for h in range(24)]
    weekdays = [{"dow": d, "contacts": 0} for d in range(1, 8)]
    for r in rows:
        hours[r["hour"]]["contacts"] += r["contacts"]
        weekdays[r["dow"] - 1]["contacts"] += r["contacts"]
    return ok({"timezone": tz, "hours": hours, "weekdays": weekdays})
