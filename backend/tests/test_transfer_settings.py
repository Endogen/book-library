"""Whole-collection exports carry settings (never secrets); imports restore them on request."""

import json
from collections.abc import AsyncIterator
from dataclasses import dataclass, field

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncEngine

from booklib.providers.base import Capability, ConfigField
from booklib.providers.registry import ProviderRegistry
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

    async def lookup_barcode(self, code: str, config: dict[str, str]) -> None:
        return None

    async def search_text(self, title: str, author: str | None, config: dict[str, str]) -> list:
        return []

    async def fetch_price(self, code: str, config: dict[str, str]) -> None:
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


def documents(content: bytes) -> dict[str, object]:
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
            {"i": dash_id, "d": json.dumps({"widgets": [{"type": "kpi"}]})},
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
    assert row.name == "Mine" and row.definition == {"widgets": [{"type": "kpi"}]}
    again = await import_ok(auth, content, include_settings=True)
    assert again["settings_imported"]["dashboards"] == 0  # idempotent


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
