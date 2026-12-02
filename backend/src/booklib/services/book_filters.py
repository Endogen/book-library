"""Turns ``BookFilters`` / ``BookListQuery`` into SQLAlchemy clauses.

Reused by the list endpoint and (via ``build_conditions``) by analytics/stats.
"""

from collections.abc import Callable
from typing import Any

from sqlalchemy import ColumnElement, Select, exists, func, select

from booklib.models import Book, BookFile
from booklib.schemas.book_filters import BookFilters, BookListQuery
from booklib.services import book_search


def has_file_clause() -> ColumnElement[bool]:
    return exists(select(1).where(BookFile.book_id == Book.id))


def _contains_all(column: Any) -> Callable[[list[str]], ColumnElement[bool]]:
    return lambda values: column.contains(values)


def _in(column: Any) -> Callable[[list[Any]], ColumnElement[bool]]:
    return lambda values: column.in_(values)


# filter name -> (column predicate factory). Each is applied only when the value is set.
_PREDICATES: dict[str, Callable[[Any], ColumnElement[bool]]] = {
    "author": _contains_all(Book.authors),
    "tag": _contains_all(Book.tags),
    "category": _contains_all(Book.categories),
    "rarity": _in(Book.rarity),
    "condition": _in(Book.condition),
    "read_status": _in(Book.read_status),
    "binding": _in(Book.binding),
    "language": _in(Book.language),
    "signed": lambda value: Book.is_signed.is_(value),
    "first_edition": lambda value: Book.is_first_edition.is_(value),
    "rating_min": lambda value: Book.rating >= value,
    "pages_min": lambda value: Book.page_count >= value,
    "pages_max": lambda value: Book.page_count <= value,
    "year_min": lambda value: Book.published_year >= value,
    "year_max": lambda value: Book.published_year <= value,
    "price_min": lambda value: Book.buy_price >= value,
    "price_max": lambda value: Book.buy_price <= value,
    "q": book_search.search_condition,
    "has_file": lambda value: has_file_clause() if value else ~has_file_clause(),
}


def build_conditions(filters: BookFilters) -> list[ColumnElement[bool]]:
    conditions = []
    for name, predicate in _PREDICATES.items():
        value = getattr(filters, name)
        if value is not None and value != []:
            conditions.append(predicate(value))
    return conditions


_SORT_COLUMNS: dict[str, Callable[[], ColumnElement]] = {
    "title": lambda: func.lower(Book.title),
    "author": lambda: func.lower(Book.authors[1]),
    "added": lambda: Book.created_at,
    "published": lambda: Book.published_date,
    "rating": lambda: Book.rating,
    "pages": lambda: Book.page_count,
    "price": lambda: Book.buy_price,
    "rarity": lambda: Book.rarity,
}


def _primary_order(query: BookListQuery) -> ColumnElement | None:
    key = query.sort or ("relevance" if query.q else "title")
    name = key.lstrip("-")
    if name == "relevance":
        rank = book_search.relevance(query.q or "")
        return None if rank is None else rank.desc().nulls_last()
    column = _SORT_COLUMNS[name]()
    return (column.desc() if key.startswith("-") else column.asc()).nulls_last()


def order_by(query: BookListQuery) -> list[ColumnElement]:
    """Requested ordering with NULLs always last and a stable (title, id) tiebreak."""
    primary = _primary_order(query)
    tiebreak = [func.lower(Book.title), Book.id]
    return tiebreak if primary is None else [primary, *tiebreak]


def filtered_books(filters: BookFilters) -> Select:
    return select(Book).where(*build_conditions(filters))
