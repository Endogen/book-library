"""Pure-function tests: calendar maths, bucket sizing and labels, BookFilters bridge."""

from datetime import date
from decimal import Decimal

import pytest

from booklib.models.enums import Rarity
from booklib.schemas.analytics import AnalyticsQuery, DateWindow, SortSpec
from booklib.schemas.book_filters import BookFilters
from booklib.services.analytics import results, temporal
from booklib.services.analytics.buckets import BucketScheme, nice_step
from booklib.services.analytics.catalog import DIMENSIONS, MEASURES
from booklib.services.analytics.filters import from_book_filters
from booklib.services.analytics.groupings import DimPlan
from booklib.services.analytics.plan import DimSpec, Plan
from booklib.services.analytics.temporal import Window
from tests.analytics.support import D, rule_tuples


@pytest.mark.parametrize(
    ("value", "grain", "expected"),
    [
        (date(2024, 5, 17), "day", date(2024, 5, 17)),
        (date(2024, 5, 17), "week", date(2024, 5, 13)),  # Friday -> Monday
        (date(2024, 5, 13), "week", date(2024, 5, 13)),
        (date(2024, 5, 17), "month", date(2024, 5, 1)),
        (date(2024, 5, 17), "quarter", date(2024, 4, 1)),
        (date(2024, 2, 29), "quarter", date(2024, 1, 1)),
        (date(2024, 12, 31), "year", date(2024, 1, 1)),
    ],
)
def test_truncate(value: date, grain: str, expected: date) -> None:
    assert temporal.truncate(value, grain) == expected


def test_add_months_clamps_to_month_end() -> None:
    assert temporal.add_months(date(2024, 1, 31), 1) == date(2024, 2, 29)
    assert temporal.add_months(date(2023, 1, 31), 1) == date(2023, 2, 28)
    assert temporal.add_months(date(2024, 3, 15), -14) == date(2023, 1, 15)


def test_period_series_is_contiguous_and_inclusive() -> None:
    series = temporal.period_series(date(2023, 11, 20), date(2024, 2, 3), "month")
    assert series == [date(2023, 11, 1), date(2023, 12, 1), date(2024, 1, 1), date(2024, 2, 1)]
    assert temporal.period_series(date(2024, 1, 1), date(2024, 12, 31), "quarter") == [
        date(2024, 1, 1),
        date(2024, 4, 1),
        date(2024, 7, 1),
        date(2024, 10, 1),
    ]


def test_the_last_representable_period_ends_the_series_instead_of_overflowing() -> None:
    assert temporal.period_series(date(9999, 11, 1), date(9999, 12, 31), "month") == [
        date(9999, 11, 1),
        date(9999, 12, 1),
    ]
    assert temporal.period_series(date(9999, 12, 30), date(9999, 12, 31), "day")[-1] == date.max
    assert temporal.period_end(date(9999, 12, 1), "month") == date.max
    assert temporal.period_end(date(9999, 1, 1), "year") == date.max


def test_more_periods_than_is_a_cheap_lower_bound() -> None:
    assert temporal.more_periods_than(date(1, 1, 1), date(9999, 12, 31), "day", 1000)
    assert not temporal.more_periods_than(date(2024, 1, 1), date(2024, 12, 31), "day", 1000)
    assert not temporal.more_periods_than(date(1, 1, 1), date(9999, 12, 31), "year", 10000)


def test_period_end() -> None:
    assert temporal.period_end(date(2024, 2, 1), "month") == date(2024, 2, 29)
    assert temporal.period_end(date(2024, 4, 1), "quarter") == date(2024, 6, 30)
    assert temporal.period_end(date(2024, 5, 13), "week") == date(2024, 5, 19)


@pytest.mark.parametrize(
    ("preset", "start"),
    [
        ("last_30d", date(2026, 11, 3)),
        ("last_90d", date(2026, 9, 4)),
        ("ytd", date(2026, 1, 1)),
        ("last_12m", date(2026, 1, 1)),
    ],
)
def test_presets_resolve_against_today(preset: str, start: date) -> None:
    window = temporal.resolve_range(preset, date(2026, 12, 2))
    assert window == Window(start, date(2026, 12, 2))


def test_all_and_none_mean_no_window() -> None:
    assert temporal.resolve_range("all", date(2026, 12, 2)) is None
    assert temporal.resolve_range(None, date(2026, 12, 2)) is None
    window = DateWindow.model_validate({"from": "2024-01-01", "to": "2024-01-31"})
    assert temporal.resolve_range(window, date(2026, 1, 1)) == Window(
        date(2024, 1, 1), date(2024, 1, 31)
    )


def test_comparison_windows() -> None:
    window = Window(date(2024, 3, 1), date(2024, 3, 31))
    assert temporal.comparison_window(window, "previous_period") == Window(
        date(2024, 1, 30), date(2024, 2, 29)
    )
    assert temporal.comparison_window(window, "previous_year") == Window(
        date(2023, 3, 1), date(2023, 3, 31)
    )
    leap = Window(date(2024, 2, 1), date(2024, 2, 29))
    assert temporal.comparison_window(leap, "previous_year").end == date(2023, 2, 28)


@pytest.mark.parametrize(
    ("low", "high", "minimum", "step"),
    [
        (100, 300, 1, 50),
        (70, 1200, 10, 200),
        (0, 0, 10, 10),  # no span: the minimum step
        (10, 30, 1, 5),
        (0, 40, 1, 5),
        (0, 4000, 1, 500),
    ],
)
def test_nice_step(low: int, high: int, minimum: int, step: int) -> None:
    assert nice_step(Decimal(low), Decimal(high), minimum=Decimal(minimum)) == step


def test_step_scheme_bounds_and_labels() -> None:
    pages = BucketScheme(step=Decimal(100), style="inclusive")
    assert pages.bounds(3) == (Decimal(300), Decimal(400))
    assert pages.label(3) == f"300{D}399"
    rating = BucketScheme(step=Decimal("0.5"), style="floor")
    assert rating.label(9) == "4.5"
    price = BucketScheme(step=Decimal("2.5"), style="range")
    assert price.label(2) == f"5{D}7.5"
    fractional = BucketScheme(step=Decimal("2.5"), style="inclusive")  # no "- 1" for these
    assert [fractional.label(i) for i in range(2)] == [f"0{D}2.5", f"2.5{D}5"]


def test_a_tiny_bucket_size_gets_no_domain_instead_of_millions_of_buckets() -> None:
    pages = DIMENSIONS["pages"].grouping
    tiny = DimPlan(scheme=BucketScheme(step=Decimal("0.001"), style="inclusive"))
    assert pages.domain([100_000, 5_000_000], tiny) is None
    assert pages.domain([1, 3], tiny) == [1, 2, 3]


def test_gap_filled_booleans_keep_the_sql_order() -> None:
    query = AnalyticsQuery(
        measures=["books"], dimensions=["signed", "added_weekday"], sort=[SortSpec(by="signed")]
    )
    dims = [DimSpec(DIMENSIONS[key], DimPlan()) for key in query.dimensions]
    plan = Plan(query=query, measures=[MEASURES["books"]], dims=dims, window=None,
                conditions=[], limit=1000)  # fmt: skip
    filled = results.gap_fill(plan, [((False, 1), (3,)), ((True, 1), (1,))])  # SQL: false first
    assert [dims for dims, _ in filled[:7]] == [(False, day) for day in range(1, 8)]


def test_edge_scheme_open_ends() -> None:
    scheme = BucketScheme(edges=(Decimal(100), Decimal(250)))
    assert [scheme.label(i) for i in range(3)] == ["< 100", f"100{D}250", "250+"]
    assert scheme.bounds(0) == (None, Decimal(100))
    assert scheme.bounds(2) == (Decimal(250), None)


def test_book_filters_become_an_equivalent_rule_list() -> None:
    group = from_book_filters(
        BookFilters(
            author=["A", "B"],
            rarity=[Rarity.rare],
            has_file=False,
            pages_min=10,
            price_max=Decimal("9.5"),
            q="dune",
        )
    )
    rules = rule_tuples(group)
    assert rules == [
        ("author", "eq", "A"),
        ("author", "eq", "B"),
        ("rarity", "in", ["rare"]),
        ("has_file", "eq", False),
        ("pages", "gte", 10),
        ("price", "lte", 9.5),
        ("q", "contains", "dune"),
    ]
    assert from_book_filters(None).children == []
    assert from_book_filters(BookFilters()).children == []
