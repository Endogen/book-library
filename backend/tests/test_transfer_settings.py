"""Whole-collection exports carry settings (never secrets); imports restore them on request."""

import json
from collections.abc import AsyncIterator
from dataclasses import dataclass, field
from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncEngine

from booklib.exporting.settings_io import check_dashboards
from booklib.providers.base import Capability, ConfigField, ProviderConfig
from booklib.providers.registry import ProviderRegistry
from booklib.schemas.candidate import BookCandidate
from tests.helpers import create_book
from tests.transfer_support import API, export_all, import_archive, import_ok, open_archive

SECRET = "sk-super-secret-value-123"


@dataclass
class FakeProvider:
    key: str
    name: str
    default_priority: int = 100
    capabilities: frozenset[Capability] = frozenset({Capability.metadata})
    config_schema: tuple[ConfigField, ...] = field(default_factory=tuple)

    async def lookup_barcode(self, code: str, config: ProviderConfig) -> None:
        return None

    async def search_text(
        self, title: str, author: str | None, config: ProviderConfig
    ) -> list[BookCandidate]:
        return []

    async def fetch_price(self, code: str, config: ProviderConfig) -> None:
        return None


@pytest.fixture
async def configured(app: FastAPI, auth: httpx.AsyncClient) -> AsyncIterator[httpx.AsyncClient]:
    registry = ProviderRegistry()
    registry.register(
        FakeProvider(
            "alpha",
            "Alpha",
            config_schema=(
                ConfigField("api_key", "API key", secret=True, required=True),
                ConfigField("marketplace", "Marketplace"),
            ),
        )
    )
    registry.register(FakeProvider("beta", "Beta", default_priority=20))
    app.state.provider_registry = registry
    body = {"is_default": True, "priority": 5, "config": {"api_key": SECRET, "marketplace": "de"}}
    assert (await auth.put(f"{API}/providers/alpha", json=body)).status_code == 200
    assert (
        await auth.put(f"{API}/settings", json={"currency": "USD", "locale": "de"})
    ).status_code == 200
    yield auth


def documents(content: bytes) -> dict[str, Any]:
    archive = open_archive(content)
    return {n: json.loads(archive.read(n)) for n in archive.namelist() if n.endswith(".json")}


async def test_whole_export_carries_settings_without_secrets(configured: httpx.AsyncClient) -> None:
    content = await export_all(configured)
    assert SECRET.encode() not in content
    docs = documents(content)
    (alpha,) = [p for p in docs["provider_settings.json"] if p["key"] == "alpha"]
    assert alpha["config"] == {"marketplace": "de"}
    assert alpha["is_default"] is True and alpha["priority"] == 5
    settings = docs["settings.json"]
    assert settings["currency"] == "USD" and settings["locale"] == "de"
    assert not {"admin_password_hash", "session_secret"} & set(settings)
    assert isinstance(docs.get("dashboards.json", []), list)  # present once analytics owns a table


async def test_selection_export_has_no_settings(configured: httpx.AsyncClient) -> None:
    book = await create_book(configured, title="One")
    docs = documents(await export_all(configured, ids=[book["id"]]))
    assert set(docs) == {"manifest.json"}


async def reset_settings(http: httpx.AsyncClient, engine: AsyncEngine) -> None:
    async with engine.begin() as conn:
        await conn.execute(text("DELETE FROM provider_settings"))
        await conn.execute(text("DELETE FROM app_settings WHERE key IN ('currency', 'locale')"))


async def test_settings_are_restored_only_when_asked(
    configured: httpx.AsyncClient, engine: AsyncEngine
) -> None:
    content = await export_all(configured)
    await reset_settings(configured, engine)
    plain = await import_ok(configured, content)
    assert plain["settings_imported"] is None
    assert (await configured.get(f"{API}/settings")).json()["currency"] == "EUR"

    result = await import_ok(configured, content, include_settings=True)
    assert result["settings_imported"]["settings"] == 2
    assert result["settings_imported"]["provider_settings"] == 1
    assert (await configured.get(f"{API}/settings")).json()["currency"] == "USD"
    alpha = next(
        p for p in (await configured.get(f"{API}/providers")).json() if p["key"] == "alpha"
    )
    assert alpha["is_default"] is True and alpha["config"] == {"marketplace": "de"}
    assert alpha["has_secrets"] == {"api_key": False}  # secrets never travel; enter them again


async def test_restoring_keeps_local_secrets_and_respects_the_strategy(
    configured: httpx.AsyncClient,
) -> None:
    content = await export_all(configured)
    await configured.put(f"{API}/providers/alpha", json={"config": {"marketplace": "us"}})
    await configured.put(f"{API}/settings", json={"currency": "GBP"})

    skipped = await import_ok(configured, content, include_settings=True, strategy="skip")
    assert skipped["settings_imported"] == {"provider_settings": 0, "settings": 0, "dashboards": 0}
    assert (await configured.get(f"{API}/settings")).json()["currency"] == "GBP"

    await import_ok(configured, content, include_settings=True, strategy="update")
    assert (await configured.get(f"{API}/settings")).json()["currency"] == "USD"
    alpha = next(
        p for p in (await configured.get(f"{API}/providers")).json() if p["key"] == "alpha"
    )
    assert alpha["config"] == {"marketplace": "de"}
    assert alpha["has_secrets"] == {"api_key": True}  # the local key survived


async def test_dry_run_reports_settings_without_writing(
    configured: httpx.AsyncClient, engine: AsyncEngine
) -> None:
    content = await export_all(configured)
    await reset_settings(configured, engine)
    result = await import_ok(configured, content, include_settings=True, dry_run=True)
    assert result["settings_imported"]["settings"] == 2
    assert (await configured.get(f"{API}/settings")).json()["currency"] == "EUR"


NOTE_WIDGET = {
    "type": "text",
    "id": "note",
    "layout": {"x": 0, "y": 0, "w": 4, "h": 2},
    "viz": {"markdown": "Hello"},
}
BAD_IDS = [f"2222222{n}-2222-4222-8222-222222222222" for n in range(3)]


@pytest.fixture
async def dashboards_table(engine: AsyncEngine) -> AsyncIterator[None]:
    """The analytics module owns ``dashboards``; make sure a compatible one exists for the test."""
    async with engine.begin() as conn:
        existed = await conn.scalar(text("SELECT to_regclass('public.dashboards') IS NOT NULL"))
        await conn.execute(
            text(
                "CREATE TABLE IF NOT EXISTS dashboards (id uuid PRIMARY KEY, name text NOT NULL, "
                "definition jsonb NOT NULL DEFAULT '{}', position int NOT NULL DEFAULT 0, "
                "created_at timestamptz NOT NULL DEFAULT now(), "
                "updated_at timestamptz NOT NULL DEFAULT now())"
            )
        )
        await conn.execute(
            text("DELETE FROM dashboards WHERE id = '11111111-1111-4111-8111-111111111111'")
        )
    yield
    async with engine.begin() as conn:
        if existed:
            await conn.execute(
                text("DELETE FROM dashboards WHERE id = '11111111-1111-4111-8111-111111111111'")
            )
        else:
            await conn.execute(text("DROP TABLE dashboards"))


async def test_dashboards_travel_when_the_table_exists(
    auth: httpx.AsyncClient, engine: AsyncEngine, dashboards_table: None
) -> None:
    dash_id = "11111111-1111-4111-8111-111111111111"
    async with engine.begin() as conn:
        await conn.execute(
            text("INSERT INTO dashboards (id, name, definition) VALUES (:i, 'Mine', :d)"),
            {"i": dash_id, "d": json.dumps({"widgets": [NOTE_WIDGET]})},
        )
    content = await export_all(auth)
    exported = documents(content)["dashboards.json"]
    assert dash_id in {row["id"] for row in exported}

    async with engine.begin() as conn:
        await conn.execute(text("DELETE FROM dashboards WHERE id = :i"), {"i": dash_id})
    assert (await import_ok(auth, content))["settings_imported"] is None
    result = await import_ok(auth, content, include_settings=True)
    assert result["settings_imported"]["dashboards"] >= 1
    async with engine.begin() as conn:
        row = (
            await conn.execute(
                text("SELECT name, definition FROM dashboards WHERE id = :i"), {"i": dash_id}
            )
        ).one()
    assert row.name == "Mine" and row.definition["widgets"][0]["viz"] == NOTE_WIDGET["viz"]
    again = await import_ok(auth, content, include_settings=True)
    assert again["settings_imported"]["dashboards"] == 0  # idempotent


async def test_a_dashboard_row_the_api_would_refuse_is_not_restored(
    auth: httpx.AsyncClient, anonymous: httpx.AsyncClient
) -> None:
    """A restored row must never break the public dashboards list: rows that fail the same
    validation as the dashboards API are skipped (the valid ones are still restored)."""
    from tests.transfer_support import build_archive

    meta = {"created_at": "2026-01-01T00:00:00+00:00", "updated_at": "2026-01-01T00:00:00+00:00"}
    rows = [
        {"id": BAD_IDS[0], "name": "Bad widget", "position": 98, **meta,
         "definition": {"widgets": [{"type": "no-such-widget"}]}},
        {"id": BAD_IDS[1], "name": "Unknown key", "position": 99, **meta,
         "definition": {"widgets": [], "colour": "red"}},
        {"id": BAD_IDS[2], "name": "Good", "position": 97, **meta,
         "definition": {"widgets": [NOTE_WIDGET]}},
    ]  # fmt: skip
    archive = build_archive(
        [{"title": "Fine"}], extra={"dashboards.json": json.dumps(rows).encode()}
    )
    result = await import_ok(auth, archive, include_settings=True)
    assert result["settings_imported"]["dashboards"] == 1
    reported = [e["message"] for e in result["errors"]]
    assert len(reported) == 2 and "'Bad widget'" in reported[0] and "'Unknown key'" in reported[1]
    listing = await anonymous.get(f"{API}/dashboards")
    assert listing.status_code == 200, listing.text
    names = {d["name"] for d in listing.json()}
    assert "Good" in names and not names & {"Bad widget", "Unknown key"}
    valid, refused = check_dashboards(rows)
    assert [row["name"] for row in valid] == ["Good"]
    assert "no-such-widget" in refused[0].message and "colour" in refused[1].message


async def test_invalid_settings_documents_are_ignored(auth: httpx.AsyncClient) -> None:
    from tests.transfer_support import build_archive

    archive = build_archive(
        [{"title": "Fine"}],
        extra={"provider_settings.json": b'{"not": "a list"}', "settings.json": b"[1, 2]"},
    )
    response = await import_archive(auth, archive, include_settings="true")
    assert response.status_code == 200
    assert response.json()["settings_imported"] == {
        "provider_settings": 0,
        "settings": 0,
        "dashboards": 0,
    }


async def test_values_the_settings_screen_would_refuse_are_not_restored(
    configured: httpx.AsyncClient,
) -> None:
    from tests.transfer_support import build_archive

    settings = {"currency": "euro", "locale": "x", "ui.default_view": "grid", "ui.columns": []}
    providers = [
        {"key": "alpha", "priority": "high"},
        {"key": "alpha", "priority": 10**12},
        {"key": "alpha", "enabled": "false"},
        {"key": "ghost", "priority": 1},
        {"key": "beta", "config": {"x": 1}, "priority": 7},
    ]
    archive = build_archive(
        [{"title": "Fine"}],
        extra={
            "settings.json": json.dumps(settings).encode(),
            "provider_settings.json": json.dumps(providers).encode(),
        },
    )
    response = await import_archive(configured, archive, include_settings="true", strategy="update")
    assert response.status_code == 200, response.text
    assert response.json()["settings_imported"] == {
        "provider_settings": 1,  # only beta: valid, and a provider this build has
        "settings": 0,
        "dashboards": 0,
    }
    shown = await configured.get(f"{API}/settings")
    assert shown.status_code == 200  # the public settings still load
    assert shown.json()["currency"] == "USD"
    names = {p["key"]: p for p in (await configured.get(f"{API}/providers")).json()}
    assert "ghost" not in names and names["alpha"]["priority"] == 5
    assert names["beta"]["priority"] == 7 and names["beta"]["config"] == {}


async def test_restored_currency_is_normalised_like_in_the_settings_screen(
    configured: httpx.AsyncClient,
) -> None:
    from tests.transfer_support import build_archive

    archive = build_archive(
        [{"title": "Fine"}], extra={"settings.json": json.dumps({"currency": "gbp"}).encode()}
    )
    result = await import_ok(configured, archive, include_settings=True, strategy="update")
    assert result["settings_imported"]["settings"] == 1
    assert (await configured.get(f"{API}/settings")).json()["currency"] == "GBP"


async def books_total(http: httpx.AsyncClient) -> int:
    return (await http.get(f"{API}/books", params={"limit": 1})).json()["total"]


async def test_unreadable_settings_document_fails_before_any_book_is_written(
    auth: httpx.AsyncClient,
) -> None:
    from tests.transfer_support import build_archive

    for name in ("settings.json", "provider_settings.json"):
        archive = build_archive([{"title": "Never written"}], extra={name: b"{not json"})
        before = await books_total(auth)
        response = await import_archive(auth, archive, include_settings="true")
        assert response.status_code == 422, response.text
        assert response.json()["error"]["code"] == "invalid_archive"
        assert await books_total(auth) == before  # the archive failed: nothing was written


async def test_settings_documents_are_not_read_unless_asked(auth: httpx.AsyncClient) -> None:
    from tests.transfer_support import build_archive

    archive = build_archive([{"title": "Fine"}], extra={"settings.json": b"{not json"})
    result = await import_ok(auth, archive)
    assert result["imported"] == 1 and result["settings_imported"] is None


async def test_importing_twice_with_settings_is_idempotent(
    configured: httpx.AsyncClient, engine: AsyncEngine
) -> None:
    content = await export_all(configured)
    await reset_settings(configured, engine)
    first = await import_ok(configured, content, include_settings=True)
    second = await import_ok(configured, content, include_settings=True)
    assert second["imported"] == 0 and second["settings_imported"] == {
        "provider_settings": 0,
        "settings": 0,
        "dashboards": 0,
    }
    assert first["settings_imported"]["settings"] == 2
