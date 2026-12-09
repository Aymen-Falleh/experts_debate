"""LangGraph checkpointer on Postgres: lets a crashed debate resume from its last finished node."""

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from langgraph.checkpoint.postgres.aio import AsyncPostgresSaver

from experts_shared.settings import get_settings


def _psycopg_url(url: str) -> str:
    return url.replace("postgresql+asyncpg://", "postgresql://")


@asynccontextmanager
async def postgres_checkpointer() -> AsyncIterator[AsyncPostgresSaver]:
    async with AsyncPostgresSaver.from_conn_string(
        _psycopg_url(get_settings().database_url)
    ) as saver:
        await saver.setup()  # idempotent: creates checkpoint tables if missing
        yield saver
