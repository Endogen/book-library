"""Which parts of the semantic layer are the owner's private data, and who may use them.

``Measure.owner_only`` / ``Field.owner_only`` in ``catalog.py`` are the single source of truth
(they also feed the ``owner_only`` flags of ``GET /analytics/catalog``). Everything here is a pure
function over a query; the edges (REST routes, MCP tools) call ``guard_*`` with the caller's
``Viewer`` and a visitor gets ``OwnerOnly`` (403) before any SQL runs.
"""

from collections.abc import Iterable, Iterator

from booklib.errors import OwnerOnly
from booklib.schemas.analytics import AnalyticsQuery, BooksQuery, FilterGroup, FilterRule
from booklib.schemas.book_filters import BookFilters
from booklib.services.analytics import filters
from booklib.services.analytics.catalog import DIMENSIONS, FIELDS, MEASURES
from booklib.services.viewer import Viewer


def _rules(group: FilterGroup | None) -> Iterator[FilterRule]:
    for child in group.children if group is not None else ():
        if isinstance(child, FilterRule):
            yield child
        else:
            yield from _rules(child)


def _private(keys: Iterable[str | None], registry: dict) -> set[str]:
    return {key for key in keys if key is not None and key in registry and registry[key].owner_only}


def private_in_filter(group: FilterGroup | None) -> list[str]:
    """Owner-only fields a filter tree talks about (sorted, without duplicates)."""
    return sorted(_private((rule.field for rule in _rules(group)), FIELDS))


def private_in_sort(sort: str | None) -> list[str]:
    """``-price`` sorts by the purchase price. Sort keys that are also catalog dimension keys
    (price, rating, pages, author ...) share their owner-only flag."""
    return sorted(_private([sort.lstrip("-") if sort else None], DIMENSIONS))


def _book_filter_group(book_filters: BookFilters | None) -> FilterGroup:
    return filters.from_book_filters(book_filters)  # has_file, price_min/max -> rules


def _shared(query: AnalyticsQuery | BooksQuery) -> set[str]:
    """What both query shapes have: filter tree, ``/books``-style filters and the date field."""
    found = _private([query.date_field], DIMENSIONS)
    found |= set(private_in_filter(query.filter))
    return found | set(private_in_filter(_book_filter_group(query.book_filters)))


def private_in_query(query: AnalyticsQuery) -> list[str]:
    """Every owner-only key the query references: measures, dimensions, filters, date field."""
    found = _private(query.measures, MEASURES) | _private(query.dimensions, DIMENSIONS)
    return sorted(found | _shared(query))


def private_in_drilldown(body: BooksQuery) -> list[str]:
    return sorted(set(_shared(body)) | set(private_in_sort(body.sort)))


def _refuse_visitor(viewer: Viewer, keys: list[str]) -> None:
    if keys and not viewer.is_owner:
        raise OwnerOnly(keys)


def guard_query(query: AnalyticsQuery, viewer: Viewer) -> None:
    """``POST /analytics/query`` and the MCP ``analytics_query`` tool."""
    _refuse_visitor(viewer, private_in_query(query))


def guard_drilldown(body: BooksQuery, viewer: Viewer) -> None:
    _refuse_visitor(viewer, private_in_drilldown(body))


def guard_book_list(book_filters: BookFilters, sort: str | None, viewer: Viewer) -> None:
    """``GET /books``: the filters and sorts that read private columns."""
    keys = private_in_filter(_book_filter_group(book_filters)) + private_in_sort(sort)
    _refuse_visitor(viewer, sorted(set(keys)))
