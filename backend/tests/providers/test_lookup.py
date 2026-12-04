"""Barcode / text lookup across providers: default + fallback, ``all``, isolation, cache, retry."""

import asyncio

import httpx
import pytest
from fastapi import FastAPI

from booklib.providers.base import Capability
from booklib.providers.builtin import build_builtin_registry
from booklib.providers.http import ProviderHttp
from booklib.schemas.candidate import BookCandidate
from tests.helpers import create_book
from tests.providers.support import ISBN, FakeWeb, Route, response

BARCODE = "/api/v1/lookup/barcode/"
OL = "https://openlibrary.org"
GB = "https://www.googleapis.com/books/v1/volumes"
SRU = "https://services.dnb.de/sru/dnb"
TITLE = "Crime and punishment"


def ol_hit(web: FakeWeb) -> Route:
    return web.on(f"{OL}/api/books", file="openlibrary_data_9780140449136.json")


def gb_hit(web: FakeWeb) -> Route:
    return web.on(GB, file="googlebooks_isbn_9780140449136.json")


def providers_of(body: dict) -> list[str]:
    return [r["provider"] for r in body["results"]]


async def test_default_provider_alone_answers_when_it_has_a_hit(
    client: httpx.AsyncClient, web: FakeWeb
) -> None:
    ol_hit(web)
    gb = gb_hit(web)
    body = (await client.get(f"{BARCODE}{ISBN}")).json()
    assert providers_of(body) == ["openlibrary"]
    assert body["default_provider"] == "openlibrary"
    assert body["code"] == ISBN
    assert body["normalised_code"] == ISBN
    assert body["duplicate_book_id"] is None
    assert gb.calls == []


async def test_falls_back_to_the_next_provider_by_priority_when_default_has_no_hit(
    client: httpx.AsyncClient, web: FakeWeb
) -> None:
    web.on(f"{OL}/api/books", json_body={})
    gb_hit(web)
    body = (await client.get(f"{BARCODE}{ISBN}")).json()
    assert providers_of(body) == ["openlibrary", "googlebooks"]
    assert body["results"][0]["candidate"] is None
    assert body["results"][1]["candidate"]["title"] == "Crime and Punishment"


async def test_falls_back_when_the_default_provider_fails(
    client: httpx.AsyncClient, web: FakeWeb
) -> None:
    web.on(f"{OL}/api/books", status=500)
    gb_hit(web)
    body = (await client.get(f"{BARCODE}{ISBN}")).json()
    assert [r["ok"] for r in body["results"]] == [False, True]
    assert "500" in body["results"][0]["error"]


async def test_all_providers_queried_and_one_failure_does_not_break_the_others(
    client: httpx.AsyncClient, web: FakeWeb
) -> None:
    ol_hit(web)
    web.on(GB, file="googlebooks_quota_429.json", status=429)
    web.on(SRU, file="dnb_9783446234130.xml")
    body = (await client.get(f"{BARCODE}{ISBN}", params={"provider": "all"})).json()
    by_provider = {r["provider"]: r for r in body["results"]}
    assert set(by_provider) == {
        "openlibrary",
        "googlebooks",
        "dnb",
    }  # keyed ones are not configured
    assert by_provider["openlibrary"]["ok"] is True
    assert by_provider["openlibrary"]["candidate"]["title"] == TITLE
    assert by_provider["googlebooks"]["ok"] is False
    assert by_provider["googlebooks"]["candidate"] is None
    assert by_provider["googlebooks"]["error"]
    assert by_provider["dnb"]["ok"] is True  # answered (a record for a different edition code)


async def test_all_includes_configured_keyed_providers_and_skips_disabled_ones(
    auth: httpx.AsyncClient, web: FakeWeb
) -> None:
    ol_hit(web)
    gb_hit(web)
    web.on("https://api2.isbndb.com/book/" + ISBN, file="isbndb_book_9780140449136.json")
    await auth.put("/api/v1/providers/isbndb", json={"enabled": True, "config": {"api_key": "k"}})
    await auth.put("/api/v1/providers/dnb", json={"enabled": False})
    body = (await auth.get(f"{BARCODE}{ISBN}", params={"provider": "all"})).json()
    assert sorted(providers_of(body)) == ["googlebooks", "isbndb", "openlibrary"]


async def test_all_returns_a_merged_candidate_with_field_provenance(
    client: httpx.AsyncClient, web: FakeWeb
) -> None:
    ol_hit(web)
    gb_hit(web)
    web.on(SRU, file="dnb_no_records.xml")
    body = (await client.get(f"{BARCODE}{ISBN}", params={"provider": "all"})).json()
    merged = body["merged"]
    sources = merged["field_sources"]
    assert merged["title"] == TITLE  # default provider (openlibrary) preferred
    assert sources["title"] == "openlibrary"
    assert sources["page_count"] == "openlibrary"
    assert merged["page_count"] == 671
    assert merged["publisher"] == "Penguin"
    assert sources["publisher"] == "openlibrary"
    assert sources["isbn10"] == "openlibrary"


async def test_a_hanging_provider_times_out_without_blocking_the_rest(
    client: httpx.AsyncClient, web: FakeWeb, app: FastAPI
) -> None:
    class Hanging:
        key = "hanging"
        name = "Hanging"
        default_priority = 5
        capabilities = frozenset({Capability.metadata})
        config_schema = ()

        async def lookup_barcode(self, code: str, config: dict) -> BookCandidate | None:
            await asyncio.sleep(30)
            return None

        async def search_text(self, title: str, author: str | None, config: dict) -> list:
            return []

        async def fetch_price(self, code: str, config: dict) -> None:
            return None

    app.state.provider_registry.register(Hanging())
    app.state.settings.provider_timeout_s = 0.2
    ol_hit(web)
    web.on(GB, status=404)
    web.on(SRU, file="dnb_no_records.xml")
    body = (await client.get(f"{BARCODE}{ISBN}", params={"provider": "all"})).json()
    by_provider = {r["provider"]: r for r in body["results"]}
    assert by_provider["hanging"]["ok"] is False
    assert "did not answer within 0.2 s" in by_provider["hanging"]["error"]
    assert by_provider["openlibrary"]["ok"] is True


async def test_a_crashing_provider_is_reported_without_details(
    client: httpx.AsyncClient, web: FakeWeb, app: FastAPI
) -> None:
    class Crashing:
        key = "crashing"
        name = "Crashing"
        default_priority = 5
        capabilities = frozenset({Capability.metadata})
        config_schema = ()

        async def lookup_barcode(self, code: str, config: dict) -> BookCandidate | None:
            raise RuntimeError("secret internals /home/x/key")

        async def search_text(self, title: str, author: str | None, config: dict) -> list:
            return []

        async def fetch_price(self, code: str, config: dict) -> None:
            return None

    app.state.provider_registry.register(Crashing())
    ol_hit(web)
    body = (await client.get(f"{BARCODE}{ISBN}", params={"provider": "crashing"})).json()
    result = body["results"][0]
    assert result["ok"] is False
    assert result["error"] == "Unexpected provider failure (RuntimeError)"


async def test_barcode_is_validated_and_normalised(client: httpx.AsyncClient, web: FakeWeb) -> None:
    route = ol_hit(web)
    bad = await client.get(f"{BARCODE}9780140449135")  # wrong check digit
    assert bad.status_code == 422
    assert bad.json()["error"]["code"] == "invalid_barcode"
    ok = await client.get(f"{BARCODE}0-14-044913-2")  # ISBN-10 with hyphens
    assert ok.status_code == 200
    assert ok.json()["normalised_code"] == ISBN
    assert ok.json()["code"] == "0-14-044913-2"
    assert route.calls[0].url.params["bibkeys"] == f"ISBN:{ISBN}"


async def test_duplicate_book_id_is_reported_when_the_barcode_is_owned(
    auth: httpx.AsyncClient, web: FakeWeb
) -> None:
    ol_hit(web)
    book = await create_book(auth, title="My copy", barcode=ISBN)
    body = (await auth.get(f"{BARCODE}{ISBN}")).json()
    assert body["duplicate_book_id"] == book["id"]


async def test_unknown_unconfigured_and_unsupported_provider_choices(
    client: httpx.AsyncClient,
) -> None:
    unknown = await client.get(f"{BARCODE}{ISBN}", params={"provider": "nope"})
    assert unknown.status_code == 404
    assert unknown.json()["error"]["code"] == "provider_not_found"
    unconfigured = await client.get(f"{BARCODE}{ISBN}", params={"provider": "hardcover"})
    assert unconfigured.status_code == 422
    assert unconfigured.json()["error"]["code"] == "provider_not_configured"


async def test_the_chosen_default_provider_is_asked_first(
    auth: httpx.AsyncClient, web: FakeWeb
) -> None:
    ol = ol_hit(web)
    gb = gb_hit(web)
    await auth.put("/api/v1/providers/googlebooks", json={"is_default": True})
    body = (await auth.get(f"{BARCODE}{ISBN}")).json()
    assert body["default_provider"] == "googlebooks"
    assert providers_of(body) == ["googlebooks"]
    assert ol.calls == []
    assert len(gb.calls) == 1


async def test_identical_lookups_are_served_from_the_cache(
    client: httpx.AsyncClient, web: FakeWeb
) -> None:
    route = ol_hit(web)
    first = (await client.get(f"{BARCODE}{ISBN}")).json()
    second = (await client.get(f"{BARCODE}{ISBN}")).json()
    assert first["results"] == second["results"]
    assert len(route.calls) == 1


async def test_transient_upstream_errors_are_retried_with_backoff(
    client: httpx.AsyncClient, web: FakeWeb
) -> None:
    route = web.on(
        f"{OL}/api/books",
        status=503,
        then=[response(429, headers={"retry-after": "2"}), response(200, json={})],
    )
    body = (await client.get(f"{BARCODE}{ISBN}", params={"provider": "openlibrary"})).json()
    assert body["results"][0]["ok"] is True
    assert len(route.calls) == 3
    assert web.sleeps == [0.5, 2.0]  # backoff, then the server's Retry-After


async def test_client_errors_are_not_retried(client: httpx.AsyncClient, web: FakeWeb) -> None:
    route = web.on(f"{OL}/api/books", status=400, text="bad")
    body = (await client.get(f"{BARCODE}{ISBN}", params={"provider": "openlibrary"})).json()
    assert body["results"][0]["ok"] is False
    assert len(route.calls) == 1


async def test_oversized_responses_are_refused(client: httpx.AsyncClient, web: FakeWeb) -> None:
    web.on(f"{OL}/api/books", content=b"x" * 3_000_000)
    body = (await client.get(f"{BARCODE}{ISBN}", params={"provider": "openlibrary"})).json()
    assert body["results"][0]["ok"] is False
    assert "too large" in body["results"][0]["error"]


async def test_requests_to_one_provider_are_spaced_out(
    client: httpx.AsyncClient, web: FakeWeb, app: FastAPI
) -> None:
    http = ProviderHttp(transport=web.transport, sleep=web.sleep, clock=lambda: 100.0)
    app.state.provider_registry = build_builtin_registry(http)
    web.on(f"{OL}/api/books", json_body={})
    other = "9783446234130"
    await client.get(f"{BARCODE}{ISBN}", params={"provider": "openlibrary"})
    assert web.sleeps == []  # first request goes straight out
    await client.get(f"{BARCODE}{other}", params={"provider": "openlibrary"})
    assert web.sleeps == [pytest.approx(0.2)]  # Open Library's minimum gap
    await http.aclose()


async def test_text_lookup_falls_back_and_ranks_by_confidence(
    client: httpx.AsyncClient, web: FakeWeb
) -> None:
    web.on(f"{OL}/search.json", json_body={"docs": []})
    web.on(GB, file="googlebooks_search_crime.json")
    response_ = await client.get(
        "/api/v1/lookup/text", params={"title": "CRIME AND PUNISHMNT", "author": "dostoevski"}
    )
    body = response_.json()
    assert [g["provider"] for g in body["results"]] == ["openlibrary", "googlebooks"]
    assert body["results"][0]["candidates"] == []
    confidences = [c["confidence"] for c in body["results"][1]["candidates"]]
    assert confidences == sorted(confidences, reverse=True)
    assert confidences[0] > 0.8
    assert body["results"][1]["candidates"][0]["title"] == "Crime and Punishment"


async def test_text_lookup_all_runs_every_searchable_provider(
    client: httpx.AsyncClient, web: FakeWeb
) -> None:
    web.on(f"{OL}/search.json", file="openlibrary_search_crime.json")
    web.on(GB, status=500)
    web.on(SRU, file="dnb_search_tolkien.xml")
    body = (
        await client.get(
            "/api/v1/lookup/text", params={"title": "Crime and Punishment", "provider": "all"}
        )
    ).json()
    groups = {g["provider"]: g for g in body["results"]}
    assert set(groups) == {"openlibrary", "googlebooks", "dnb"}
    assert groups["googlebooks"]["ok"] is False
    assert groups["openlibrary"]["candidates"]
    assert len(groups["openlibrary"]["candidates"]) <= 10


async def test_text_lookup_requires_a_title(client: httpx.AsyncClient) -> None:
    assert (await client.get("/api/v1/lookup/text")).status_code == 422
    assert (await client.get("/api/v1/lookup/text", params={"title": ""})).status_code == 422


# ---- owner-only: lookups spend the owner's provider quota (decided 2026-12-02)


async def test_lookup_routes_need_login_but_provider_list_stays_public(
    anonymous: httpx.AsyncClient,
) -> None:
    barcode = await anonymous.get(f"{BARCODE}{ISBN}")
    text = await anonymous.get("/api/v1/lookup/text", params={"title": "Dune"})
    assert [barcode.status_code, text.status_code] == [401, 401]
    assert barcode.json()["error"]["code"] == "unauthorized"
    assert (await anonymous.get("/api/v1/providers")).status_code == 200


async def test_lookup_accepts_an_api_token(
    auth: httpx.AsyncClient, anonymous: httpx.AsyncClient, web: FakeWeb
) -> None:
    ol_hit(web)
    created = await auth.post("/api/v1/tokens", json={"name": "agent"})
    headers = {"Authorization": f"Bearer {created.json()['token']}"}
    assert (await anonymous.get(f"{BARCODE}{ISBN}", headers=headers)).status_code == 200
    bad = {"Authorization": "Bearer cdx_wrong"}
    assert (await anonymous.get(f"{BARCODE}{ISBN}", headers=bad)).status_code == 401
