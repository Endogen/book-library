"""Spreadsheet cells -> book values. Shared by every CSV flavour (adapters only tweak around it)."""

from collections.abc import Callable
from dataclasses import dataclass, field
from functools import partial
from typing import Any

from booklib.exporting.sources import fields

Cells = dict[str, list[str]]  # target field -> the non-blank cell texts mapped to it, header order
Parser = Callable[[str | None], fields.Parsed]

_TEXT = (
    "title", "subtitle", "publisher", "edition", "series_name", "bought_at", "location",
    "summary", "language",
)  # fmt: skip
_PARSED: dict[str, Parser] = {
    "published_date": fields.parse_published,
    "rating": fields.parse_rating,
    "read_status": fields.parse_status,
    "binding": fields.parse_binding,
    "condition": fields.parse_condition,
    "started_date": lambda v: fields.parse_date(v, "start date"),
    "read_date": lambda v: fields.parse_date(v, "finish date"),
    "buy_date": lambda v: fields.parse_date(v, "purchase date"),
    "added": lambda v: fields.parse_date(v, "date added"),
    "page_count": lambda v: fields.parse_int(v, "page count"),
    "series_index": lambda v: fields.parse_decimal(v, "series number"),
    "buy_price": lambda v: fields.parse_decimal(v, "price"),
}


@dataclass
class Converted:
    values: dict[str, Any] = field(default_factory=dict)
    warnings: list[str] = field(default_factory=list)

    def take(self, name: str, parsed: fields.Parsed) -> None:
        value, warning = parsed
        if value is not None:
            self.values[name] = value
        if warning:
            self.warnings.append(warning)


def collect_cells(row: dict[str, Any], columns: dict[str, str]) -> Cells:
    cells: Cells = {}
    for header, target in columns.items():
        text = fields.clean(row.get(header))
        if text is not None:
            cells.setdefault(target, []).append(text)
    return cells


def _first_parsed(texts: list[str], parser: Parser) -> fields.Parsed:
    """First cell that parses; the first warning is kept when none does."""
    warning = None
    for text in texts:
        value, problem = parser(text)
        if value is not None:
            return value, None
        warning = warning or problem
    return None, warning


def _barcode(texts: list[str]) -> fields.Parsed:
    return _first_parsed(texts, fields.parse_barcode)


def _list_fields(cells: Cells, out: Converted) -> None:
    out.values["authors"] = [
        a for text in cells.get("authors", []) for a in fields.split_authors(text)
    ]
    for name in ("tags", "categories"):
        out.values[name] = [t for text in cells.get(name, []) for t in fields.split_tags(text)]


def _price_fields(cells: Cells, out: Converted) -> None:
    texts = cells.get("buy_price", [])
    out.take("buy_price", _first_parsed(texts, _PARSED["buy_price"]))
    currencies = cells.get("buy_currency")
    currency = fields.clean(currencies[0] if currencies else None)
    code = fields.currency_of(currency) or (fields.currency_of(texts[0]) if texts else None)
    if code and "buy_price" in out.values:
        out.values["buy_currency"] = code


_SIZE_COLUMNS = {"height": "height_mm", "width": "width_mm", "thickness": "thickness_mm"}


def _dimension_fields(cells: Cells, out: Converted) -> None:
    """The combined "dimensions" cell fills what height/width/thickness columns leave open."""
    out.take("dimensions", _first_parsed(cells.get("dimensions", []), fields.parse_size_cell))
    sizes: dict[str, Any] = out.values.pop("dimensions", {})
    for column, axis in _SIZE_COLUMNS.items():
        parser = partial(fields.parse_length_cell, label=column)
        out.take(axis, _first_parsed(cells.get(column, []), parser))
        if axis in out.values:
            sizes[axis] = out.values.pop(axis)
    if sizes:
        out.values["dimensions"] = sizes


def _added_as_created_at(out: Converted) -> None:
    added = out.values.pop("added", None)
    if added is not None:
        out.values["created_at"] = fields.midnight_utc(added)


def convert_cells(cells: Cells) -> Converted:
    out = Converted()
    for name in _TEXT:
        if name in cells:
            out.values[name] = cells[name][0]
    for name, parser in _PARSED.items():
        if name in cells and name != "buy_price":
            out.take(name, _first_parsed(cells[name], parser))
    out.take("barcode", _barcode(cells.get("isbn", [])))
    out.values["notes"] = "\n\n".join(cells.get("notes", [])) or None
    _list_fields(cells, out)
    _price_fields(cells, out)
    _dimension_fields(cells, out)
    _added_as_created_at(out)
    return out
