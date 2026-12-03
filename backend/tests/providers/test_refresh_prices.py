"""Batch price refresh (cron CLI) and the background loop."""

import asyncio
import uuid

import httpx
import pytest
from fastapi import FastAPI

from booklib.config import Settings
from booklib.providers.http import ProviderHttp
from booklib.providers.registry import ProviderRegistry
from booklib.refresh_prices import main, refresh
from booklib.services import live_prices
from tests.conftest import make_settings
from tests.helpers import create_book, ean13
from tests.providers.support import FakeWeb

GB = "https://www.googleapis.com/books/v1/volumes"
OTHER = ean13("978000000001")


async def library(http: httpx.AsyncClient) -> dict[str, dict]:
    with_a = await create_book(http, title="A", barcode=ean13("978014044913"))
    with_b = await create_book(http, title="B", barcode=OTHER)
    without = await create_book(http, title="No code")
    return {"a": with_a, "b": with_b, "none": without}


async def history(http: httpx.AsyncClient, book: dict) -> list[dict]:
    return (await http.get(f"/api/v1/books/{book['id']}")).json()["price_history"]


async def test_refresh_all_prices_every_book_with_a_barcode(
    auth: httpx.AsyncClient, web: FakeWeb, app: FastAPI
) -> None:
    web.on(GB, file="googlebooks_for_sale_9780140449136.json")
    books = await library(auth)
    summary = await live_prices.refresh_all(
        app.state.session_factory, app.state.provider_registry, 8.0
    )
    assert (summary.books, summary.updated, summary.partial, summary.no_data, summary.failed) == (
        2,
        2,
        0,
        0,
        0,
    )
    assert len(await history(auth, books["a"])) == 1
    assert len(await history(auth, books["b"])) == 1
    assert await history(auth, books["none"]) == []


async def test_refresh_all_can_be_limited_to_some_books(
    auth: httpx.AsyncClient, web: FakeWeb, app: FastAPI
) -> None:
    web.on(GB, file="googlebooks_for_sale_9780140449136.json")
    books = await library(auth)
    summary = await live_prices.refresh_all(
        app.state.session_factory,
        app.state.provider_registry,
        8.0,
        [uuid.UUID(books["b"]["id"])],
    )
    assert summary.books == 1
    assert await history(auth, books["a"]) == []
    assert len(await history(auth, books["b"])) == 1


async def test_refresh_all_counts_failures_and_misses_without_stopping(
    auth: httpx.AsyncClient, web: FakeWeb, app: FastAPI
) -> None:
    def alternate(request: httpx.Request) -> httpx.Response:
        if "9780140449136" in request.url.params["q"]:
            return httpx.Response(500, text="boom")
        return httpx.Response(200, json={"items": []})

    web.on(GB, handler=alternate)
    await library(auth)
    summary = await live_prices.refresh_all(
        app.state.session_factory, app.state.provider_registry, 8.0
    )
    assert (summary.books, summary.updated, summary.partial, summary.no_data, summary.failed) == (
        2,
        0,
        0,
        1,
        1,
    )


AMAZON = "https://webservices.amazon.de/paapi5/getitems"
AMAZON_CONFIG = {
    "access_key": "AK",
    "secret_key": "SK",
    "partner_tag": "codex-21",
    "marketplace": "www.amazon.de",
}


async def enable_broken_amazon(http: httpx.AsyncClient, web: FakeWeb) -> None:
    web.on(AMAZON, method="POST", file="amazon_access_denied.json", status=403)
    config = {"enabled": True, "config": AMAZON_CONFIG}
    await http.put("/api/v1/providers/amazon", json=config)


async def test_a_book_priced_by_some_providers_while_others_failed_is_partial_not_updated(
    auth: httpx.AsyncClient, web: FakeWeb, app: FastAPI
) -> None:
    web.on(GB, file="googlebooks_for_sale_9780140449136.json")
    await enable_broken_amazon(auth, web)
    books = await library(auth)
    summary = await live_prices.refresh_all(
        app.state.session_factory, app.state.provider_registry, 8.0
    )
    assert (summary.books, summary.updated, summary.partial) == (2, 0, 2)
    assert (summary.no_data, summary.failed) == (0, 0)
    assert len(await history(auth, books["a"])) == 1  # the quote that did arrive is kept


async def test_cli_exit_status_and_summary_say_when_only_some_providers_failed(
    auth: httpx.AsyncClient,
    web: FakeWeb,
    pg_url: str,
    capsys: pytest.CaptureFixture[str],
) -> None:
    web.on(GB, file="googlebooks_for_sale_9780140449136.json")
    await enable_broken_amazon(auth, web)
    books = await library(auth)
    settings: Settings = make_settings(pg_url)

    def run() -> int:
        fake = ProviderHttp(transport=web.transport, sleep=web.sleep, min_interval_scale=0)
        return main(["--book-id", books["a"]["id"]], settings=settings, http=fake)

    assert await asyncio.to_thread(run) == 1  # a provider is broken: cron must notice
    assert "books=1 updated=0 partial=1 no_data=0 failed=0" in capsys.readouterr().out


async def test_refresh_all_without_price_providers_is_a_noop_with_a_note(
    auth: httpx.AsyncClient, app: FastAPI
) -> None:
    await auth.put("/api/v1/providers/googlebooks", json={"enabled": False})
    await library(auth)
    summary = await live_prices.refresh_all(
        app.state.session_factory, app.state.provider_registry, 8.0
    )
    assert summary.books == 0
    assert "No price provider" in (summary.note or "")


async def test_cli_refresh_runs_against_the_configured_database(
    auth: httpx.AsyncClient, web: FakeWeb, provider_http: ProviderHttp, pg_url: str
) -> None:
    web.on(GB, file="googlebooks_for_sale_9780140449136.json")
    books = await library(auth)
    summary = await refresh(make_settings(pg_url), provider_http, None)
    assert summary.updated == 2
    stored = (await auth.get(f"/api/v1/books/{books['a']['id']}")).json()
    assert stored["live_price"] == 9.99


async def test_cli_main_parses_book_ids_and_sets_the_exit_status(
    auth: httpx.AsyncClient,
    web: FakeWeb,
    pg_url: str,
    capsys: pytest.CaptureFixture[str],
) -> None:
    failing = web.on(GB, status=500)
    books = await library(auth)
    settings: Settings = make_settings(pg_url)
    argv = ["--book-id", books["a"]["id"]]

    def run() -> int:
        fake = ProviderHttp(transport=web.transport, sleep=web.sleep, min_interval_scale=0)
        return main(argv, settings=settings, http=fake)

    assert await asyncio.to_thread(run) == 1  # a failed book makes cron notice
    assert "books=1 updated=0 partial=0 no_data=0 failed=1" in capsys.readouterr().out
    assert len(failing.calls) == 3  # only the selected book was asked (1 try + 2 retries)

    web.on(GB, file="googlebooks_for_sale_9780140449136.json")
    assert await asyncio.to_thread(run) == 0
    assert "updated=1" in capsys.readouterr().out


class StopLoop(BaseException):
    pass


async def test_background_loop_survives_failures_and_sleeps_between_runs(
    app: FastAPI,
) -> None:
    sleeps: list[float] = []
    getter_calls = 0

    def broken_registry() -> ProviderRegistry:
        nonlocal getter_calls
        getter_calls += 1
        raise RuntimeError("registry exploded")

    async def sleep(seconds: float) -> None:
        sleeps.append(seconds)
        if len(sleeps) == 3:
            raise StopLoop

    with pytest.raises(StopLoop):
        await live_prices.price_refresh_loop(
            app.state.session_factory, broken_registry, 8.0, hours=6, sleep=sleep
        )
    assert sleeps == [6 * 3600] * 3
    assert getter_calls == 2  # the failure in run 1 and 2 did not end the loop


async def test_background_task_is_off_by_default_and_cancelled_on_shutdown(
    app: FastAPI,
) -> None:
    factory = app.state.session_factory
    before = len(asyncio.all_tasks())
    async with live_prices.price_refresh_task(
        factory, lambda: app.state.provider_registry, make_settings("postgresql+asyncpg://x/x")
    ):
        assert len(asyncio.all_tasks()) == before  # hours = 0: nothing started
    settings = make_settings("postgresql+asyncpg://x/x", price_refresh_hours=1.0)
    async with live_prices.price_refresh_task(
        factory, lambda: app.state.provider_registry, settings
    ):
        assert len(asyncio.all_tasks()) == before + 1
    await asyncio.sleep(0)
    assert len(asyncio.all_tasks()) == before
