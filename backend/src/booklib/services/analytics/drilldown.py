"""Drill-down: the analytics filter language answered with a page of ``BookSummary`` rows."""

from datetime import date

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from booklib.models import Book
from booklib.schemas.analytics import AnalyticsQuery, BooksPage, BooksQuery
from booklib.schemas.book import BookSummary
from booklib.schemas.book_filters import BookListQuery
from booklib.services import book_filters
from booklib.services.analytics import filters, plan, privacy
from booklib.services.analytics.engine import apply_budget
from booklib.services.analytics.validation import validate_query
from booklib.services.viewer import Viewer, redact_book


def _as_query(body: BooksQuery) -> AnalyticsQuery:
    return AnalyticsQuery(
        filter=body.filter,
        book_filters=body.book_filters,
        date_range=body.date_range,
        date_field=body.date_field,
    )


async def list_books(
    session: AsyncSession, body: BooksQuery, viewer: Viewer, *, today: date | None = None
) -> BooksPage:
    privacy.guard_drilldown(body, viewer)
    query = _as_query(body)
    validate_query(query)
    await apply_budget(session)
    window = plan.resolve_window(query, today or date.today())
    tree = filters.combine(query.filter, filters.from_book_filters(query.book_filters))
    conditions = [*filters.compile_group(tree), *plan.window_condition(query, window)]
    ordering = book_filters.order_by(BookListQuery(sort=body.sort))
    total = await session.scalar(select(func.count()).select_from(Book).where(*conditions))
    statement = (
        select(Book, book_filters.has_file_clause().label("has_file"))
        .where(*conditions)
        .order_by(*ordering)
        .limit(body.limit)
        .offset(body.offset)
    )
    items = []
    for book, has_file in (await session.execute(statement)).all():
        summary = BookSummary.model_validate(book)
        summary.has_file = has_file
        items.append(redact_book(summary, viewer))
    return BooksPage(items=items, total=total or 0, limit=body.limit, offset=body.offset)
