"""Price history: service insert/list (fetchers live elsewhere) and its HTTP read side."""

import uuid
from datetime import UTC, datetime, timedelta
from decimal import Decimal

import httpx
from sqlalchemy.ext.asyncio import AsyncSession

from booklib.models.enums import Availability
from booklib.services import price_history
from tests.helpers import create_book

API = "/api/v1"


def days_ago(days: int) -> datetime:
    return datetime.now(UTC) - timedelta(days=days)


async def record(session: AsyncSession, book_id: str, price: str, age_days: int, **kw) -> None:
    await price_history.record_price(
        session,
        uuid.UUID(book_id),
        price=Decimal(price),
        currency=kw.get("currency", "EUR"),
        availability=kw.get("availability", Availability.in_stock),
        source=kw.get("source", "amazon"),
        checked_at=days_ago(age_days),
    )


async def test_empty_history(auth: httpx.AsyncClient) -> None:
    book = await create_book(auth, title="x")
    response = await auth.get(f"{API}/books/{book['id']}/price-history")
    assert response.status_code == 200
    assert response.json() == []


async def test_history_is_public_newest_first_with_json_numbers(
    auth: httpx.AsyncClient, anonymous: httpx.AsyncClient, session: AsyncSession
) -> None:
    book = await create_book(auth, title="x")
    await record(session, book["id"], "10.50", 10)
    await record(session, book["id"], "12.00", 1, availability=Availability.out_of_stock)
    await record(session, book["id"], "11.25", 5, source="abebooks")
    points = (await anonymous.get(f"{API}/books/{book['id']}/price-history")).json()
    assert [p["price"] for p in points] == [12.0, 11.25, 10.5]
    assert points[0]["availability"] == "out_of_stock"
    assert points[1]["source"] == "abebooks"
    assert points[0]["currency"] == "EUR"
    assert set(points[0]) == {"id", "price", "currency", "availability", "source", "checked_at"}


async def test_recording_the_latest_quote_updates_the_live_block(
    auth: httpx.AsyncClient, session: AsyncSession
) -> None:
    book = await create_book(auth, title="x")
    await price_history.record_price(
        session,
        uuid.UUID(book["id"]),
        price=Decimal("9.99"),
        currency="EUR",
        availability=Availability.in_stock,
        source="amazon",
        url="https://shop.example/x",
    )
    detail = (await auth.get(f"{API}/books/{book['id']}")).json()
    assert detail["live_price"] == 9.99
    assert detail["live_currency"] == "EUR"
    assert detail["live_availability"] == "in_stock"
    assert detail["live_source"] == "amazon"
    assert detail["live_url"] == "https://shop.example/x"
    assert detail["live_checked_at"]
    assert len(detail["price_history"]) == 1


async def test_recording_an_older_quote_keeps_the_newer_live_block(
    auth: httpx.AsyncClient, session: AsyncSession
) -> None:
    book = await create_book(auth, title="x")
    await record(session, book["id"], "20.00", 1)
    await record(session, book["id"], "5.00", 30)  # backfilled, older
    detail = (await auth.get(f"{API}/books/{book['id']}")).json()
    assert detail["live_price"] == 20.0
    assert len(detail["price_history"]) == 2


async def test_detail_shows_only_the_last_30_points(
    auth: httpx.AsyncClient, session: AsyncSession
) -> None:
    book = await create_book(auth, title="x")
    for age in range(35):
        await record(session, book["id"], f"{10 + age}.00", age)
    detail = (await auth.get(f"{API}/books/{book['id']}")).json()
    assert len(detail["price_history"]) == 30
    assert detail["price_history"][0]["price"] == 10.0  # newest
    full = (await auth.get(f"{API}/books/{book['id']}/price-history")).json()
    assert len(full) == 35
    limited = (
        await auth.get(f"{API}/books/{book['id']}/price-history", params={"limit": 3})
    ).json()
    assert len(limited) == 3


async def test_history_endpoint_404_for_unknown_book(client: httpx.AsyncClient) -> None:
    response = await client.get(f"{API}/books/{uuid.uuid4()}/price-history")
    assert response.status_code == 404


async def test_history_is_removed_with_the_book(
    auth: httpx.AsyncClient, session: AsyncSession
) -> None:
    book = await create_book(auth, title="x")
    await record(session, book["id"], "1.00", 1)
    assert (await auth.delete(f"{API}/books/{book['id']}")).status_code == 204
    assert await price_history.count_points(session) == 0
