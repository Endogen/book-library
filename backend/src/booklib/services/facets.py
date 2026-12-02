"""Distinct values with counts (powers filter UIs and autocomplete)."""

from typing import Any

from sqlalchemy import ColumnElement, func, select, true
from sqlalchemy.ext.asyncio import AsyncSession

from booklib.models import Book
from booklib.schemas.facets import FacetCount, Facets

DEFAULT_LIMIT = 500


async def _array_facet(session: AsyncSession, column: Any, limit: int) -> list[FacetCount]:
    unnested = func.unnest(column).table_valued("value").render_derived()
    value = unnested.c.value
    statement = (
        select(value, func.count().label("count"))
        .select_from(Book)
        .join(unnested, true())
        .group_by(value)
        .order_by(func.count().desc(), value)
        .limit(limit)
    )
    return [
        FacetCount(value=row.value, count=row.count) for row in await session.execute(statement)
    ]


async def _scalar_facet(
    session: AsyncSession, column: ColumnElement, limit: int
) -> list[FacetCount]:
    statement = (
        select(column.label("value"), func.count().label("count"))
        .where(column.is_not(None))
        .group_by(column)
        .order_by(func.count().desc(), column)
        .limit(limit)
    )
    return [
        FacetCount(value=row.value, count=row.count) for row in await session.execute(statement)
    ]


async def get_facets(session: AsyncSession, limit: int = DEFAULT_LIMIT) -> Facets:
    return Facets(
        tags=await _array_facet(session, Book.tags, limit),
        categories=await _array_facet(session, Book.categories, limit),
        authors=await _array_facet(session, Book.authors, limit),
        languages=await _scalar_facet(session, Book.language, limit),
        publishers=await _scalar_facet(session, Book.publisher, limit),
    )
