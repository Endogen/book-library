"""Insights as small pure functions: aggregated facts in, one plain-language insight (or None) out.

Every rule guards against tiny samples: it returns ``None`` instead of a misleading number.
"""

import calendar
from collections import Counter
from collections.abc import Sequence
from datetime import date, timedelta
from typing import Any

from booklib.schemas.analytics import (
    FilterGroup,
    FilterOp,
    FilterRule,
    HealthCheck,
    Insight,
    InsightSeverity,
)
from booklib.services.analytics.temporal import Window

MONTH_ABBR = [calendar.month_abbr[i] for i in range(1, 13)]
LANGUAGES = {
    "en": "English",
    "de": "German",
    "fr": "French",
    "es": "Spanish",
    "it": "Italian",
    "pt": "Portuguese",
    "nl": "Dutch",
    "ru": "Russian",
    "ja": "Japanese",
    "zh": "Chinese",
    "pl": "Polish",
    "sv": "Swedish",
    "no": "Norwegian",
    "da": "Danish",
    "fi": "Finnish",
    "cs": "Czech",
    "tr": "Turkish",
    "el": "Greek",
    "la": "Latin",
}
WEEKDAY_NAMES = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"]
WEEKDAY_ABBR = [name[:3] for name in WEEKDAY_NAMES]

MIN_BOOKS_COMPOSITION = 8
MIN_BOOKS_MONTH = 12
MIN_BOOKS_WEEKDAY = 14
MIN_AUTHOR_BOOKS = 3
MIN_VALUE_BOOKS = 5
MIN_READ_PER_YEAR = 3
MIN_UNREAD = 3
MIN_VOLUMES = 2
MIN_PAGED_BOOKS = 5
MIN_STREAK_BOOKS = 5
MIN_STREAK_WEEKS = 3
MIN_RATED_BOOKS = 3
MIN_PURCHASES = 4
MIN_LANGUAGE_BOOKS = 10
MIN_DIGITAL_BOOKS = 5


def where(*rules: FilterRule) -> FilterGroup:
    return FilterGroup(op="and", children=list(rules))


def rule(field: str, op: FilterOp, value: Any = None) -> FilterRule:
    return FilterRule(field=field, op=op, value=value)


def make(
    insight_id: str,
    kind: str,
    title: str,
    text: str,
    priority: float,
    *,
    value: float | int | str | None = None,
    severity: InsightSeverity = "info",
    filter: FilterGroup | None = None,
    spark: list[float] | None = None,
) -> Insight:
    return Insight(
        id=insight_id,
        kind=kind,
        title=title,
        text=text,
        value=value,
        severity=severity,
        priority=max(0, min(100, int(priority))),
        filter=filter,
        spark=spark,
    )


def plural(count: float, noun: str) -> str:
    return f"{count:g} {noun}" if count == 1 else f"{count:g} {noun}s"


# ---------------------------------------------------------------------------- composition


def composition(categories: Sequence[tuple[str, int]], total: int) -> Insight | None:
    """'62 % of your books are Fiction' — the dominant category."""
    named = [(name, count) for name, count in categories if name != "Unknown"]
    if total < MIN_BOOKS_COMPOSITION or not named:
        return None
    name, count = max(named, key=lambda item: item[1])
    share = 100 * count / total
    if share < 25:
        return None
    return make(
        "composition.category",
        "composition",
        "Collection mix",
        f"{share:.0f}% of your books are {name} ({count} of {total}).",
        55 + share * 0.3,
        value=round(share, 1),
        filter=where(rule("category", "eq", name)),
    )


# ---------------------------------------------------------------------------- value


def value_growth(
    delta: float | None, pct: float | None, books: int, currency: str
) -> Insight | None:
    """'Collection value is up 8.4 % since purchase' — only over books with both prices."""
    if books < MIN_VALUE_BOOKS or pct is None or delta is None or abs(pct) < 1:
        return None
    up = pct > 0
    direction = "up" if up else "down"
    return make(
        "value.growth",
        "value",
        "Collection value",
        f"Your collection value is {direction} {abs(pct):.1f}% since purchase "
        f"({delta:+,.0f} {currency} across {books} books with both prices).",
        75 if up else 70,
        value=round(pct, 1),
        severity="positive" if up else "attention",
        filter=where(rule("live_price", "not_null"), rule("price", "not_null")),
    )


# ---------------------------------------------------------------------------- acquisition


def _peak(
    counts: Sequence[tuple[str, int]], minimum_total: int, factor: float, floor: int
) -> tuple[str, int, int] | None:
    total = sum(count for _, count in counts)
    if total < minimum_total or not counts:
        return None
    label, top = max(counts, key=lambda item: item[1])
    average = total / len(counts)
    return (label, top, total) if top >= max(floor, factor * average) else None


def busiest_month(by_month: Sequence[tuple[str, int]]) -> Insight | None:
    """'You add most books in November' — month of the year with a clear peak."""
    peak = _peak(by_month, MIN_BOOKS_MONTH, 1.4, 3)
    if peak is None:
        return None
    label, top, total = peak
    index = MONTH_ABBR.index(label)
    return make(
        "acquisition.month",
        "acquisition",
        "Busiest month",
        f"You add most books in {calendar.month_name[index + 1]} ({top} of {total}).",
        45,
        value=calendar.month_name[index + 1],
        filter=where(rule("added_month", "eq", index + 1)),
        spark=[float(count) for _, count in by_month],
    )


def busiest_weekday(by_day: Sequence[tuple[str, int]]) -> Insight | None:
    """'Most of your books arrive on a Saturday' — weekday with a clear peak."""
    peak = _peak(by_day, MIN_BOOKS_WEEKDAY, 1.5, 4)
    if peak is None:
        return None
    label, top, total = peak
    index = WEEKDAY_ABBR.index(label)
    return make(
        "acquisition.weekday",
        "acquisition",
        "Busiest weekday",
        f"Most books are added on a {WEEKDAY_NAMES[index]} ({top} of {total}).",
        40,
        value=WEEKDAY_NAMES[index],
        filter=where(rule("added_weekday", "eq", index + 1)),
        spark=[float(count) for _, count in by_day],
    )


# ---------------------------------------------------------------------------- authors


def most_collected_author(authors: Sequence[tuple[str, int]]) -> Insight | None:
    """'Pratchett is your most-collected author (11)'; ties are named together."""
    ranked = sorted((a for a in authors if a[0] != "Unknown"), key=lambda a: (-a[1], a[0]))
    if not ranked or ranked[0][1] < MIN_AUTHOR_BOOKS:
        return None
    top = ranked[0][1]
    leaders = [name for name, count in ranked if count == top][:3]
    names = (
        " and ".join(leaders) if len(leaders) < 3 else f"{', '.join(leaders[:2])} and {leaders[2]}"
    )
    verb = (
        "is your most-collected author" if len(leaders) == 1 else "are your most-collected authors"
    )
    return make(
        "author.most_collected",
        "author",
        "Most-collected author",
        f"{names} {verb} ({plural(top, 'book')}{' each' if len(leaders) > 1 else ''}).",
        58,
        value=top,
        filter=where(rule("author", "in", leaders)),
    )


def top_rated_author(rated: Sequence[tuple[str, float, int]]) -> Insight | None:
    """Highest average rating among authors with at least three rated books."""
    eligible = [r for r in rated if r[2] >= MIN_RATED_BOOKS and r[0] != "Unknown"]
    if not eligible:
        return None
    name, average, count = max(eligible, key=lambda r: (r[1], r[2]))
    if average < 4:
        return None
    return make(
        "rating.top_author",
        "rating",
        "Top-rated author",
        f"{name} has your highest average rating ({average:.1f} across {count} books).",
        50,
        value=round(average, 2),
        severity="positive",
        filter=where(rule("author", "eq", name)),
    )


# ---------------------------------------------------------------------------- reading


def reading_pace(read_last_year: int, unread: int, monthly: Sequence[float]) -> Insight | None:
    """'N unread books = X years at your pace' — pace over the last 12 months."""
    if read_last_year < MIN_READ_PER_YEAR or unread < MIN_UNREAD:
        return None
    years = unread / read_last_year
    span = f"{years:.1f} years" if years >= 1 else f"{years * 12:.0f} months"
    return make(
        "reading.pace",
        "reading",
        "Reading backlog",
        f"{unread} unread books will take you about {span} at your pace of "
        f"{plural(read_last_year, 'book')} a year.",
        72 if years >= 2 else 60,
        value=round(years, 1),
        severity="attention" if years >= 5 else "info",
        filter=where(rule("read_status", "eq", "unread")),
        spark=list(monthly) or None,
    )


def week_id(day: date) -> int:
    """Monday-based week number (consecutive weeks differ by exactly 1)."""
    return (day.toordinal() - 1) // 7


def week_start(week: int) -> date:
    return date.fromordinal(week * 7 + 1)


def week_runs(weeks: Sequence[int]) -> list[tuple[int, int]]:
    """(first, last) of every run of consecutive weeks."""
    runs: list[tuple[int, int]] = []
    for week in sorted(set(weeks)):
        if runs and runs[-1][1] == week - 1:
            runs[-1] = (runs[-1][0], week)
        else:
            runs.append((week, week))
    return runs


def reading_streak(finished: Sequence[date], today: date) -> Insight | None:
    """Longest run of consecutive weeks in which you finished a book (plus the current run)."""
    if len(finished) < MIN_STREAK_BOOKS:
        return None
    runs = week_runs([week_id(d) for d in finished])
    first, last = max(runs, key=lambda r: (r[1] - r[0], r[1]))
    length = last - first + 1
    if length < MIN_STREAK_WEEKS:
        return None
    now = week_id(today)
    current = next((r[1] - r[0] + 1 for r in runs if r[1] >= now - 1), 0)
    suffix = f" and you are on a {current}-week streak right now" if current >= 2 else ""
    start, end = week_start(first), week_start(last) + timedelta(days=6)
    return make(
        "streak.weeks",
        "streak",
        "Reading streak",
        f"Your longest reading streak is {length} weeks in a row{suffix}.",
        48 + min(length, 20),
        value=length,
        severity="positive",
        filter=where(
            rule("read_status", "eq", "read"),
            rule("finished_at", "between", [start.isoformat(), end.isoformat()]),
        ),
    )


# ---------------------------------------------------------------------------- series, rarity, size


def missing_volumes(indexes: Sequence[float]) -> list[int]:
    """Whole-number volumes absent between the first (0 or 1) and the highest owned volume."""
    owned = {int(i) for i in indexes if float(i).is_integer()}
    if len(owned) < MIN_VOLUMES:
        return []
    start = 0 if 0 in owned else 1
    return [n for n in range(start, max(owned) + 1) if n not in owned]


def _volume_list(numbers: list[int]) -> str:
    shown = ", ".join(str(n) for n in numbers[:5])
    return shown + (f" and {len(numbers) - 5} more" if len(numbers) > 5 else "")


def series_gaps(volumes: Sequence[tuple[str, float]]) -> Insight | None:
    """'The Dark Tower is missing volumes 3 and 5' — the series with the most gaps."""
    by_series: dict[str, list[float]] = {}
    for name, index in volumes:
        by_series.setdefault(name, []).append(float(index))
    gaps = {name: missing_volumes(idx) for name, idx in by_series.items()}
    gaps = {name: found for name, found in gaps.items() if found}
    if not gaps:
        return None
    name, found = max(gaps.items(), key=lambda item: (len(item[1]), item[0]))
    others = len(gaps) - 1
    more = (
        f" ({plural(others, 'other series')} also {'has' if others == 1 else 'have'} gaps)"
        if others
        else ""
    )
    noun = "volume" if len(found) == 1 else "volumes"
    return make(
        "series.gaps",
        "series",
        "Incomplete series",
        f"{name} is missing {noun} {_volume_list(found)}{more}.",
        66,
        value=len(found),
        severity="attention",
        filter=where(rule("series", "eq", name)),
    )


def rarest(rare_count: int, total: int, titles: Sequence[str]) -> Insight | None:
    """How many books are very rare or legendary."""
    if rare_count < 1 or total < MIN_BOOKS_COMPOSITION:
        return None
    shown = ", ".join(titles[:3]) + (f" and {rare_count - 3} more" if rare_count > 3 else "")
    return make(
        "rarity.top",
        "rarity",
        "Rarest holdings",
        f"{plural(rare_count, 'book')} in your library {'is' if rare_count == 1 else 'are'} "
        f"very rare or legendary: {shown}.",
        42,
        value=rare_count,
        severity="positive",
        filter=where(rule("rarity", "in", ["very_rare", "legendary"])),
    )


def extremes(
    longest: tuple[str, str, int] | None,
    shortest: tuple[str, str, int] | None,
    with_pages: int,
) -> Insight | None:
    """Longest and shortest book as (id, title, pages)."""
    if longest is None or shortest is None or with_pages < MIN_PAGED_BOOKS:
        return None
    if longest[2] < 2 * shortest[2]:
        return None
    return make(
        "extremes.pages",
        "extremes",
        "Longest and shortest",
        f"Your longest book is {longest[1]} ({longest[2]:,} pages), your shortest "
        f"{shortest[1]} ({shortest[2]:,} pages).",
        35,
        value=longest[2],
        filter=where(rule("id", "in", [longest[0], shortest[0]])),
    )


# ---------------------------------------------------------------------------- spending, language


def spend_trend(
    current: float,
    previous: float,
    purchases: int,
    window: Window,
    monthly: Sequence[float],
    currency: str,
) -> Insight | None:
    """Spending in the last 90 days versus the 90 days before."""
    if purchases < MIN_PURCHASES or previous <= 0 or current < 0:
        return None
    pct = (current - previous) / previous * 100
    if abs(pct) < 5:
        return None
    direction = "more" if pct > 0 else "less"
    return make(
        "spend.trend",
        "spend",
        "Spending trend",
        f"You spent {current:,.0f} {currency} in the last 90 days, {abs(pct):.0f}% {direction} "
        "than in the 90 days before.",
        52,
        value=round(pct, 1),
        severity="attention" if pct > 25 else "info",
        filter=where(
            rule("bought_at", "between", [window.start.isoformat(), window.end.isoformat()])
        ),
        spark=list(monthly) or None,
    )


def language_mix(languages: Sequence[tuple[str, int]]) -> Insight | None:
    """'78 % English, 3 more languages' — only when there is more than one language."""
    known = [(code, count) for code, count in languages if code != "Unknown"]
    total = sum(count for _, count in known)
    if len(known) < 2 or total < MIN_LANGUAGE_BOOKS:
        return None
    code, count = max(known, key=lambda item: item[1])
    name = LANGUAGES.get(code, code.upper())
    others = len(known) - 1
    return make(
        "language.mix",
        "language",
        "Language mix",
        f"{100 * count / total:.0f}% of your books are in {name}; the rest spans "
        f"{plural(others, 'other language')}.",
        30,
        value=round(100 * count / total, 1),
        filter=where(rule("language", "eq", code)),
    )


def digital_coverage(with_files: int, total: int) -> Insight | None:
    """Share of books with an attached digital copy."""
    if total < MIN_DIGITAL_BOOKS or with_files < 1:
        return None
    return make(
        "digital.coverage",
        "digital",
        "Digital copies",
        f"{with_files} of your {total} books ({100 * with_files / total:.0f}%) "
        "have a digital copy.",
        32,
        value=round(100 * with_files / total, 1),
        filter=where(rule("has_file", "eq", True)),
    )


# ---------------------------------------------------------------------------- health


def health_insights(
    checks: Sequence[HealthCheck], phrases: dict[str, str], limit: int = 2
) -> list[Insight]:
    """'14 books lack a barcode' for the most common data gaps."""
    gaps = [c for c in checks if c.key in phrases and c.count > 0 and c.key.startswith("missing_")]
    gaps.sort(key=lambda c: (-c.count, c.key))
    return [
        make(
            f"health.{check.key}",
            "health",
            check.label,
            f"{plural(check.count, 'book')} {phrases[check.key]}.",
            55 - 5 * rank,
            value=check.count,
            severity="warning",
            filter=check.filter,
        )
        for rank, check in enumerate(gaps[:limit])
    ]


def rank(insights: Sequence[Insight]) -> list[Insight]:
    """Most interesting first; stable by id."""
    return sorted(insights, key=lambda i: (-i.priority, i.id))


def kinds(insights: Sequence[Insight]) -> Counter[str]:
    return Counter(i.kind for i in insights)
