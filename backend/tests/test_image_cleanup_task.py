"""The optional in-app orphan-image sweep: scheduling, locking across workers, shutdown."""

import asyncio
from datetime import timedelta
from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from pydantic import ValidationError
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from booklib.config import Settings
from booklib.services import image_cleanup_task as task
from tests.conftest import make_settings, running_app
from tests.helpers import png_bytes

GRACE = timedelta(minutes=30)


class StopLoop(BaseException):
    pass


async def orphan_image(auth: httpx.AsyncClient, engine: AsyncEngine) -> None:
    response = await auth.post("/api/v1/images", files={"file": ("c.png", png_bytes((1, 2, 3)))})
    assert response.status_code == 201
    async with engine.begin() as conn:
        await conn.execute(text("UPDATE images SET created_at = now() - interval '2 days'"))


async def image_count(engine: AsyncEngine) -> int:
    async with engine.connect() as conn:
        return int(await conn.scalar(text("SELECT count(*) FROM images")) or 0)


def test_settings_default_to_off_and_reject_nonsense() -> None:
    settings = Settings(_env_file=None)
    assert settings.image_cleanup_interval_minutes == 0
    assert settings.image_cleanup_grace_minutes == 60
    bad_values: list[dict[str, Any]] = [
        {"image_cleanup_interval_minutes": -1},
        {"image_cleanup_grace_minutes": 0},
    ]
    for bad in bad_values:
        with pytest.raises(ValidationError):
            Settings(_env_file=None, **bad)


async def test_the_loop_sweeps_once_per_interval_and_survives_failures() -> None:
    sleeps: list[float] = []
    sweeps = 0

    async def sweep() -> None:
        nonlocal sweeps
        sweeps += 1
        if sweeps < 3:
            raise RuntimeError("database went away")

    async def sleep(seconds: float) -> None:
        sleeps.append(seconds)
        if len(sleeps) == 4:
            raise StopLoop

    with pytest.raises(StopLoop):
        await task.image_cleanup_loop(sweep, interval=timedelta(minutes=90), sleep=sleep)
    assert sleeps == [90 * 60.0] * 4  # sleeps first, then one pass per interval
    assert sweeps == 3  # the two failures did not end the loop


async def test_a_sweep_removes_old_orphans_under_the_advisory_lock(
    app: FastAPI, auth: httpx.AsyncClient, engine: AsyncEngine
) -> None:
    await orphan_image(auth, engine)
    result = await task.locked_sweep(app.state.session_factory, GRACE)
    assert result is not None and result.images == 1
    assert await image_count(engine) == 0


async def test_a_second_worker_skips_while_another_holds_the_lock(
    app: FastAPI, auth: httpx.AsyncClient, engine: AsyncEngine, session: AsyncSession
) -> None:
    await orphan_image(auth, engine)
    await session.execute(
        text("SELECT pg_advisory_xact_lock(:key)"), {"key": task.IMAGE_CLEANUP_LOCK}
    )
    try:
        assert await task.locked_sweep(app.state.session_factory, GRACE) is None
        assert await image_count(engine) == 1  # the other worker's pass was left alone
    finally:
        await session.rollback()
    result = await task.locked_sweep(app.state.session_factory, GRACE)
    assert result is not None and result.images == 1  # released: the next pass runs


async def test_the_lock_is_released_after_a_pass(app: FastAPI, engine: AsyncEngine) -> None:
    await task.locked_sweep(app.state.session_factory, GRACE)
    async with engine.connect() as conn:
        held = await conn.scalar(
            text("SELECT count(*) FROM pg_locks WHERE locktype = 'advisory' AND objid = :key"),
            {"key": task.IMAGE_CLEANUP_LOCK},
        )
    assert held == 0


async def test_the_task_is_off_by_default_and_cancelled_on_shutdown(app: FastAPI) -> None:
    factory = app.state.session_factory
    before = len(asyncio.all_tasks())
    async with task.image_cleanup_task(factory, make_settings("postgresql+asyncpg://x/x")):
        assert len(asyncio.all_tasks()) == before  # interval 0: nothing started
    settings = make_settings("postgresql+asyncpg://x/x", image_cleanup_interval_minutes=60)
    async with task.image_cleanup_task(factory, settings):
        assert len(asyncio.all_tasks()) == before + 1
    await asyncio.sleep(0)
    assert len(asyncio.all_tasks()) == before


async def test_the_app_lifespan_starts_and_stops_the_loop(pg_url: str) -> None:
    before = len(asyncio.all_tasks())
    async with running_app(pg_url, image_cleanup_interval_minutes=60):
        assert len(asyncio.all_tasks()) > before
    await asyncio.sleep(0)
    assert len(asyncio.all_tasks()) == before
