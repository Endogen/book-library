"""Insights feed: gather aggregates via the query engine, apply the pure rules, rank."""

from dataclasses import dataclass, field
from datetime import date
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from booklib.models import Book
from booklib.models.enums import ReadStatus
from booklib.schemas.analytics import (
    AnalyticsQuery,
    HealthCheck,
    Insight,
    InsightsResponse,
    QueryResult,
)
from booklib.services import app_settings
from booklib.services.analytics import engine, health, privacy
from booklib.services.analytics import insight_rules as rules
from booklib.services.analytics.temporal import Window
from booklib.services.viewer import Viewer

Pairs = list[tuple[str, int]]
BookRef = tuple[str, str, int]  # id, title, pages


@dataclass
class Facts:
    """Everything the rules need, as plain values (so rules stay pure)."""

    total: int = 0
    currency: str = "EUR"
    unread: int = 0
    with_files: int = 0
    categories: Pairs = field(default_factory=list)
    value_delta: float | None = None
    value_pct: float | None = None
    value_books: int = 0
    by_month: Pairs = field(default_factory=list)
    by_weekday: Pairs = field(default_factory=list)
    authors: Pairs = field(default_factory=list)
    read_year: int = 0
    read_monthly: list[float] = field(default_factory=list)
    series: list[tuple[str, float]] = field(default_factory=list)
    rare_count: int = 0
    rare_titles: list[str] = field(default_factory=list)
    longest: BookRef | None = None
    shortest: BookRef | None = None
    with_pages: int = 0
    finished: list[date] = field(default_factory=list)
    rated_authors: list[tuple[str, float, int]] = field(default_factory=list)
    spend_now: float = 0.0
    spend_before: float = 0.0
    purchases: int = 0
    spend_window: Window | None = None
    spend_monthly: list[float] = field(default_factory=list)
    languages: Pairs = field(default_factory=list)
    health: list[HealthCheck] = field(default_factory=list)


async def _run(session: AsyncSession, today: date, **query: Any) -> QueryResult:
    return await engine.run_query(session, AnalyticsQuery(**query), today=today)


def _pairs(result: Any, dimension: str, measure: str = "books") -> Pairs:
    return [(row[dimension], int(row[measure] or 0)) for row in result.rows]


def _where(*children: dict[str, Any]) -> dict[str, Any]:
    return {"op": "and", "children": list(children)}


def _has(field: str, op: str, value: Any = None) -> dict[str, Any]:
    return {"field": field, "op": op, "value": value}


# ---------------------------------------------------------------------------- gathering


async def _basics(session: AsyncSession, today: date, facts: Facts) -> None:
    measures = ["books", "unread_books", "books_with_files"]
    totals = (await _run(session, today, measures=measures)).totals
    facts.total, facts.unread = totals["books"], totals["unread_books"]
    facts.with_files = totals["books_with_files"]
    facts.currency = str(await app_settings.get_value(session, "currency", "EUR"))


async def _composition(session: AsyncSession, today: date, facts: Facts) -> None:
    result = await _run(session, today, measures=["books"], dimensions=["category"], limit=50)
    facts.categories = _pairs(result, "category")
    languages = await _run(session, today, measures=["books"], dimensions=["language"])
    facts.languages = _pairs(languages, "language")


async def _value(session: AsyncSession, today: date, facts: Facts) -> None:
    both = _where(_has("live_price", "not_null"), _has("price", "not_null"))
    result = await _run(
        session, today, measures=["value_delta", "value_delta_pct", "books"], filter=both
    )
    totals = result.totals
    facts.value_delta, facts.value_pct = totals["value_delta"], totals["value_delta_pct"]
    facts.value_books = totals["books"]


async def _acquisition(session: AsyncSession, today: date, facts: Facts) -> None:
    months = await _run(session, today, measures=["books"], dimensions=["added_month"])
    days = await _run(session, today, measures=["books"], dimensions=["added_weekday"])
    facts.by_month, facts.by_weekday = _pairs(months, "added_month"), _pairs(days, "added_weekday")
    authors = await _run(
        session, today, measures=["books"], dimensions=["author"], limit=50,
        sort=[{"by": "books", "dir": "desc"}],
    )  # fmt: skip
    facts.authors = _pairs(authors, "author")


async def _reading(session: AsyncSession, today: date, facts: Facts) -> None:
    year = {"date_field": "finished_at", "date_range": "last_12m"}
    total = await _run(session, today, measures=["books_read"], **year)
    facts.read_year = total.totals["books_read"]
    monthly = await _run(
        session,
        today,
        measures=["books_read"],
        dimensions=["finished_at"],
        time_grain="month",
        **year,
    )
    facts.read_monthly = [float(row["books_read"]) for row in monthly.rows]
    statement = select(Book.read_date).where(
        Book.read_status == ReadStatus.read, Book.read_date.is_not(None)
    )
    facts.finished = [day for day in await session.scalars(statement) if day is not None]


async def _ratings(session: AsyncSession, today: date, facts: Facts) -> None:
    result = await _run(
        session, today, measures=["avg_rating", "rated_books"], dimensions=["author"], limit=200,
        filter=_where(_has("rating", "not_null")), sort=[{"by": "rated_books", "dir": "desc"}],
    )  # fmt: skip
    facts.rated_authors = [
        (row["author"], float(row["avg_rating"]), int(row["rated_books"]))
        for row in result.rows
        if row["avg_rating"] is not None
    ]


async def _catalogue(session: AsyncSession, facts: Facts) -> None:
    rows = await session.execute(
        select(Book.series_name, Book.series_index).where(
            Book.series_name.is_not(None), Book.series_index.is_not(None)
        )
    )
    facts.series = [
        (name, float(index)) for name, index in rows.all() if name is not None and index is not None
    ]
    rare = (
        select(Book.title).where(Book.rarity.in_(["very_rare", "legendary"])).order_by(Book.title)
    )
    facts.rare_titles = list((await session.scalars(rare.limit(3))).all())
    facts.rare_count = int(
        await session.scalar(
            select(func.count()).where(Book.rarity.in_(["very_rare", "legendary"]))
        )
        or 0
    )
    await _page_extremes(session, facts)


async def _page_extremes(session: AsyncSession, facts: Facts) -> None:
    paged = select(Book.id, Book.title, Book.page_count).where(Book.page_count > 0)
    ordering = Book.page_count, Book.title
    facts.with_pages = int(
        await session.scalar(select(func.count()).where(Book.page_count > 0)) or 0
    )
    top = (
        await session.execute(paged.order_by(Book.page_count.desc(), Book.title).limit(1))
    ).first()
    low = (await session.execute(paged.order_by(*ordering).limit(1))).first()
    facts.longest = None if top is None else (str(top.id), top.title, top.page_count)
    facts.shortest = None if low is None else (str(low.id), low.title, low.page_count)


async def _spending(session: AsyncSession, today: date, facts: Facts) -> None:
    result = await _run(
        session, today, measures=["spent", "books"], date_field="bought_at",
        date_range="last_90d", compare="previous_period",
    )  # fmt: skip
    assert result.comparison is not None and result.meta.date_range is not None
    facts.spend_now = float(result.totals["spent"])
    facts.spend_before = float(result.comparison.totals["spent"])
    facts.purchases = result.totals["books"] + result.comparison.totals["books"]
    window = result.meta.date_range
    facts.spend_window = Window(window.from_, window.to)
    monthly = await _run(
        session, today, measures=["spent"], dimensions=["bought_at"], date_field="bought_at",
        date_range="last_12m", time_grain="month",
    )  # fmt: skip
    facts.spend_monthly = [float(row["spent"]) for row in monthly.rows]


async def gather(session: AsyncSession, today: date) -> Facts:
    facts = Facts()
    await _basics(session, today, facts)
    if facts.total == 0:
        return facts
    for step in (_composition, _value, _acquisition, _reading, _ratings, _spending):
        await step(session, today, facts)
    await _catalogue(session, facts)
    facts.health = (await health.checks(session))[2]
    return facts


# ---------------------------------------------------------------------------- ranking


def build(facts: Facts, today: date) -> list[Insight]:
    """Apply every rule; rules that do not apply (or lack data) contribute nothing."""
    found = [
        rules.composition(facts.categories, facts.total),
        rules.value_growth(facts.value_delta, facts.value_pct, facts.value_books, facts.currency),
        rules.busiest_month(facts.by_month),
        rules.busiest_weekday(facts.by_weekday),
        rules.most_collected_author(facts.authors),
        rules.reading_pace(facts.read_year, facts.unread, facts.read_monthly),
        rules.series_gaps(facts.series),
        rules.rarest(facts.rare_count, facts.total, facts.rare_titles),
        rules.extremes(facts.longest, facts.shortest, facts.with_pages),
        rules.reading_streak(facts.finished, today),
        rules.top_rated_author(facts.rated_authors),
        _spend(facts),
        rules.language_mix(facts.languages),
        rules.digital_coverage(facts.with_files, facts.total),
    ]
    found += rules.health_insights(facts.health, health.PHRASES)
    return rules.rank([insight for insight in found if insight is not None])


def _spend(facts: Facts) -> Insight | None:
    if facts.spend_window is None:
        return None
    return rules.spend_trend(
        facts.spend_now, facts.spend_before, facts.purchases, facts.spend_window,
        facts.spend_monthly, facts.currency,
    )  # fmt: skip


def visible_to(viewer: Viewer, insights: list[Insight]) -> list[Insight]:
    """A visitor never sees an insight whose drill-down filter reads private data
    (spend, value since purchase, digital copies, missing purchase price)."""
    if viewer.is_owner:
        return insights
    return [i for i in insights if not privacy.private_in_filter(i.filter)]


async def generate(
    session: AsyncSession, viewer: Viewer, limit: int = 12, *, today: date | None = None
) -> InsightsResponse:
    day = today or date.today()
    facts = await gather(session, day)
    if not viewer.is_owner:  # before health_insights picks its top gaps, so none go to waste
        facts.health = [c for c in facts.health if not privacy.private_in_filter(c.filter)]
    items = visible_to(viewer, build(facts, day))
    return InsightsResponse(items=items[:limit], total_books=facts.total)
