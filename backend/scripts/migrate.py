"""Apply migrations/*.sql in filename order, each once and in its own transaction; re-running is a no-op."""
import asyncio, os, sys, pathlib

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import asyncpg
from app.config import assert_app_db_password_set, get_settings

MIGRATIONS = pathlib.Path(__file__).resolve().parent.parent / "migrations"


async def main() -> None:
    assert_app_db_password_set()   # before any role password is set from the environment
    conn = await asyncpg.connect(get_settings().database_url)
    try:
        await conn.execute(
            """
            CREATE TABLE IF NOT EXISTS schema_migrations (
                filename   text PRIMARY KEY,
                applied_at timestamptz NOT NULL DEFAULT now()
            )
            """
        )
        done = {r["filename"] for r in await conn.fetch("SELECT filename FROM schema_migrations")}

        for path in sorted(MIGRATIONS.glob("*.sql")):
            if path.name in done:
                print(f"  skip    {path.name}")
                continue
            print(f"  apply   {path.name}")
            async with conn.transaction():
                await conn.execute(path.read_text())
                await conn.execute(
                    "INSERT INTO schema_migrations (filename) VALUES ($1)", path.name
                )
        # migration 002 creates the role with a dev password; set the real one from the environment
        settings = get_settings()
        # ALTER ROLE takes no bind parameters; format() quotes them safely
        stmt = await conn.fetchval(
            "SELECT format('ALTER ROLE %I WITH PASSWORD %L', $1::text, $2::text)",
            settings.app_db_user, settings.app_db_password,
        )
        await conn.execute(stmt)
        print(f"app role {settings.app_db_user} password set from environment")
        print("migrations up to date")
    finally:
        await conn.close()


if __name__ == "__main__":
    asyncio.run(main())
