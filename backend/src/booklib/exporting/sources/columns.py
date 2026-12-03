"""Which spreadsheet column holds which book field (header aliases, optional explicit mapping)."""

import re
from collections.abc import Iterable, Mapping

from booklib.errors import ValidationFailed

TARGETS = (
    "title",
    "subtitle",
    "authors",
    "isbn",
    "publisher",
    "published_date",
    "page_count",
    "rating",
    "tags",
    "categories",
    "read_status",
    "started_date",
    "read_date",
    "notes",
    "language",
    "series_name",
    "series_index",
    "binding",
    "edition",
    "buy_price",
    "buy_currency",
    "buy_date",
    "bought_at",
    "condition",
    "location",
    "summary",
    "height",
    "width",
    "thickness",
    "dimensions",
    "added",  # date the book entered the source library -> created_at
)

_ALIASES: dict[str, tuple[str, ...]] = {
    "title": ("title", "book title", "name", "titel"),
    "subtitle": ("subtitle", "untertitel"),
    "authors": (
        "author",
        "authors",
        "author(s)",
        "additional authors",
        "writer",
        "autor",
        "autoren",
    ),
    "isbn": ("isbn13", "isbn 13", "ean", "ean13", "barcode", "isbn", "isbn10", "isbn 10"),
    "publisher": ("publisher", "verlag"),
    "published_date": (
        "year",
        "year published",
        "original publication year",
        "publication year",
        "published",
        "publication date",
        "published date",
        "date published",
        "release year",
        "jahr",
        "erscheinungsjahr",
    ),
    "page_count": ("pages", "page count", "number of pages", "page", "seiten"),
    "rating": ("rating", "my rating", "stars", "bewertung"),
    "tags": ("tags", "shelves", "bookshelves", "keywords", "labels", "schlagworte"),
    "categories": ("category", "categories", "genre", "genres", "subject", "subjects", "kategorie"),
    "read_status": ("status", "read status", "reading status", "shelf", "exclusive shelf"),
    "started_date": ("started", "date started", "start date", "started reading", "begonnen am"),
    "read_date": (
        "finished",
        "date finished",
        "date read",
        "read date",
        "finish date",
        "finished reading",
        "completed",
        "gelesen am",
    ),
    "notes": ("notes", "comments", "comment", "review", "my review", "private notes", "notizen"),
    "language": ("language", "lang", "sprache"),
    "series_name": ("series", "series name", "reihe"),
    "series_index": ("series index", "series number", "series #", "volume", "volume number"),
    "binding": ("binding", "format", "edition type", "medium", "einband"),
    "edition": ("edition", "auflage"),
    "buy_price": ("price", "buy price", "purchase price", "cost", "preis"),
    "buy_currency": ("currency", "buy currency", "waehrung", "währung"),
    "buy_date": ("purchase date", "date bought", "bought", "date purchased", "kaufdatum"),
    "bought_at": ("shop", "store", "bought at", "purchased from"),
    "condition": ("condition", "zustand"),
    "location": ("location", "shelf location", "place", "standort"),
    "summary": ("summary", "description", "blurb", "abstract", "beschreibung"),
    "height": ("height", "height mm", "height (mm)", "book height", "hoehe", "höhe"),
    "width": ("width", "width mm", "width (mm)", "book width", "breite"),
    "thickness": ("thickness", "thickness mm", "thickness (mm)", "depth", "spine", "dicke"),
    "dimensions": ("dimensions", "size", "measurements", "masse", "maße"),
    "added": ("date added", "added", "hinzugefuegt am"),
}
ALIASES = {alias: target for target, aliases in _ALIASES.items() for alias in aliases}


def normalise_header(header: str) -> str:
    """Case-, ``_``/``-``- and whitespace-insensitive form of a column header."""
    return re.sub(r"\s+", " ", re.sub(r"[_\-]+", " ", header.strip().lstrip("﻿"))).lower()


def parse_mapping(raw: object) -> dict[str, str]:
    """Validate a user supplied ``{header: field}`` mapping."""
    if not isinstance(raw, dict) or not all(isinstance(v, str) for v in raw.values()):
        raise ValidationFailed("'mapping' must be a JSON object of header -> book field")
    unknown = sorted({v for v in raw.values() if v not in TARGETS})
    if unknown:
        raise ValidationFailed(
            f"Unknown book field(s) in 'mapping': {', '.join(unknown)}",
            details={"valid_fields": list(TARGETS)},
        )
    return {normalise_header(header): target for header, target in raw.items()}


def resolve_columns(
    headers: Iterable[str],
    *,
    fixed: Mapping[str, str] | None = None,
    explicit: Mapping[str, str] | None = None,
) -> dict[str, str]:
    """``{raw header: target field}`` for every recognised column (explicit > fixed > aliases)."""
    table = {**ALIASES, **(fixed or {}), **(explicit or {})}
    resolved = {}
    for header in headers:
        target = table.get(normalise_header(header))
        if target is not None:
            resolved[header] = target
    return resolved
