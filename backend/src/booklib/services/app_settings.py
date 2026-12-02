"""Key/value access to the ``app_settings`` table."""

from typing import Any

from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from booklib.models import AppSetting


async def get_value(session: AsyncSession, key: str, default: Any = None) -> Any:
    row = await session.get(AppSetting, key)
    return default if row is None else row.value


async def get_values(session: AsyncSession, keys: list[str]) -> dict[str, Any]:
    rows = await session.execute(select(AppSetting).where(AppSetting.key.in_(keys)))
    return {row.key: row.value for row in rows.scalars()}


async def set_value(session: AsyncSession, key: str, value: Any, *, commit: bool = True) -> None:
    statement = insert(AppSetting).values(key=key, value=value)
    statement = statement.on_conflict_do_update(index_elements=["key"], set_={"value": value})
    await session.execute(statement)
    if commit:
        await session.commit()
