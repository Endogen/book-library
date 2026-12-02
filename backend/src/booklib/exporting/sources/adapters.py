"""Source adapters: how a given spreadsheet flavour differs from the generic format.

Adding a source = one ``Adapter`` below (fixed column names, optional row clean-up before the shared
conversion, optional tweaks after it) plus an entry in ``ADAPTERS``.
"""

import re
from collections.abc import Callable
from dataclasses import dataclass
from typing import Any

from booklib.exporting.sources import fields
from booklib.exporting.sources.columns import normalise_header
from booklib.exporting.sources.convert import Cells, Converted

Row = dict[str, Any]


def _keep_row(row: Row) -> Row:
    return row


def _keep(cells: Cells, converted: Converted) -> None:
    return None


@dataclass(frozen=True)
class Adapter:
    key: str
    detect: Callable[[set[str]], bool]
    fixed_columns: dict[str, str]
    prepare: Callable[[Row], Row] = _keep_row
    finish: Callable[[Cells, Converted], None] = _keep


# --- Goodreads ("My Books" export) -------------------------------------------------------------

_GOODREADS_SIGNATURE = {"book id", "exclusive shelf", "my rating"}
_GOODREADS_COLUMNS = {
    "additional authors": "authors",  # comma separated here (see _goodreads_row)
    "date added": "added",
    "bookshelves": "tags",
    "exclusive shelf": "read_status",
}
_STANDARD_SHELVES = {"read", "currently-reading", "to-read"}
_SERIES_IN_TITLE = re.compile(
    r"^(?P<title>.*?)\s*\((?P<series>[^()#]+?),?\s*#(?P<number>\d+(?:\.\d+)?)\)$"
)


def _goodreads_row(row: Row) -> Row:
    """Goodreads separates co-authors with commas and wraps reviews in HTML."""
    prepared = dict(row)
    co_authors = fields.clean(row.get("Additional Authors"))
    prepared["Additional Authors"] = (co_authors or "").replace(",", ";")
    for name in ("My Review", "Private Notes"):
        prepared[name] = fields.strip_markup(row.get(name)) or ""
    return prepared


def _split_series(title: str) -> tuple[str, str | None, str | None]:
    match = _SERIES_IN_TITLE.match(title)
    if match is None:
        return title, None, None
    return match["title"], match["series"].strip(), match["number"]


def _goodreads_tags(cells: Cells, converted: Converted) -> None:
    """Standard shelves became the status; a custom exclusive shelf is kept as a tag instead."""
    values = converted.values
    exclusive = (cells.get("read_status") or [""])[0].lower()
    tags = [tag for tag in values["tags"] if tag.lower() not in _STANDARD_SHELVES | {exclusive}]
    if exclusive and fields.parse_status(exclusive)[0] is None:
        tags.append(exclusive)
        converted.warnings[:] = [w for w in converted.warnings if "status" not in w]
    values["tags"] = tags


def _goodreads_finish(cells: Cells, converted: Converted) -> None:
    values = converted.values
    if title := values.get("title"):
        values["title"], series, number = _split_series(title)
        if series:
            values["series_name"], values["series_index"] = series, number
    _goodreads_tags(cells, converted)


GOODREADS = Adapter(
    key="goodreads",
    detect=lambda headers: headers >= _GOODREADS_SIGNATURE,
    fixed_columns=_GOODREADS_COLUMNS,
    prepare=_goodreads_row,
    finish=_goodreads_finish,
)
GENERIC = Adapter(key="generic", detect=lambda headers: True, fixed_columns={})

ADAPTERS = (GOODREADS, GENERIC)  # first match wins; the generic adapter accepts anything
_BY_KEY = {adapter.key: adapter for adapter in ADAPTERS}
SOURCE_KEYS = tuple(_BY_KEY)


def adapter_for(headers: list[str], source: str | None) -> Adapter:
    if source is not None and source != "auto":
        return _BY_KEY[source]
    normalised = {normalise_header(header) for header in headers}
    return next(adapter for adapter in ADAPTERS if adapter.detect(normalised))
