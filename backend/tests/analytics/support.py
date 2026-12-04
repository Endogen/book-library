"""Helpers for analytics tests: tiny hand-computable datasets and query shortcuts."""

from datetime import UTC, date, datetime
from typing import Any

import httpx
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from booklib.schemas.analytics import FilterGroup, FilterRule
from tests.helpers import create_book

Q = "/api/v1/analytics/query"
D = chr(0x2013)  # en dash used in bucket labels


async def query(http: httpx.AsyncClient, **body: Any) -> dict[str, Any]:
    response = await http.post(Q, json=body)
    assert response.status_code == 200, response.text
    return response.json()


def rule_tuples(group: FilterGroup | None) -> list[tuple[str, str, object]]:
    """(field, op, value) of each rule of a flat filter group."""
    assert group is not None
    tuples: list[tuple[str, str, object]] = []
    for child in group.children:
        assert isinstance(child, FilterRule), child
        tuples.append((child.field, child.op, child.value))
    return tuples


def by(result: dict[str, Any], dim: str, measure: str) -> dict[Any, Any]:
    """rows -> {dimension value: measure value} for a one-dimension result."""
    return {row[dim]: row[measure] for row in result["rows"]}


async def set_dates(session: AsyncSession, book_id: str, **columns: Any) -> None:
    """Directly set date columns (created_at, buy_date, read_date, ...) bypassing the API."""
    assigns = ", ".join(f"{name} = :{name}" for name in columns)
    statement = text(f"UPDATE books SET {assigns} WHERE id = CAST(:id AS uuid)")
    await session.execute(statement, {**columns, "id": book_id})
    await session.commit()


def added(year: int, month: int, day_of_month: int = 15) -> datetime:
    return datetime(year, month, day_of_month, 12, 0, tzinfo=UTC)


def day(year: int, month: int, day_of_month: int) -> date:
    return date(year, month, day_of_month)


SMALL_LIBRARY: list[dict[str, Any]] = [
    {
        "title": "A1",
        "authors": ["X"],
        "tags": ["t1", "t2", "t3"],
        "categories": ["Fiction"],
        "page_count": 100,
        "rating": 4,
        "buy_price": 10,
        "read_status": "read",
        "language": "en",
        "publisher": "P1",
        "rarity": "common",
    },
    {
        "title": "A2",
        "authors": ["X", "Y"],
        "tags": ["t1"],
        "categories": ["Fiction", "Classic"],
        "page_count": 300,
        "rating": 5,
        "buy_price": 30,
        "read_status": "read",
        "language": "en",
        "publisher": "P1",
        "rarity": "rare",
    },
    {"title": "A3", "authors": ["Y"], "language": "de"},
    {
        "title": "A4",
        "tags": ["t2"],
        "categories": ["Fiction"],
        "page_count": 250,
        "rating": 3,
        "buy_price": 20,
        "language": "en",
        "publisher": "P2",
        "rarity": "common",
    },
]


async def small_library(http: httpx.AsyncClient) -> dict[str, dict[str, Any]]:
    """Four books chosen so that every aggregate can be verified by hand.

    title  authors  tags      categories        pages rating price status
    A1     X        t1 t2 t3  Fiction           100   4.0    10    read
    A2     X Y      t1        Fiction Classic   300   5.0    30    read
    A3     Y        -         -                 -     -      -     unread
    A4     -        t2        Fiction           250   3.0    20    unread
    """
    return {row["title"]: await create_book(http, **row) for row in SMALL_LIBRARY}
