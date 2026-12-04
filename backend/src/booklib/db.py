"""Async engine / session factory construction, and a typed DML helper."""

from typing import Any

from sqlalchemy import CursorResult, Executable
from sqlalchemy.ext.asyncio import (
    AsyncEngine,
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)


def make_engine(database_url: str) -> AsyncEngine:
    return create_async_engine(database_url, pool_pre_ping=True)


def make_session_factory(engine: AsyncEngine) -> async_sessionmaker[AsyncSession]:
    return async_sessionmaker(engine, expire_on_commit=False)


async def execute_dml(
    session: AsyncSession, statement: Executable, params: dict[str, Any] | None = None
) -> int:
    """Run an INSERT / UPDATE / DELETE and return how many rows it affected."""
    result = await session.execute(statement, params)
    assert isinstance(result, CursorResult)  # DML always yields a cursor result
    return result.rowcount
