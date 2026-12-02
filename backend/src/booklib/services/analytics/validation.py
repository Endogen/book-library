"""Validates an AnalyticsQuery against the semantic layer; every problem lists the valid keys."""

from collections.abc import Iterator, Mapping
from typing import Any

from booklib.schemas.analytics import (
    MAX_FILTER_DEPTH,
    MAX_FILTER_NODES,
    AnalyticsQuery,
    FilterGroup,
    FilterRule,
)
from booklib.services.analytics import filters
from booklib.services.analytics.catalog import DIMENSIONS, MEASURES, TEMPORAL_DIMENSIONS
from booklib.services.analytics.groupings import Bucketed
from booklib.services.analytics.issues import QueryIssue, raise_if_any, unknown_key


def _check_keys(
    kind: str, keys: list[str], registry: Mapping[str, Any], path: str
) -> list[QueryIssue]:
    issues, seen = [], set()
    for index, key in enumerate(keys):
        where = f"{path}[{index}]"
        if key not in registry:
            issues.append(unknown_key(kind, key, registry, path=where))
        elif key in seen:
            issues.append(QueryIssue(f"duplicate {kind} '{key}'", path=where))
        seen.add(key)
    return issues


def _check_collisions(query: AnalyticsQuery) -> list[QueryIssue]:
    shared = sorted(set(query.measures) & set(query.dimensions))
    return [
        QueryIssue(
            f"'{key}' is both a measure and a dimension; result columns are keyed by name, "
            "so a query may use it only once",
            path="dimensions",
        )
        for key in shared
    ]


def _walk(
    group: FilterGroup, path: str, depth: int
) -> Iterator[tuple[str, FilterRule | None, int]]:
    """Yield (path, rule-or-None, depth) for every node; None marks a group."""
    yield path, None, depth
    for index, child in enumerate(group.children):
        where = f"{path}.children[{index}]"
        if isinstance(child, FilterRule):
            yield where, child, depth + 1
        else:
            yield from _walk(child, where, depth + 1)


def check_filter(group: FilterGroup, path: str = "filter") -> list[QueryIssue]:
    issues: list[QueryIssue] = []
    nodes = 0
    for where, rule, depth in _walk(group, path, 0):
        nodes += 1
        if depth > MAX_FILTER_DEPTH:
            issues.append(
                QueryIssue(f"filter nested deeper than {MAX_FILTER_DEPTH} levels", path=where)
            )
        elif rule is not None:
            issues += _check_rule(rule, where)
    if nodes > MAX_FILTER_NODES:
        issues.append(QueryIssue(f"filter has more than {MAX_FILTER_NODES} nodes", path=path))
    return issues


def _check_rule(rule: FilterRule, path: str) -> list[QueryIssue]:
    try:
        filters.resolve(rule)
    except QueryIssue as issue:
        return [issue.at(path)]
    return []


def _check_date(query: AnalyticsQuery) -> list[QueryIssue]:
    issues = []
    if query.date_field not in TEMPORAL_DIMENSIONS:
        issues.append(
            unknown_key("date field", query.date_field, TEMPORAL_DIMENSIONS, path="date_field")
        )
    if query.compare and query.date_range in (None, "all"):
        issues.append(
            QueryIssue(
                "'compare' needs a date_range other than 'all' (e.g. last_30d, last_12m, ytd or "
                "{from,to}) to know which period to compare with",
                path="compare",
            )
        )
    return issues


def _check_sort(query: AnalyticsQuery) -> list[QueryIssue]:
    selected = [*query.dimensions, *query.measures]
    return [
        QueryIssue(
            f"cannot sort by '{spec.by}': it is not in this query's measures/dimensions; "
            f"sortable keys: {', '.join(selected)}",
            path=f"sort[{index}].by",
            valid=selected,
        )
        for index, spec in enumerate(query.sort)
        if spec.by not in selected
    ]


def _check_buckets(query: AnalyticsQuery) -> list[QueryIssue]:
    bucketable = [k for k, d in DIMENSIONS.items() if isinstance(d.grouping, Bucketed)]
    issues = []
    for key in query.bucket_overrides:
        if key not in bucketable:
            issues.append(
                unknown_key("bucketable dimension", key, bucketable, path=f"bucket_overrides.{key}")
            )
        elif key not in query.dimensions:
            issues.append(
                QueryIssue(
                    f"bucket_overrides for '{key}' but it is not in dimensions",
                    path=f"bucket_overrides.{key}",
                )
            )
    return issues


def check_query(query: AnalyticsQuery) -> list[QueryIssue]:
    issues = _check_keys("measure", query.measures, MEASURES, "measures")
    issues += _check_keys("dimension", query.dimensions, DIMENSIONS, "dimensions")
    issues += _check_collisions(query)
    issues += check_filter(query.filter)
    if query.book_filters is not None:
        issues += check_filter(filters.from_book_filters(query.book_filters), "book_filters")
    issues += _check_date(query)
    issues += _check_sort(query)
    issues += _check_buckets(query)
    return issues


def validate_query(query: AnalyticsQuery) -> None:
    raise_if_any(check_query(query))
