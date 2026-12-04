"""POST /providers/{key}/test: connectivity check with a known ISBN, never leaking secrets."""

from collections.abc import Coroutine
from typing import Any

import httpx

from tests.providers.support import ISBN, FakeWeb
from tests.providers.test_openlibrary import OL, mock_crime_and_punishment

SECRET = "super-secret-isbndb-key"


def check(http: httpx.AsyncClient, key: str) -> Coroutine[Any, Any, httpx.Response]:
    return http.post(f"/api/v1/providers/{key}/test")


async def test_requires_login(anonymous: httpx.AsyncClient) -> None:
    assert (await check(anonymous, "openlibrary")).status_code == 401


async def test_unknown_provider_is_404(auth: httpx.AsyncClient) -> None:
    response = await check(auth, "nope")
    assert response.status_code == 404
    assert response.json()["error"]["code"] == "provider_not_found"


async def test_working_provider_reports_what_it_found(
    auth: httpx.AsyncClient, web: FakeWeb
) -> None:
    mock_crime_and_punishment(web)
    response = await check(auth, "openlibrary")
    assert response.status_code == 200
    assert response.json() == {"ok": True, "message": "OK: found 'Crime and punishment'"}
    assert web.requests[0].url.params["bibkeys"] == f"ISBN:{ISBN}"


async def test_reachable_provider_without_the_test_book_is_still_ok(
    auth: httpx.AsyncClient, web: FakeWeb
) -> None:
    web.on(f"{OL}/api/books", json_body={})
    body = (await check(auth, "openlibrary")).json()
    assert body["ok"] is True
    assert "not found" in body["message"]


async def test_failures_are_reported_as_ok_false_not_as_http_errors(
    auth: httpx.AsyncClient, web: FakeWeb
) -> None:
    web.on("https://www.googleapis.com/books/v1/volumes", status=429, json_body={})
    response = await check(auth, "googlebooks")
    assert response.status_code == 200
    assert response.json()["ok"] is False
    assert "429" in response.json()["message"]


async def test_missing_credentials_are_explained_without_calling_the_provider(
    auth: httpx.AsyncClient, web: FakeWeb
) -> None:
    body = (await check(auth, "isbndb")).json()
    assert body == {"ok": False, "message": "Missing required settings: API key"}
    assert web.requests == []


async def test_a_configured_but_disabled_provider_can_be_tested_and_never_leaks_its_key(
    auth: httpx.AsyncClient, web: FakeWeb
) -> None:
    web.on(
        f"https://api2.isbndb.com/book/{ISBN}",
        status=401,
        json_body={"errorMessage": f"Invalid key {SECRET}"},
    )
    await auth.put(
        "/api/v1/providers/isbndb", json={"enabled": False, "config": {"api_key": SECRET}}
    )
    response = await check(auth, "isbndb")
    assert response.status_code == 200
    assert response.json()["ok"] is False
    assert "rejected the credentials" in response.json()["message"]
    assert SECRET not in response.text
    assert web.requests[0].headers["authorization"] == SECRET  # it was really used
