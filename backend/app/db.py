from __future__ import annotations

import contextlib
from collections.abc import AsyncIterator
from uuid import UUID

import asyncpg

from app.config import get_settings

_pool: asyncpg.Pool | None = None


async def init_pool() -> asyncpg.Pool:
    global _pool
    if _pool is None:
        _pool = await asyncpg.create_pool(
            get_settings().app_database_url,
            min_size=2,
            max_size=10,
            command_timeout=30,
        )
    return _pool


async def assert_isolation_enforced() -> None:
    """Refuse to start if row-level security is not actually protecting us.

    A misconfigured deploy -- connecting as the table owner, or migration 002
    never applied -- disables tenant isolation *silently*: no error, queries just
    quietly return everyone's rows. So we check it rather than assume it. With no
    app.tenant_id set, a tenant table must return zero rows.
    """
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


@contextlib.asynccontextmanager
async def tenant_tx(tenant_id: UUID) -> AsyncIterator[asyncpg.Connection]:
    """Open a transaction fenced to one tenant.

    Everything the caller runs inside is filtered by the row-level policies in
    migration 001. SET LOCAL means the setting dies with the transaction, so a
    connection returned to the pool can never carry one tenant's scope into the
    next request.
    """
    async with get_pool().acquire() as conn:
        async with conn.transaction():
            await conn.execute("SELECT set_config('app.tenant_id', $1, true)", str(tenant_id))
            yield conn


@contextlib.asynccontextmanager
async def unscoped_tx() -> AsyncIterator[asyncpg.Connection]:
    """Transaction with no tenant scope, for login and webhook resolution.

    RLS still applies -- queries here see nothing in tenant tables until the
    caller sets a scope. Use only for the `tenants` table and for the
    SECURITY DEFINER resolver.
    """
    async with get_pool().acquire() as conn:
        async with conn.transaction():
            yield conn
