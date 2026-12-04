"""Each insight rule is a pure function: facts in, one plain-language insight (or None) out."""

from datetime import date, timedelta

import pytest

from booklib.schemas.analytics import FilterGroup, FilterRule, HealthCheck, Insight
from booklib.services.analytics import insight_rules as r
from booklib.services.analytics.temporal import Window
from tests.analytics.support import rule_tuples


def rules_of(insight: Insight | None) -> list[tuple[str, str, object]]:
    assert insight is not None
    return rule_tuples(insight.filter)


# ------------------------------------------------------------------------ composition


def test_composition_reports_the_dominant_category() -> None:
    insight = r.composition([("Fiction", 31), ("Non-fiction", 10), ("Unknown", 9)], 50)
    assert insight is not None
    assert insight.text == "62% of your books are Fiction (31 of 50)."
    assert insight.value == 62.0
    assert insight.kind == "composition"
    assert rules_of(insight) == [("category", "eq", "Fiction")]


def test_composition_ignores_unknown_small_libraries_and_even_mixes() -> None:
    assert r.composition([("Fiction", 5)], 7) is None  # fewer than 8 books
    assert r.composition([("Unknown", 30), ("Fiction", 2)], 40) is None
    assert r.composition([("A", 9), ("B", 9), ("C", 9), ("D", 9), ("E", 9)], 45) is None  # 20%
    assert r.composition([("A", 10), ("B", 10), ("C", 10), ("D", 10)], 41) is None  # 24%
    assert r.composition([], 20) is None


# ------------------------------------------------------------------------ value


def test_value_growth_up_and_down() -> None:
    up = r.value_growth(84, 8.4, 10, "EUR")
    assert up is not None
    assert up.text == (
        "Your collection value is up 8.4% since purchase "
        "(+84 EUR across 10 books with both prices)."
    )
    assert (up.severity, up.value) == ("positive", 8.4)
    assert rules_of(up) == [("live_price", "not_null", None), ("price", "not_null", None)]
    down = r.value_growth(-30, -3.0, 6, "USD")
    assert down is not None
    assert "down 3.0%" in down.text
    assert down.severity == "attention"


@pytest.mark.parametrize(
    ("delta", "pct", "books"),
    [(10, 5.0, 4), (None, 5.0, 9), (10, None, 9), (0.1, 0.5, 9)],
)
def test_value_growth_needs_enough_priced_books_and_a_real_change(
    delta: float | None, pct: float | None, books: int
) -> None:
    assert r.value_growth(delta, pct, books, "EUR") is None


# ------------------------------------------------------------------------ acquisition


def months(**counts: int) -> list[tuple[str, int]]:
    return [(label, counts.get(label, 0)) for label in r.MONTH_ABBR]


def test_busiest_month_needs_a_clear_peak() -> None:
    insight = r.busiest_month(months(Nov=9, Jan=2, Feb=2, Mar=2, Apr=2))
    assert insight is not None
    assert insight.text == "You add most books in November (9 of 17)."
    assert rules_of(insight) == [("added_month", "eq", 11)]
    assert insight.spark is not None
    assert len(insight.spark) == 12
    flat = {label: 2 for label in r.MONTH_ABBR}
    assert r.busiest_month(months(**flat)) is None
    assert r.busiest_month(months(Nov=5, Jan=2)) is None  # only 7 books
    nearly_flat = {label: 5 for label in r.MONTH_ABBR} | {"Nov": 6}
    assert r.busiest_month(months(**nearly_flat)) is None  # no real peak


def test_busiest_weekday() -> None:
    days = [(d, c) for d, c in zip(r.WEEKDAY_ABBR, [1, 1, 2, 1, 1, 10, 1], strict=True)]
    insight = r.busiest_weekday(days)
    assert insight is not None
    assert insight.text == "Most books are added on a Saturday (10 of 17)."
    assert rules_of(insight) == [("added_weekday", "eq", 6)]
    assert r.busiest_weekday([(d, 2) for d in r.WEEKDAY_ABBR]) is None
    assert r.busiest_weekday([(d, 1) for d in r.WEEKDAY_ABBR[:3]]) is None


# ------------------------------------------------------------------------ authors


def test_most_collected_author() -> None:
    insight = r.most_collected_author([("Gaiman", 4), ("Pratchett", 11), ("Unknown", 30)])
    assert insight is not None
    assert insight.text == "Pratchett is your most-collected author (11 books)."
    assert rules_of(insight) == [("author", "in", ["Pratchett"])]


def test_most_collected_author_names_ties_and_needs_three_books() -> None:
    tie = r.most_collected_author([("B", 5), ("A", 5), ("C", 2)])
    assert tie is not None
    assert tie.text == "A and B are your most-collected authors (5 books each)."
    assert r.most_collected_author([("A", 2), ("B", 1)]) is None
    assert r.most_collected_author([("Unknown", 9)]) is None
    assert r.most_collected_author([]) is None


def test_top_rated_author_needs_three_rated_books_and_a_high_average() -> None:
    insight = r.top_rated_author([("Hawking", 4.8, 3), ("Newcomer", 5.0, 2), ("Meh", 3.2, 9)])
    assert insight is not None
    assert insight.text == "Hawking has your highest average rating (4.8 across 3 books)."
    assert rules_of(insight) == [("author", "eq", "Hawking")]
    assert r.top_rated_author([("Meh", 3.2, 9)]) is None
    assert r.top_rated_author([("Newcomer", 5.0, 2)]) is None


# ------------------------------------------------------------------------ reading


def test_reading_pace_turns_the_backlog_into_years() -> None:
    insight = r.reading_pace(12, 24, [1.0, 2.0])
    assert insight is not None
    assert (
        insight.text
        == "24 unread books will take you about 2.0 years at your pace of 12 books a year."
    )
    assert insight.value == 2.0
    assert rules_of(insight) == [("read_status", "eq", "unread")]
    assert insight.spark == [1.0, 2.0]
    short = r.reading_pace(12, 3, [])
    assert short is not None
    assert "about 3 months" in short.text
    assert short.spark is None
    long = r.reading_pace(3, 30, [])
    assert long is not None
    assert (long.severity, long.value) == ("attention", 10.0)


def test_reading_pace_is_silent_for_thin_data() -> None:
    assert r.reading_pace(2, 40, []) is None  # too little reading to infer a pace
    assert r.reading_pace(20, 2, []) is None  # no meaningful backlog


def test_week_ids_are_consecutive_and_monday_based() -> None:
    monday = date(2024, 1, 1)
    assert r.week_id(monday) == r.week_id(date(2024, 1, 7))  # Mon..Sun share a week
    assert r.week_id(date(2024, 1, 8)) == r.week_id(monday) + 1
    assert r.week_start(r.week_id(date(2024, 1, 5))) == monday
    assert r.week_runs([5, 3, 4, 9, 10, 10, 20]) == [(3, 5), (9, 10), (20, 20)]


def test_reading_streak() -> None:
    finished = [
        date(2024, 1, 1), date(2024, 1, 8), date(2024, 1, 15),  # three weeks in a row
        date(2024, 3, 4), date(2024, 3, 5),  # one week
        date(2024, 5, 6),
    ]  # fmt: skip
    insight = r.reading_streak(finished, today=date(2024, 5, 8))
    assert insight is not None
    assert insight.text == "Your longest reading streak is 3 weeks in a row."
    assert rules_of(insight) == [
        ("read_status", "eq", "read"),
        ("finished_at", "between", ["2024-01-01", "2024-01-21"]),
    ]


def test_reading_streak_mentions_a_running_streak() -> None:
    today = date(2024, 2, 1)  # Thursday
    finished = [date(2024, 1, 1), date(2024, 1, 8), date(2024, 1, 15), date(2024, 1, 22),
                date(2024, 1, 29)]  # fmt: skip
    insight = r.reading_streak(finished, today)
    assert insight is not None
    assert insight.text == (
        "Your longest reading streak is 5 weeks in a row and you are on a 5-week streak right now."
    )


def test_reading_streak_guards() -> None:
    four = [date(2024, 1, 1) + timedelta(weeks=i) for i in range(4)]
    assert r.reading_streak(four, date(2024, 2, 1)) is None  # fewer than 5 books
    scattered = [date(2024, 1, 1) + timedelta(weeks=3 * i) for i in range(6)]
    assert r.reading_streak(scattered, date(2025, 1, 1)) is None  # no 3-week run


# ------------------------------------------------------------------------ series, rarity, size


@pytest.mark.parametrize(
    ("owned", "missing"),
    [
        ([1, 2, 4], [3]),
        ([1, 3, 5], [2, 4]),
        ([0, 1, 3], [2]),
        ([2, 3], [1]),
        ([1, 2, 3], []),
        ([1], []),
        ([1.5, 2], []),
        ([1, 2.5, 4], [2, 3]),
    ],
)
def test_missing_volumes(owned: list[float], missing: list[int]) -> None:
    assert r.missing_volumes(owned) == missing


def test_series_gaps_names_the_series_with_most_gaps() -> None:
    volumes = [("Dark Tower", i) for i in (1, 2, 4, 6)] + [("Narnia", 1), ("Narnia", 3)]
    insight = r.series_gaps(volumes)
    assert insight is not None
    assert insight.text == "Dark Tower is missing volumes 3, 5 (1 other series also has gaps)."
    assert insight.value == 2
    assert rules_of(insight) == [("series", "eq", "Dark Tower")]
    single = r.series_gaps([("Narnia", 1), ("Narnia", 3)])
    assert single is not None
    assert single.text == "Narnia is missing volume 2."
    assert r.series_gaps([("Complete", 1), ("Complete", 2)]) is None
    assert r.series_gaps([]) is None


def test_series_gap_list_is_truncated() -> None:
    insight = r.series_gaps([("Big", 1), ("Big", 20)])
    assert insight is not None
    assert insight.text == "Big is missing volumes 2, 3, 4, 5, 6 and 13 more."


def test_rarest() -> None:
    insight = r.rarest(3, 20, ["A", "B", "C"])
    assert insight is not None
    assert insight.text == "3 books in your library are very rare or legendary: A, B, C."
    assert rules_of(insight) == [("rarity", "in", ["very_rare", "legendary"])]
    many = r.rarest(5, 20, ["A", "B", "C"])
    assert many is not None
    assert many.text.endswith("A, B, C and 2 more.")
    one = r.rarest(1, 20, ["Solo"])
    assert one is not None
    assert one.text == "1 book in your library is very rare or legendary: Solo."
    assert r.rarest(0, 20, []) is None
    assert r.rarest(2, 5, ["A", "B"]) is None


def test_extremes() -> None:
    insight = r.extremes(("id1", "War and Peace", 1225), ("id2", "Notes", 60), 12)
    assert insight is not None
    assert insight.text == (
        "Your longest book is War and Peace (1,225 pages), your shortest Notes (60 pages)."
    )
    assert rules_of(insight) == [("id", "in", ["id1", "id2"])]
    assert r.extremes(("a", "A", 300), ("b", "B", 200), 12) is None  # not very different
    assert r.extremes(("a", "A", 900), ("b", "B", 100), 4) is None  # too few books with pages
    assert r.extremes(None, None, 12) is None


# ------------------------------------------------------------------------ spend, language, digital


WINDOW = Window(date(2024, 1, 1), date(2024, 3, 30))


def test_spend_trend() -> None:
    insight = r.spend_trend(300, 200, 6, WINDOW, [10.0, 20.0], "EUR")
    assert insight is not None
    assert (
        insight.text
        == "You spent 300 EUR in the last 90 days, 50% more than in the 90 days before."
    )
    assert (insight.severity, insight.value) == ("attention", 50.0)
    assert insight.spark == [10.0, 20.0]
    assert rules_of(insight) == [("bought_at", "between", ["2024-01-01", "2024-03-30"])]
    less = r.spend_trend(150, 200, 6, WINDOW, [], "EUR")
    assert less is not None
    assert "25% less" in less.text
    assert less.severity == "info"


@pytest.mark.parametrize(
    ("now", "before", "purchases"),
    [(100, 0, 9), (100, 100, 9), (103, 100, 9), (500, 100, 3)],
)
def test_spend_trend_guards(now: float, before: float, purchases: int) -> None:
    assert r.spend_trend(now, before, purchases, WINDOW, [], "EUR") is None


def test_language_mix() -> None:
    insight = r.language_mix([("en", 78), ("de", 12), ("fr", 10), ("Unknown", 5)])
    assert insight is not None
    assert insight.text == "78% of your books are in English; the rest spans 2 other languages."
    assert rules_of(insight) == [("language", "eq", "en")]
    assert r.language_mix([("en", 50)]) is None  # one language is not a mix
    assert r.language_mix([("en", 5), ("de", 3)]) is None  # tiny
    odd = r.language_mix([("xx", 8), ("en", 4)])
    assert odd is not None
    assert "in XX;" in odd.text


def test_digital_coverage() -> None:
    insight = r.digital_coverage(3, 60)
    assert insight is not None
    assert insight.text == "3 of your 60 books (5%) have a digital copy."
    assert rules_of(insight) == [("has_file", "eq", True)]
    assert r.digital_coverage(0, 60) is None
    assert r.digital_coverage(2, 4) is None


# ------------------------------------------------------------------------ health + ranking


def check(key: str, count: int) -> HealthCheck:
    group = FilterGroup(children=[FilterRule(field="x", op="is_null")])
    return HealthCheck(
        key=key, label=key.replace("_", " ").title(), description="d", count=count,
        severity="warning", filter=group,
    )  # fmt: skip


def test_health_insights_pick_the_most_common_gaps() -> None:
    checks = [
        check("missing_cover", 3),
        check("missing_barcode", 14),
        check("missing_pages", 0),
        check("duplicates", 99),  # not a "missing" check
    ]
    phrases = {"missing_cover": "have no cover image", "missing_barcode": "lack a barcode",
               "missing_pages": "lack a page count"}  # fmt: skip
    found = r.health_insights(checks, phrases)
    assert [i.text for i in found] == ["14 books lack a barcode.", "3 books have no cover image."]
    assert [i.severity for i in found] == ["warning", "warning"]
    assert found[0].priority > found[1].priority
    assert found[0].filter == checks[1].filter
    assert r.health_insights([check("missing_cover", 1)], phrases)[0].text == (
        "1 book have no cover image."
    )


def test_rank_orders_by_priority_then_id() -> None:
    low = r.make("b", "k", "t", "x", 10)
    high = r.make("z", "k", "t", "x", 90)
    tie = r.make("a", "k", "t", "x", 10)
    assert [i.id for i in r.rank([low, high, tie])] == ["z", "a", "b"]
    assert r.make("p", "k", "t", "x", 500).priority == 100
