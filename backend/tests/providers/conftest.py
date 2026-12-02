"""Provider tests run the real providers against a fake web (no network)."""

from collections.abc import AsyncIterator

import httpx
import pytest
from fastapi import FastAPI

from booklib.providers.builtin import build_builtin_registry
from booklib.providers.http import ProviderHttp
from booklib.services.remote_fetch import RemoteFetcher
from tests.conftest import ADMIN_PASSWORD, client_for
from tests.providers.support import FakeWeb

PUBLIC_IP = "93.184.216.34"


async def public_resolver(host: str) -> list[str]:
    return [PUBLIC_IP]


@pytest.fixture
def web() -> FakeWeb:
    return FakeWeb()


@pytest.fixture
def provider_http(web: FakeWeb) -> ProviderHttp:
    return ProviderHttp(transport=web.transport, sleep=web.sleep, min_interval_scale=0)


def install_fakes(app: FastAPI, web: FakeWeb, provider_http: ProviderHttp) -> None:
    """Swap an app's registry and cover fetcher for ones wired to the fake web."""
    app.state.provider_registry = build_builtin_registry(provider_http)
    app.state.provider_http = provider_http
    app.state.remote_fetcher = RemoteFetcher(resolver=public_resolver, transport=web.transport)


@pytest.fixture(autouse=True)
async def builtin_providers(
    app: FastAPI, web: FakeWeb, provider_http: ProviderHttp
) -> AsyncIterator[None]:
    install_fakes(app, web, provider_http)
    yield
    await provider_http.aclose()


@pytest.fixture
async def client(app: FastAPI) -> AsyncIterator[httpx.AsyncClient]:
    """The owner: lookups are owner-only. Use ``anonymous`` for logged-out behaviour."""
    async with client_for(app) as http:
        response = await http.post("/api/v1/auth/login", json={"password": ADMIN_PASSWORD})
        assert response.status_code == 200
        yield http
