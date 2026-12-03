"""Best-of-all candidate across providers, with per-field provenance (``field_sources``)."""

from collections.abc import Sequence
from typing import Any

from booklib.schemas.candidate import BookCandidate

# Each entry is a group of fields that must come from the same provider.
FIELD_GROUPS: tuple[tuple[str, ...], ...] = (
    ("title",),
    ("subtitle",),
    ("authors",),
    ("barcode",),
    ("isbn10",),
    ("publisher",),
    ("published_date",),
    ("language",),
    ("page_count",),
    ("summary",),
    ("categories",),
    ("binding",),
    ("dimensions",),
    ("cover_url",),
    ("list_price", "currency"),
    ("availability",),
    ("community_rating", "community_ratings_count"),
)


def _filled(candidate: BookCandidate, field: str) -> bool:
    value = getattr(candidate, field)
    return value not in (None, "", [])


def _ordered(candidates: Sequence[BookCandidate], preferred: str | None) -> list[BookCandidate]:
    return sorted(candidates, key=lambda c: c.provider != preferred)  # stable: keeps given order


def merge_candidates(
    candidates: Sequence[BookCandidate], preferred_provider: str | None = None
) -> BookCandidate | None:
    """Per field, take the preferred provider's value, else the first provider that has one.

    ``field_sources`` maps every filled field to the provider it came from. Returns None for no
    candidates. The merged candidate's ``provider`` is the provider the title came from.
    """
    ordered = _ordered(candidates, preferred_provider)
    if not ordered:
        return None
    values: dict[str, Any] = {}
    sources: dict[str, str] = {}
    for group in FIELD_GROUPS:
        donor = next((c for c in ordered if _filled(c, group[0])), None)
        if donor is None:
            continue
        for field in group:
            values[field] = getattr(donor, field)
            sources[field] = donor.provider
    title_donor = sources["title"]
    donor_candidate = next(c for c in ordered if c.provider == title_donor)
    return BookCandidate(
        **values,
        provider=title_donor,
        provider_url=donor_candidate.provider_url,
        confidence=max(c.confidence for c in ordered),
        field_sources=sources,
    )
