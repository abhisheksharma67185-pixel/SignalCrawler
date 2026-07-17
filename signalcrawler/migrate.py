from __future__ import annotations

import asyncio
from pathlib import Path

import asyncpg

from .config import get_settings


def asyncpg_url(url: str) -> str:
    return url.replace("postgresql+asyncpg://", "postgresql://", 1)


async def migrate(directory: str = "/migrations") -> list[str]:
    connection = await asyncpg.connect(asyncpg_url(get_settings().database_url))
    applied: list[str] = []
    try:
        await connection.execute("""
            CREATE TABLE IF NOT EXISTS schema_migrations (
                version text PRIMARY KEY,
                applied_at timestamptz NOT NULL DEFAULT now()
            )
        """)
        existing = {row["version"] for row in await connection.fetch("SELECT version FROM schema_migrations")}
        for path in sorted(Path(directory).glob("*.sql")):
            if path.name in existing:
                continue
            async with connection.transaction():
                await connection.execute(path.read_text())
                await connection.execute("INSERT INTO schema_migrations (version) VALUES ($1)", path.name)
            applied.append(path.name)
    finally:
        await connection.close()
    return applied


def main() -> None:
    asyncio.run(migrate())


if __name__ == "__main__":
    main()
