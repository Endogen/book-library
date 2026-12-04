"""Provider settings API over a plug-in registry (real providers are registered elsewhere)."""

from collections.abc import AsyncIterator
from dataclasses import dataclass, field
from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy.ext.asyncio import AsyncSession

from booklib.providers.base import Capability, ConfigField, ProviderConfig
from booklib.providers.registry import ProviderRegistry
from booklib.schemas.candidate import BookCandidate
from booklib.services import providers as provider_service
from booklib.services.lookup import select_states

API = "/api/v1/providers"


@dataclass
class FakeProvider:
    key: str
    name: str
    default_priority: int = 100
    capabilities: frozenset[Capability] = frozenset({Capability.metadata})
    config_schema: tuple[ConfigField, ...] = ()
    calls: list[str] = field(default_factory=list)

    async def lookup_barcode(self, code: str, config: ProviderConfig) -> None:
        return None

    async def search_text(
        self, title: str, author: str | None, config: ProviderConfig
    ) -> list[BookCandidate]:
        return []

    async def fetch_price(self, code: str, config: ProviderConfig) -> None:
        return None


ALPHA = FakeProvider(
    "alpha",
    "Alpha",
    default_priority=10,
    capabilities=frozenset({Capability.metadata, Capability.price}),
    config_schema=(
        ConfigField("api_key", "API key", secret=True, required=True),
        ConfigField("marketplace", "Marketplace", secret=False, required=False),
    ),
)
BETA = FakeProvider("beta", "Beta", default_priority=20, capabilities=frozenset(Capability))
GAMMA = FakeProvider("gamma", "Gamma", default_priority=30)


@pytest.fixture
async def registry(app: FastAPI) -> AsyncIterator[ProviderRegistry]:
    fresh = ProviderRegistry()
    for provider in (BETA, GAMMA, ALPHA):  # registration order differs from priority order
        fresh.register(provider)
    app.state.provider_registry = fresh
    yield fresh


async def listing(http: httpx.AsyncClient) -> dict[str, dict[str, Any]]:
    response = await http.get(API)
    assert response.status_code == 200
    return {p["key"]: p for p in response.json()}


async def test_empty_registry_lists_nothing(client: httpx.AsyncClient, app: FastAPI) -> None:
    app.state.provider_registry = ProviderRegistry()
    response = await client.get(API)
    assert response.status_code == 200
    assert response.json() == []


async def test_listing_shape_and_ordering(
    anonymous: httpx.AsyncClient, registry: ProviderRegistry
) -> None:
    response = await anonymous.get(API)
    assert [p["key"] for p in response.json()] == ["alpha", "beta", "gamma"]  # by priority
    alpha = response.json()[0]
    assert alpha == {
        "key": "alpha",
        "name": "Alpha",
        "enabled": False,  # needs an API key first
        "is_default": False,
        "priority": 10,
        "configured": False,
        "capabilities": ["metadata", "price"],
        "config_schema": [
            {"field": "api_key", "label": "API key", "secret": True, "required": True},
            {"field": "marketplace", "label": "Marketplace", "secret": False, "required": False},
        ],
        "has_secrets": {"api_key": False},
        "config": {},
    }


async def test_keyless_providers_are_enabled_and_first_one_is_default(
    anonymous: httpx.AsyncClient, registry: ProviderRegistry
) -> None:
    providers = await listing(anonymous)
    assert providers["beta"]["enabled"] is True
    assert providers["beta"]["configured"] is True
    assert [k for k, p in providers.items() if p["is_default"]] == ["beta"]


async def test_updates_require_login(
    anonymous: httpx.AsyncClient, registry: ProviderRegistry
) -> None:
    assert (await anonymous.put(f"{API}/beta", json={"enabled": False})).status_code == 401


async def test_unknown_provider_and_invalid_payloads(
    auth: httpx.AsyncClient, registry: ProviderRegistry
) -> None:
    missing = await auth.put(f"{API}/nope", json={"enabled": True})
    assert missing.status_code == 404
    assert missing.json()["error"]["code"] == "provider_not_found"
    unknown_field = await auth.put(f"{API}/alpha", json={"config": {"password": "x"}})
    assert unknown_field.status_code == 422
    assert unknown_field.json()["error"]["code"] == "unknown_config_field"
    assert "api_key" in unknown_field.json()["error"]["message"]  # lists the valid fields
    assert (await auth.put(f"{API}/beta", json={"priority": -1})).status_code == 422
    assert (await auth.put(f"{API}/beta", json={"surprise": 1})).status_code == 422


async def test_secrets_are_stored_but_never_returned(
    auth: httpx.AsyncClient,
    anonymous: httpx.AsyncClient,
    registry: ProviderRegistry,
    session: AsyncSession,
) -> None:
    response = await auth.put(
        f"{API}/alpha", json={"config": {"api_key": "SECRET-123", "marketplace": "amazon.de"}}
    )
    assert response.status_code == 200
    body = response.json()
    assert body["has_secrets"] == {"api_key": True}
    assert body["configured"] is True
    assert body["config"] == {"marketplace": "amazon.de"}  # only non-secret values are echoed
    assert "SECRET-123" not in response.text
    assert "SECRET-123" not in (await anonymous.get(API)).text

    states = {s.provider.key: s for s in await provider_service.load_states(session, registry)}
    assert states["alpha"].config == {"api_key": "SECRET-123", "marketplace": "amazon.de"}


async def test_config_updates_merge_and_null_clears(
    auth: httpx.AsyncClient, registry: ProviderRegistry
) -> None:
    await auth.put(f"{API}/alpha", json={"config": {"api_key": "k", "marketplace": "amazon.de"}})
    merged = (await auth.put(f"{API}/alpha", json={"config": {"marketplace": "amazon.com"}})).json()
    assert merged["has_secrets"] == {"api_key": True}
    assert merged["config"] == {"marketplace": "amazon.com"}
    cleared = (await auth.put(f"{API}/alpha", json={"config": {"api_key": None}})).json()
    assert cleared["has_secrets"] == {"api_key": False}
    assert cleared["configured"] is False
    blank = (await auth.put(f"{API}/alpha", json={"config": {"marketplace": "  "}})).json()
    assert blank["config"] == {}


async def test_enable_disable_and_priority_reorders(
    auth: httpx.AsyncClient, registry: ProviderRegistry
) -> None:
    await auth.put(f"{API}/gamma", json={"enabled": False, "priority": 5})
    providers = (await auth.get(API)).json()
    assert [p["key"] for p in providers] == ["gamma", "alpha", "beta"]
    gamma = providers[0]
    assert gamma["enabled"] is False
    assert gamma["priority"] == 5


async def test_exactly_one_default_and_auto_enable(
    auth: httpx.AsyncClient, registry: ProviderRegistry
) -> None:
    await auth.put(f"{API}/gamma", json={"is_default": True})
    after_gamma = await listing(auth)
    assert [k for k, p in after_gamma.items() if p["is_default"]] == ["gamma"]

    await auth.put(f"{API}/alpha", json={"config": {"api_key": "k"}})
    switched = await auth.put(f"{API}/alpha", json={"is_default": True})
    assert switched.status_code == 200
    assert switched.json()["enabled"] is True  # becoming default enables the provider
    after_alpha = await listing(auth)
    assert [k for k, p in after_alpha.items() if p["is_default"]] == ["alpha"]


async def test_default_cannot_be_unset_or_disabled_directly(
    auth: httpx.AsyncClient, registry: ProviderRegistry
) -> None:
    await auth.put(f"{API}/beta", json={"is_default": True})
    for payload in ({"is_default": False}, {"enabled": False}):
        response = await auth.put(f"{API}/beta", json=payload)
        assert response.status_code == 422
        assert response.json()["error"]["code"] == "default_required"
    assert (await listing(auth))["beta"]["is_default"] is True


async def test_unconfigured_provider_cannot_be_enabled(
    auth: httpx.AsyncClient, registry: ProviderRegistry
) -> None:
    response = await auth.put(f"{API}/alpha", json={"enabled": True})
    assert response.status_code == 422
    assert response.json()["error"]["code"] == "provider_not_configured"
    await auth.put(f"{API}/alpha", json={"config": {"api_key": "k"}})
    assert (await auth.put(f"{API}/alpha", json={"enabled": True})).json()["enabled"] is True


async def test_runtime_helpers_for_the_lookup_layer(
    auth: httpx.AsyncClient, registry: ProviderRegistry, session: AsyncSession
) -> None:
    await auth.put(f"{API}/gamma", json={"priority": 1})
    await auth.put(f"{API}/beta", json={"is_default": True})
    enabled, concurrent = await select_states(session, registry, None, Capability.metadata)
    assert [p.provider.key for p in enabled] == ["beta", "gamma"]  # default first, then priority
    assert not concurrent
    assert await provider_service.default_provider_key(session, registry) == "beta"


def test_registry_rejects_duplicate_keys_and_supports_replace() -> None:
    registry = ProviderRegistry()
    registry.register(ALPHA)
    with pytest.raises(ValueError, match="already registered"):
        registry.register(ALPHA)
    replacement = FakeProvider("alpha", "Alpha v2")
    registry.register(replacement, replace=True)
    assert registry.get("alpha") is replacement
    assert [p.key for p in registry.all()] == ["alpha"]
    assert registry.get("missing") is None
