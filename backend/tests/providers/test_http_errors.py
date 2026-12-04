"""Every httpx failure becomes a ``ProviderError`` with a clear, secret-free message (never the
catch-all "Unexpected provider failure")."""

from collections.abc import Callable

import httpx
import pytest

from tests.providers.support import ISBN, FakeWeb

GB = "https://www.googleapis.com/books/v1/volumes"
BARCODE = "/api/v1/lookup/barcode/"


def fails_with(error: Exception) -> Callable[[httpx.Request], httpx.Response]:
    def handler(request: httpx.Request) -> httpx.Response:
        raise error

    return handler


@pytest.mark.parametrize(
    ("error", "message"),
    [
        (httpx.DecodingError("bad gzip"), "could not be decoded"),
        (httpx.TooManyRedirects("loop"), "redirected too many times"),
        (httpx.ReadTimeout("slow"), "did not answer in time"),
        (httpx.ConnectError("down"), "Could not connect"),
    ],
)
async def test_http_failures_are_reported_with_a_clear_message(
    auth: httpx.AsyncClient, web: FakeWeb, error: Exception, message: str
) -> None:
    web.on(GB, handler=fails_with(error))
    response = await auth.get(f"{BARCODE}{ISBN}", params={"provider": "googlebooks"})
    result = response.json()["results"][0]
    assert result["ok"] is False
    assert message in result["error"]
    assert "Unexpected" not in result["error"]
