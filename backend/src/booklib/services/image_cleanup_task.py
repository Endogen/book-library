"""Optional in-app orphan-image sweep (``BOOKLIB_IMAGE_CLEANUP_INTERVAL_MINUTES``), off by default.

The same sweep as the cron CLI (``image_cleanup.delete_orphans``), run from the app lifespan. With
several workers each one runs this loop, so a pass takes a transaction-scoped Postgres advisory
lock: the worker that cannot get it skips that pass (the sweep is idempotent, nothing is queued).
The lock is released by the commit that ends the pass or by a crash of the connection, so it can
never be left held. A failing pass is logged and the loop continues; shutdown cancels the task.
"""

import asyncio
import contextlib
import logging
from collections.abc import AsyncIterator, Awaitable, Callable
from datetime import timedelta

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from booklib.config import Settings
from booklib.services.image_cleanup import CleanupResult, delete_orphans

logger = logging.getLogger(__name__)

IMAGE_CLEANUP_LOCK = 7_301_043  # pg advisory lock key: one sweep at a time across workers


async def locked_sweep(
    session_factory: async_sessionmaker[AsyncSession], grace: timedelta
) -> CleanupResult | None:
    """One pass, or ``None`` when another worker is sweeping right now."""
    async with session_factory() as session:
        got = await session.scalar(
            text("SELECT pg_try_advisory_xact_lock(:key)"), {"key": IMAGE_CLEANUP_LOCK}
        )
        if not got:
            await session.rollback()
            return None
        return await delete_orphans(session, grace)  # its commit releases the lock


async def image_cleanup_loop(
    sweep: Callable[[], Awaitable[object]],
    interval: timedelta,
    sleep: Callable[[float], Awaitable[None]] = asyncio.sleep,
) -> None:
    """Sleep, run one pass, repeat; a failing pass is logged and never ends the loop."""
    while True:
        await sleep(interval.total_seconds())
        try:
            result = await sweep()
            logger.info("Scheduled image cleanup finished: %s", result)
        except Exception:
            logger.exception("Scheduled image cleanup failed; will retry next interval")


@contextlib.asynccontextmanager
async def image_cleanup_task(
    session_factory: async_sessionmaker[AsyncSession], settings: Settings
) -> AsyncIterator[None]:
    """Run the loop while the app is up (off unless the interval setting is above 0)."""
    if settings.image_cleanup_interval_minutes <= 0:
        yield
        return
    grace = timedelta(minutes=settings.image_cleanup_grace_minutes)
    interval = timedelta(minutes=settings.image_cleanup_interval_minutes)
    task = asyncio.create_task(
        image_cleanup_loop(lambda: locked_sweep(session_factory, grace), interval)
    )
    try:
        yield
    finally:
        task.cancel()
        with contextlib.suppress(asyncio.CancelledError):
            await task
