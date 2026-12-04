"""GET /analytics/insights: gathered via the engine, ranked, each with a working drill filter."""

from datetime import date, timedelta
from typing import Any

import httpx
import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from booklib.schemas.analytics import FilterGroup, FilterRule, HealthCheck
from booklib.services.analytics import insights
from booklib.services.viewer import VISITOR
from tests.analytics.support import set_dates, small_library
from tests.helpers import create_book

INSIGHTS = "/api/v1/analytics/insights"
BOOKS = "/api/v1/analytics/books"


async def feed(http: httpx.AsyncClient, **params: Any) -> dict[str, Any]:
    response = await http.get(INSIGHTS, params=params)
    assert response.status_code == 200, response.text
    return response.json()


async def drilled(http: httpx.AsyncClient, insight: dict[str, Any]) -> list[str]:
    response = await http.post(BOOKS, json={"filter": insight["filter"], "limit": 100})
    assert response.status_code == 200, response.text
    return sorted(book["title"] for book in response.json()["items"])


async def rich_library(auth: httpx.AsyncClient, session: AsyncSession) -> None:
    """Twelve books: eight Fiction (five by Pratchett), a Disc series 1,2,4, one legendary."""
    rows: list[dict[str, Any]] = []
    for n in range(1, 6):
        rows.append({"title": f"P{n}", "authors": ["Pratchett"], "categories": ["Fiction"],
                     "page_count": 900 if n == 5 else 300})  # fmt: skip
    for n, index in zip((6, 7, 8), (1, 2, 4), strict=True):
        rows.append({"title": f"D{n}", "authors": [f"Other {n}"], "categories": ["Fiction"],
                     "series_name": "Disc", "series_index": index})  # fmt: skip
    rows += [
        {"title": "S9", "categories": ["Science"], "page_count": 250},
        {"title": "S10", "categories": ["Science"], "page_count": 260},
        {"title": "S11", "categories": ["Science"], "page_count": 100, "language": "de",
         "rarity": "legendary"},
        {"title": "X12"},
    ]  # fmt: skip
    for row in rows:
        row.setdefault("language", "en")
        book = await create_book(auth, **row)
        if row["title"] in ("P1", "P2", "P3"):
            recent = date.today() - timedelta(days=20 * int(row["title"][1:]))
            await set_dates(session, book["id"], read_status="read", read_date=recent)


async def test_empty_library_has_no_insights(auth: httpx.AsyncClient) -> None:
    assert await feed(auth) == {"items": [], "total_books": 0}


async def test_small_library_only_reports_data_gaps(auth: httpx.AsyncClient) -> None:
    await small_library(auth)
    body = await feed(auth)
    assert body["total_books"] == 4
    assert [(i["kind"], i["text"]) for i in body["items"]] == [
        ("health", "4 books lack a barcode."),
        ("health", "4 books have no cover image."),
    ]
    assert await drilled(auth, body["items"][0]) == ["A1", "A2", "A3", "A4"]


async def test_rich_library_insights_with_working_drill_filters(
    auth: httpx.AsyncClient, session: AsyncSession
) -> None:
    await rich_library(auth, session)
    body = await feed(auth, limit=50)
    found = {i["id"]: i for i in body["items"]}
    assert body["total_books"] == 12
    assert found["composition.category"]["text"] == "67% of your books are Fiction (8 of 12)."
    assert found["author.most_collected"]["text"] == (
        "Pratchett is your most-collected author (5 books)."
    )
    assert found["series.gaps"]["text"] == "Disc is missing volume 3."
    assert found["rarity.top"]["text"] == ("1 book in your library is very rare or legendary: S11.")
    assert found["extremes.pages"]["text"] == (
        "Your longest book is P5 (900 pages), your shortest S11 (100 pages)."
    )
    assert found["reading.pace"]["text"] == (
        "9 unread books will take you about 3.0 years at your pace of 3 books a year."
    )
    assert found["language.mix"]["text"].startswith("92% of your books are in English")
    assert not {"streak.weeks", "spend.trend", "value.growth", "digital.coverage"} & found.keys()
    assert await drilled(auth, found["author.most_collected"]) == ["P1", "P2", "P3", "P4", "P5"]
    assert await drilled(auth, found["series.gaps"]) == ["D6", "D7", "D8"]
    assert await drilled(auth, found["rarity.top"]) == ["S11"]
    assert await drilled(auth, found["extremes.pages"]) == ["P5", "S11"]
    assert len(await drilled(auth, found["composition.category"])) == 8
    assert await drilled(auth, found["reading.pace"]) == sorted(
        ["D6", "D7", "D8", "P4", "P5", "S10", "S11", "S9", "X12"]
    )


async def test_feed_is_ranked_and_limited(auth: httpx.AsyncClient, session: AsyncSession) -> None:
    await rich_library(auth, session)
    everything = (await feed(auth, limit=50))["items"]
    priorities = [i["priority"] for i in everything]
    assert priorities == sorted(priorities, reverse=True)
    assert len({i["id"] for i in everything}) == len(everything)
    top3 = (await feed(auth, limit=3))["items"]
    assert [i["id"] for i in top3] == [i["id"] for i in everything[:3]]


@pytest.mark.parametrize("limit", [0, 51, "x"])
async def test_limit_is_validated(auth: httpx.AsyncClient, limit: Any) -> None:
    response = await auth.get(INSIGHTS, params={"limit": limit})
    assert response.status_code == 422


async def test_spend_and_value_insights(auth: httpx.AsyncClient, session: AsyncSession) -> None:
    today = date.today()
    for n in range(1, 9):
        book = await create_book(auth, title=f"B{n}", buy_price=10)
        bought = today - timedelta(days=10 * n if n <= 4 else 100 + n)
        await set_dates(session, book["id"], buy_date=bought, live_price=11)
    found = {i["id"]: i for i in (await feed(auth, limit=50))["items"]}
    # last 90 days: B1-B4 = 40; the 90 days before: B5-B8 (bought 105..108 days ago) = 40 -> flat
    assert "spend.trend" not in found
    assert found["value.growth"]["text"] == (
        "Your collection value is up 10.0% since purchase (+8 EUR across 8 books with both prices)."
    )
    extra = await create_book(auth, title="Splurge", buy_price=60)
    await set_dates(session, extra["id"], buy_date=today - timedelta(days=2))
    found = {i["id"]: i for i in (await feed(auth, limit=50))["items"]}
    assert found["spend.trend"]["text"] == (
        "You spent 100 EUR in the last 90 days, 150% more than in the 90 days before."
    )
    assert await drilled(auth, found["spend.trend"]) == ["B1", "B2", "B3", "B4", "Splurge"]


async def test_a_visitor_still_gets_two_health_insights_when_a_private_gap_ranks_high(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    def gap(key: str, count: int, field: str) -> HealthCheck:
        rule = FilterRule(field=field, op="is_null")
        return HealthCheck(
            key=key, label=key, description=key, count=count, severity="info",
            filter=FilterGroup(children=[rule]),
        )  # fmt: skip

    facts = insights.Facts(
        total=9,
        health=[gap("missing_price", 9, "price"), gap("missing_pages", 5, "pages"),
                gap("missing_category", 3, "category")],
    )  # fmt: skip

    async def gather(session: AsyncSession, today: date) -> insights.Facts:
        return facts

    monkeypatch.setattr(insights, "gather", gather)
    feed = await insights.generate(AsyncSession(), VISITOR)  # gather is faked: no queries
    assert [i.id for i in feed.items if i.kind == "health"] == [
        "health.missing_pages",
        "health.missing_category",
    ]
