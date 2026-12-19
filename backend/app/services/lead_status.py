"""Every lead status change, from people and from the AI. A deleted user's events also lose their actor, so the AI note tells them apart."""

from uuid import UUID

import asyncpg

from app.models.statuses import BUILTIN_DEFAULTS, BUILTIN_STATUSES


def builtin_status(name: str) -> str | None:
    """The built-in status this name means, ignoring case, or None for a custom status."""
    lowered = name.strip().lower()
    return lowered if lowered in BUILTIN_STATUSES else None


async def status_colors(conn: asyncpg.Connection) -> dict[str, str]:
    """Every status colour this tenant sees, keyed by lowercase name: built-ins with their edits, then custom ones."""
    edited = {r["key"]: r["color"] for r in await conn.fetch("SELECT key, color FROM builtin_status_overrides")}
    colors = {key: edited.get(key, color) for key, (color, _hint) in BUILTIN_DEFAULTS.items()}
    colors.update({r["name"].lower(): r["color"] for r in await conn.fetch("SELECT name::text AS name, color FROM lead_statuses")})
    return colors


async def lock_lead(conn: asyncpg.Connection, lead_id: UUID | None) -> asyncpg.Record | None:
    """Lock the lead so concurrent status writers queue up. Returns its id and current status."""
    return await conn.fetchrow("SELECT id, status FROM leads WHERE id = $1 FOR UPDATE", lead_id)


async def write_status(
    conn: asyncpg.Connection,
    tenant_id: UUID,
    lead_id: UUID,
    previous: str,
    new_status: str,
    *,
    actor_id: UUID | None,
    note: str | None,
) -> asyncpg.Record:
    """Write the status and its history event in the caller's transaction, after lock_lead."""
    # The AI's note goes on the history event only; a person's note also shows on the lead.
    row = await conn.fetchrow(
        """
        UPDATE leads SET status = $2, status_note = $3,
                         status_updated_at = now(), status_updated_by = $4
        WHERE id = $1
        RETURNING id, status, status_note, status_updated_at
        """,
        lead_id, new_status, None if actor_id is None else note, actor_id,
    )
    await conn.execute(
        """
        INSERT INTO lead_status_events (tenant_id, lead_id, from_status,
                                        to_status, note, changed_by, changed_at)
        VALUES ($1,$2,$3,$4,$5,$6, clock_timestamp())
        """,
        tenant_id, lead_id, previous, new_status, note, actor_id,
    )
    return row
