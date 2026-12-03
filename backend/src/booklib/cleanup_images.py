"""Cron entry point: ``python -m booklib.cleanup_images [--grace-minutes N] [--dry-run]``.

Deletes images that no book references (after a book was deleted or its cover replaced). Rows
younger than the grace period are kept so an upload that is about to be attached is never lost.
Prints ``orphans=N bytes=B`` (or ``deleted=N bytes=B``); exit status 0 on success.
"""

import argparse
import asyncio
import logging
import sys
from collections.abc import Sequence
from datetime import timedelta

from booklib.config import Settings
from booklib.db import make_engine, make_session_factory
from booklib.services.image_cleanup import (
    DEFAULT_GRACE,
    CleanupResult,
    count_orphans,
    delete_orphans,
)


def _minutes(raw: str) -> timedelta:
    value = float(raw)
    if value < 0:
        raise argparse.ArgumentTypeError("must not be negative")
    return timedelta(minutes=value)


def _parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description="Delete images no book references.")
    parser.add_argument(
        "--grace-minutes",
        dest="grace",
        type=_minutes,
        default=DEFAULT_GRACE,
        help="keep images uploaded within this many minutes (default 60)",
    )
    parser.add_argument("--dry-run", action="store_true", help="only report what would go")
    return parser


async def cleanup(settings: Settings, grace: timedelta, dry_run: bool) -> CleanupResult:
    engine = make_engine(settings.database_url)
    try:
        async with make_session_factory(engine)() as session:
            action = count_orphans if dry_run else delete_orphans
            return await action(session, grace)
    finally:
        await engine.dispose()


def main(argv: Sequence[str] | None = None, *, settings: Settings | None = None) -> int:
    args = _parser().parse_args(argv)
    logging.basicConfig(level=logging.INFO)
    result = asyncio.run(cleanup(settings or Settings(), args.grace, args.dry_run))
    label = "orphans" if args.dry_run else "deleted"
    print(f"{label}={result.images} bytes={result.bytes}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
