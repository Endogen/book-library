"""Normalisation rules every provider relies on (pure functions) and the shared HTTP cache."""

from typing import Any

import httpx
import pytest

from booklib.models.enums import Binding
from booklib.providers.http import ProviderError, ProviderHttp
from booklib.providers.normalise import (
    binding_of,
    clean_authors,
    clean_categories,
    language_code,
    make_candidate,
    money,
    page_count,
    published_date,
)
from booklib.schemas.candidate import BookCandidate
from tests.providers.support import FakeWeb


@pytest.mark.parametrize(
    ("raw", "expected"),
    [
        ("en", "en"),
        ("eng", "en"),
        ("ger", "de"),
        ("deu", "de"),
        ("de-DE", "de"),
        ("/languages/fre", "fr"),
        ("German", "de"),
        ("Deutsch", "de"),
        ("xx", None),
        ("", None),
        (None, None),
        (42, None),
    ],
)
def test_language_codes_become_iso_639_1(raw: object, expected: str | None) -> None:
    assert language_code(raw) == expected


@pytest.mark.parametrize(
    ("raw", "expected"),
    [
        ("2003", "2003"),
        (2003, "2003"),
        ("2003-05", "2003-05"),
        ("2003-05-12", "2003-05-12"),
        ("2003-02-27T00:00:01Z", "2003-02-27"),
        ("[2010]", "2010"),
        ("c2010", "2010"),
        ("May 12, 2003", "2003-05-12"),
        ("12 May 2003", "2003-05-12"),
        ("Mai 2003", "2003-05"),
        ("September 1997", "1997-09"),
        ("2003-13-45", "2003"),  # impossible month/day: keep what is certain
        ("2010 [i.e. 2011]", "2010"),
        ("sometime", None),
        ("", None),
        (None, None),
    ],
)
def test_dates_keep_their_precision_and_drop_what_is_uncertain(
    raw: object, expected: str | None
) -> None:
    assert published_date(raw) == expected


@pytest.mark.parametrize(
    ("raw", "expected"),
    [
        (671, 671),
        ("xxxiv, 671 p. ;", 671),
        ("0", None),
        (0, None),
        (True, None),
        (None, None),
        ("none", None),
        (10**6, None),
    ],
)
def test_page_counts_are_positive_integers(raw: object, expected: int | None) -> None:
    assert page_count(raw) == expected


def test_authors_are_first_last_deduplicated_and_et_al_is_dropped() -> None:
    names = ["Tolkien, J.R.R.", "J.R.R.  Tolkien", "et al.", "", "Jane Doe", 7]
    assert clean_authors(names) == ["J.R.R. Tolkien", "Jane Doe"]


def test_categories_are_split_title_cased_deduplicated_and_capped() -> None:
    raw = ["Fiction / Classics", "fiction", "open_syllabus_project", "1999", "x" * 80, 5]
    raw += [f"topic {i}" for i in range(12)]
    categories = clean_categories(raw)
    assert categories[:2] == ["Fiction", "Classics"]
    assert len(categories) == 8
    assert "Topic 0" in categories
    assert "open_syllabus_project" not in categories


def test_title_case_keeps_existing_capitals() -> None:
    assert clean_categories(["science fiction & NASA", "iPhone apps"]) == [
        "Science Fiction & NASA",
        "iPhone Apps",
    ]


@pytest.mark.parametrize(
    ("raw", "expected"),
    [
        ("Hardcover", Binding.hardcover),
        ("Pp.", Binding.hardcover),
        ("Paperback", Binding.paperback),
        ("broschiert : EUR 16.00", Binding.paperback),
        ("Kindle Edition", Binding.ebook),
        ("Online-Ressource, 208 Seiten", Binding.ebook),
        ("Audio CD", Binding.audiobook),
        ("Library Binding", Binding.other),
        ("", None),
        (None, None),
    ],
)
def test_bindings(raw: object, expected: Binding | None) -> None:
    assert binding_of(raw) == expected


def test_money_parses_decimal_strings_and_rejects_nonsense() -> None:
    assert str(money("29,90")) == "29.90"
    assert str(money(9.5)) == "9.50"
    assert money("-1") is None
    assert money("free") is None
    assert money(None) is None
    assert money(True) is None
    assert money("NaN") is None


def made(**fields: Any) -> BookCandidate:
    candidate = make_candidate("p", **fields)
    assert candidate is not None
    return candidate


def test_candidate_needs_a_title_and_normalises_codes() -> None:
    assert make_candidate("p", title="  ") is None
    candidate = made(title=" T ", isbn10="0140449132", language="ger")
    assert candidate.title == "T"
    assert candidate.barcode == "9780140449136"  # ISBN-10 upgraded
    assert candidate.isbn10 == "0140449132"
    assert candidate.language == "de"
    assert made(title="T", barcode="123").barcode is None  # invalid code dropped


def test_currency_is_only_kept_together_with_a_price() -> None:
    assert made(title="T", currency="EUR").currency is None
    priced = made(title="T", list_price="9", currency="EUR")
    assert (str(priced.list_price), priced.currency) == ("9.00", "EUR")


async def test_http_cache_entries_expire_and_are_bounded() -> None:
    web = FakeWeb()
    route = web.on("https://example.org/a", json_body={"n": 1})
    web.on("https://example.org/b", json_body={"n": 2})
    now = [0.0]
    http = ProviderHttp(
        transport=web.transport,
        sleep=web.sleep,
        clock=lambda: now[0],
        cache_ttl_s=10,
        cache_max_entries=1,
        min_interval_scale=0,
    )
    await http.get_json("https://example.org/a")
    await http.get_json("https://example.org/a")
    assert len(route.calls) == 1
    now[0] = 11.0
    await http.get_json("https://example.org/a")
    assert len(route.calls) == 2  # expired
    await http.get_json("https://example.org/b")  # evicts /a (capacity 1)
    await http.get_json("https://example.org/a")
    assert len(route.calls) == 3
    await http.aclose()


async def test_http_errors_are_not_cached_and_invalid_json_is_a_provider_error() -> None:
    web = FakeWeb()
    web.on("https://example.org/x", status=500, then=[httpx.Response(200, text="not json")])
    http = ProviderHttp(transport=web.transport, sleep=web.sleep, retries=0, min_interval_scale=0)
    with pytest.raises(ProviderError, match="HTTP 500"):
        await http.get_json("https://example.org/x")
    with pytest.raises(ProviderError, match="invalid JSON"):
        await http.get_json("https://example.org/x")
    await http.aclose()


async def test_connection_failures_are_retried_then_reported_without_the_url() -> None:
    attempts = []

    def refuse(request: httpx.Request) -> httpx.Response:
        attempts.append(request)
        raise httpx.ConnectError("boom https://example.org/secret-path?key=SECRET")

    http = ProviderHttp(
        transport=httpx.MockTransport(refuse), sleep=FakeWeb().sleep, min_interval_scale=0
    )
    with pytest.raises(ProviderError) as caught:
        await http.get_json("https://example.org/secret-path", params={"key": "SECRET"})
    assert len(attempts) == 3
    assert str(caught.value) == "Could not connect to the provider"
    await http.aclose()
