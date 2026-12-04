"""merge_candidates: best-of-all candidate with per-field provenance (pure function)."""

from typing import Any

from booklib.schemas.candidate import BookCandidate
from booklib.services.candidate_merge import merge_candidates


def candidate(provider: str, **fields: Any) -> BookCandidate:
    return BookCandidate(title=fields.pop("title", "T"), provider=provider, **fields)


def merge(candidates: list[BookCandidate], preferred: str) -> BookCandidate:
    merged = merge_candidates(candidates, preferred)
    assert merged is not None
    return merged


def test_no_candidates_merge_to_nothing() -> None:
    assert merge_candidates([], "openlibrary") is None


def test_preferred_provider_wins_every_field_it_has() -> None:
    a = candidate("a", title="A title", publisher="Pub A", page_count=100)
    b = candidate("b", title="B title", publisher="Pub B", page_count=200)
    merged = merge([a, b], "b")
    assert merged.title == "B title"
    assert merged.publisher == "Pub B"
    assert merged.page_count == 200
    assert merged.field_sources["title"] == "b"
    assert merged.provider == "b"


def test_missing_fields_are_filled_from_the_other_providers_in_given_order() -> None:
    a = candidate("a", title="A", publisher=None, summary=None)
    b = candidate("b", title="B", publisher="Pub B", summary="From B")
    c = candidate("c", title="C", publisher="Pub C", summary="From C", language="de")
    merged = merge([a, b, c], "a")
    assert merged.title == "A"
    assert (merged.publisher, merged.field_sources["publisher"]) == ("Pub B", "b")
    assert (merged.summary, merged.field_sources["summary"]) == ("From B", "b")
    assert (merged.language, merged.field_sources["language"]) == ("de", "c")


def test_lists_and_empty_strings_count_as_missing_and_unfilled_fields_have_no_source() -> None:
    a = candidate("a", authors=[], categories=[], subtitle="")
    b = candidate("b", authors=["Jane Doe"], categories=["Fiction"])
    merged = merge([a, b], "a")
    assert merged.authors == ["Jane Doe"]
    assert merged.field_sources["authors"] == "b"
    assert "subtitle" not in merged.field_sources
    assert "cover_url" not in merged.field_sources


def test_price_and_currency_travel_together() -> None:
    a = candidate("a", list_price="12.00", currency="EUR")
    b = candidate("b", list_price="9.00", currency="USD")
    merged = merge([a, b], "b")
    assert (str(merged.list_price), merged.currency) == ("9.00", "USD")
    assert merged.field_sources["currency"] == "b"


def test_unknown_preferred_provider_falls_back_to_the_given_order() -> None:
    merged = merge([candidate("a", title="A"), candidate("b", title="B")], "zzz")
    assert merged.title == "A"
