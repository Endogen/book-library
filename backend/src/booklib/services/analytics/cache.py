"""Query result cache keyed by (query, data version); any write invalidates it automatically.

The data version is cheap to read and changes whenever a book, a digital file or a price point
is added, changed or removed: ``(max(updated_at), count(books), count(files), newest file,
count(prices))``. Adding or deleting a file does not touch its book, so "delete one, add another"
is caught by the newest file's ``created_at``.
"""

import hashlib
from collections import OrderedDict
from datetime import date
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from booklib.models import Book, BookFile, PriceHistory
from booklib.schemas.analytics import AnalyticsQuery, QueryResult
from booklib.services.analytics import engine

MAX_ENTRIES = 256


async def data_version(session: AsyncSession) -> tuple[str, ...]:
    files = select(func.count(BookFile.id)).scalar_subquery()
    newest_file = select(func.max(BookFile.created_at)).scalar_subquery()
    prices = select(func.count()).select_from(PriceHistory).scalar_subquery()
    statement = select(func.max(Book.updated_at), func.count(Book.id), files, newest_file, prices)
    return tuple(str(part) for part in (await session.execute(statement)).one())


def cache_key(query: AnalyticsQuery, today: date) -> str:
    payload = f"{today.isoformat()}|{query.model_dump_json(by_alias=True)}"
    return hashlib.sha256(payload.encode()).hexdigest()


class ResultCache:
    def __init__(self, max_entries: int = MAX_ENTRIES) -> None:
        self._max = max_entries
        self._entries: OrderedDict[str, QueryResult] = OrderedDict()
        self._version: tuple[str, ...] | None = None

    def _sync_version(self, version: tuple[str, ...]) -> None:
        if version != self._version:
            self._entries.clear()
            self._version = version

    def _remember(self, key: str, result: QueryResult) -> None:
        self._entries[key] = result
        while len(self._entries) > self._max:
            self._entries.popitem(last=False)

    async def run(self, session: AsyncSession, query: AnalyticsQuery) -> QueryResult:
        today = date.today()
        version = await data_version(session)
        self._sync_version(version)
        key = cache_key(query, today)
        hit = self._entries.get(key)
        if hit is not None:
            self._entries.move_to_end(key)
            return hit.model_copy(update={"meta": hit.meta.model_copy(update={"cached": True})})
        result = await engine.run_query(session, query, today=today)
        if self._version == version:  # a newer request may have seen a write in the meantime
            self._remember(key, result)
        return result


def cache_of(state: Any) -> ResultCache:
    """The one result cache of an application: REST and MCP both ask here (``state`` is
    ``app.state``; the cache is created on first use)."""
    if getattr(state, "analytics_cache", None) is None:
        state.analytics_cache = ResultCache()
    return state.analytics_cache
