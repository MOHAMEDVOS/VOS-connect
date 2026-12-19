from __future__ import annotations

import contextlib
import json
from collections.abc import AsyncIterator
from uuid import UUID

import asyncpg

from app.config import get_settings

_pool: asyncpg.Pool | None = None


async def _use_python_json(conn: asyncpg.Connection) -> None:
    """jsonb columns read and write as Python values instead of JSON text."""
    await conn.set_type_codec("jsonb", encoder=json.dumps, decoder=json.loads, schema="pg_catalog")


async def init_pool() -> asyncpg.Pool:
    global _pool
    if _pool is None:
        _pool = await asyncpg.create_pool(
            get_settings().app_database_url,
            min_size=2,
            max_size=10,
            command_timeout=30,
            init=_use_python_json,
        )
    return _pool


async def assert_isolation_enforced() -> None:
    """Refuse to start if RLS isn't enforced -- a misconfigured deploy fails silently otherwise."""
    async with get_pool().acquire() as conn:
        visible = await conn.fetchval("SELECT count(*) FROM leads")
        is_super = await conn.fetchval(
            "SELECT rolsuper OR rolbypassrls FROM pg_roles WHERE rolname = current_user"
        )
    if is_super:
        raise RuntimeError(
            f"Refusing to start: connected as '{get_settings().app_db_user}', which "
            "bypasses row-level security. Tenant isolation would not be enforced. "
            "Connect as an unprivileged role (see migration 002)."
        )
    if visible:
        raise RuntimeError(
            f"Refusing to start: {visible} rows visible with no tenant scope set. "
            "Row-level security is not enforced on this connection."
        )


async def close_pool() -> None:
    global _pool
    if _pool is not None:
        await _pool.close()
        _pool = None


def get_pool() -> asyncpg.Pool:
    if _pool is None:
        raise RuntimeError("Database pool not initialised")
    return _pool


async def set_tenant(conn: asyncpg.Connection, tenant_id: UUID) -> None:
    """Scope this transaction to one tenant (SET LOCAL, so it cannot leak)."""
    await conn.execute("SELECT set_config('app.tenant_id', $1, true)", str(tenant_id))


@contextlib.asynccontextmanager
async def tenant_tx(tenant_id: UUID) -> AsyncIterator[asyncpg.Connection]:
    """Transaction fenced to one tenant -- SET LOCAL so scope can't leak to the next request."""
    async with get_pool().acquire() as conn:
        async with conn.transaction():
            await set_tenant(conn, tenant_id)
            yield conn


async def tenant_timezone(conn: asyncpg.Connection, tenant_id: UUID) -> str:
    """IANA zone the tenant's charts and date ranges are drawn in (tenants.timezone)."""
    return await conn.fetchval("SELECT timezone FROM tenants WHERE id = $1", tenant_id)


@contextlib.asynccontextmanager
async def unscoped_tx() -> AsyncIterator[asyncpg.Connection]:
    """No tenant scope, for login and webhook lookups. RLS still applies."""
    async with get_pool().acquire() as conn:
        async with conn.transaction():
            yield conn


async def fetch_page(tenant_id: UUID, head: str, filters, tail: str, limit: int, offset: int = 0):
    """head, the filters' WHERE clause, then tail (GROUP BY / ORDER BY), paged with LIMIT and OFFSET."""
    clause, args = filters.sql()
    args += [limit, offset]
    sql = f"{head} {clause} {tail} LIMIT ${len(args) - 1} OFFSET ${len(args)}"
    async with tenant_tx(tenant_id) as conn:
        return await conn.fetch(sql, *args)


def build_set_clause(fields: dict) -> str:
    """'col1 = $2, col2 = $3' for an UPDATE whose WHERE id uses $1; keys come from Pydantic models, so no allowlist."""
    return ", ".join(f"{k} = ${i + 2}" for i, k in enumerate(fields))
