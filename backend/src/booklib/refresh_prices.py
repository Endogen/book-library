"""Cron entry point: ``python -m booklib.refresh_prices [--book-id UUID ...]``.

Asks the enabled price providers for every book with a barcode (or just the given books), records
price history and updates live blocks. Exit status 1 when any book failed or only some of the
providers answered (``partial``), 0 otherwise.
"""

import argparse
import asyncio
import logging
import sys
import uuid
from collections.abc import Sequence

from booklib.config import Settings
from booklib.db import make_engine, make_session_factory
from booklib.providers.builtin import build_builtin_registry
from booklib.providers.http import ProviderHttp
from booklib.services.live_prices import RefreshSummary, refresh_all


async def refresh(
    settings: Settings, http: ProviderHttp, book_ids: list[uuid.UUID] | None = None
) -> RefreshSummary:
    engine = make_engine(settings.database_url)
    try:
        return await refresh_all(
            make_session_factory(engine),
            build_builtin_registry(http),
            settings.provider_timeout_s,
            book_ids,
        )
    finally:
        await engine.dispose()


def _parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description="Refresh live prices of the collection.")
    parser.add_argument(
        "--book-id", type=uuid.UUID, action="append", help="only this book (repeatable)"
    )
    return parser


def _report(summary: RefreshSummary) -> str:
    text = (
        f"books={summary.books} updated={summary.updated} partial={summary.partial} "
        f"no_data={summary.no_data} failed={summary.failed}"
    )
    return f"{text} note={summary.note}" if summary.note else text


async def _run(
    settings: Settings, http: ProviderHttp, ids: list[uuid.UUID] | None
) -> RefreshSummary:
    try:
        return await refresh(settings, http, ids)
    finally:
        await http.aclose()


def main(
    argv: Sequence[str] | None = None,
    *,
    settings: Settings | None = None,
    http: ProviderHttp | None = None,
) -> int:
    args = _parser().parse_args(argv)
    logging.basicConfig(level=logging.INFO)
    summary = asyncio.run(_run(settings or Settings(), http or ProviderHttp(), args.book_id))
    print(_report(summary))
    return 1 if summary.has_failures else 0


if __name__ == "__main__":
    sys.exit(main())
