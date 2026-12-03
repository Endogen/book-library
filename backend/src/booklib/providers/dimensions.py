"""Physical sizes in provider text -> ``Dimensions`` (millimetres). Pure; never raises.

Providers write sizes in many shapes: Google Books ``{"height": "24.00 cm"}``, Open Library
``"9.5 x 6.3 x 1.2 inches"``, DNB ``"22 cm"``, ISBNdb ``"Height: 7.8 Inches, Length: 5.1 ..."`` and
``{"unit": "inches", "value": 7.8}`` pairs. Everything goes through ``parse_length`` so units,
decimal commas and the plausibility bounds live in one place. An implausible or unreadable axis is
dropped, the others are kept; nothing readable means ``None``.
"""

import re
from decimal import ROUND_HALF_UP, Decimal, InvalidOperation
from typing import Any

from booklib.schemas.book import MAX_MM, Dimensions

_MM_PER_UNIT = {
    "mm": Decimal(1),
    "millimeter": Decimal(1),
    "millimeters": Decimal(1),
    "millimetre": Decimal(1),
    "millimetres": Decimal(1),
    "cm": Decimal(10),
    "centimeter": Decimal(10),
    "centimeters": Decimal(10),
    "centimetre": Decimal(10),
    "centimetres": Decimal(10),
    "in": Decimal("25.4"),
    "inch": Decimal("25.4"),
    "inches": Decimal("25.4"),
    '"': Decimal("25.4"),
}
_UNIT = r'(?:mm|millimet(?:er|re)s?|cm|centimet(?:er|re)s?|in(?:ch(?:es)?)?|")'
_NUMBER = r"\d+(?:[.,]\d+)?"
_FIGURE = rf"({_NUMBER})\s*({_UNIT})?"
_FIGURE_RE = re.compile(_FIGURE, re.IGNORECASE)
_SEPARATOR = r"\s*(?:x|\u00d7|\*|by)\s*"
_SIZE_RE = re.compile(rf"^\s*{_FIGURE}(?:{_SEPARATOR}{_FIGURE}){{0,2}}\s*$", re.IGNORECASE)
_SEGMENT_SPLIT = re.compile(r";|,\s+")
_LABELLED_RE = re.compile(rf"([A-Za-z]+)\s*:\s*({_NUMBER}\s*{_UNIT})", re.IGNORECASE)
# ISBNdb: "Length" is the cover width (the long edge of the flat book) and "Width" the spine.
_LABEL_AXES = {"height": 0, "length": 1, "width": 2}
_AXES = ("height_mm", "width_mm", "thickness_mm")
_ONE_DECIMAL = Decimal("0.1")


def _number(text: str) -> Decimal | None:
    try:
        return Decimal(text.replace(",", "."))
    except InvalidOperation:
        return None


def _millimetres(value: Decimal, unit: str) -> float | None:
    mm = (value * _MM_PER_UNIT[unit.lower()]).quantize(_ONE_DECIMAL, rounding=ROUND_HALF_UP)
    return float(mm) if 0 < mm <= MAX_MM else None


def parse_length(value: Any, default_unit: str | None = None) -> float | None:
    """One length ("24.00 cm", "9.5 in", 21 with ``default_unit="cm"``) in mm, or None."""
    if isinstance(value, bool) or not isinstance(value, str | int | float):
        return None
    match = _FIGURE_RE.fullmatch(str(value).strip())
    number = _number(match[1]) if match else None
    unit = (match[2] if match else None) or default_unit
    if number is None or unit is None or unit.lower() not in _MM_PER_UNIT:
        return None
    return _millimetres(number, unit)


def build_dimensions(
    *, height: Any = None, width: Any = None, thickness: Any = None, default_unit: str | None = None
) -> Dimensions | None:
    """Three separately given lengths -> ``Dimensions``; None when none of them is readable."""
    lengths = [parse_length(v, default_unit) for v in (height, width, thickness)]
    return _dimensions(lengths)


def _dimensions(lengths: list[float | None]) -> Dimensions | None:
    if all(length is None for length in lengths):
        return None
    return Dimensions(**dict(zip(_AXES, lengths, strict=True)))


def _parse_size(text: str) -> Dimensions | None:
    """ "h x w x t unit": the unit may follow every figure or only the last one."""
    if not _SIZE_RE.match(text):
        return None
    figures = _FIGURE_RE.findall(text)
    unit = next((u for _, u in reversed(figures) if u), None)
    if unit is None:
        return None  # cm or inch cannot be guessed
    lengths = [_millimetres_of(number, u or unit) for number, u in figures]
    return _dimensions(lengths + [None] * (len(_AXES) - len(lengths)))


def _millimetres_of(number: str, unit: str) -> float | None:
    value = _number(number)
    return None if value is None else _millimetres(value, unit)


def parse_dimensions(text: Any) -> Dimensions | None:
    """ "24 x 16 x 3.2 cm" -> height x width x thickness; a lone figure ("22 cm") is the height.

    Library catalogues append other facts ("20.5 cm, 212 g"): the first readable segment wins.
    """
    if not isinstance(text, str):
        return None
    for segment in (text, *_SEGMENT_SPLIT.split(text)):
        found = _parse_size(segment)
        if found is not None:
            return found
    return None


def parse_labelled(text: Any) -> Dimensions | None:
    """ISBNdb's "Height: 7.8 Inches, Length: 5.1 Inches, Weight: 1.1 Pounds, Width: 1.2 Inches"."""
    if not isinstance(text, str):
        return None
    lengths: list[float | None] = [None] * 3
    for label, measure in _LABELLED_RE.findall(text):
        axis = _LABEL_AXES.get(label.lower())
        if axis is not None:
            lengths[axis] = parse_length(measure)
    return _dimensions(lengths)


def parse_structured(value: Any) -> Dimensions | None:
    """ISBNdb ``dimensions_structured``: ``{"height": {"unit": "inches", "value": 7.8}, ...}``."""
    if not isinstance(value, dict):
        return None
    lengths: list[float | None] = [None] * 3
    for label, axis in _LABEL_AXES.items():
        entry = value.get(label)
        if isinstance(entry, dict):
            lengths[axis] = parse_length(entry.get("value"), _unit_word(entry.get("unit")))
    return _dimensions(lengths)


def _unit_word(unit: Any) -> str | None:
    return unit if isinstance(unit, str) and unit.lower() in _MM_PER_UNIT else None
