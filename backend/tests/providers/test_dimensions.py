"""Reading physical sizes out of provider text: units, decimal commas, partial, nonsense."""

import pytest

from booklib.providers.dimensions import (
    build_dimensions,
    parse_dimensions,
    parse_labelled,
    parse_length,
    parse_structured,
)
from booklib.schemas.book import Dimensions


def dims(height: float | None, width: float | None, thickness: float | None) -> Dimensions:
    return Dimensions(height_mm=height, width_mm=width, thickness_mm=thickness)


@pytest.mark.parametrize(
    ("text", "expected"),
    [
        ("24.00 cm", 240.0),
        ("24 cm", 240.0),
        ("24,5cm", 245.0),
        ("198 mm", 198.0),
        ("9.5 inches", 241.3),
        ("9.5 in", 241.3),
        ('9.5"', 241.3),
        ("1 Inch", 25.4),
        ("3.2 Centimeters", 32.0),
        ("32 millimetres", 32.0),
        (24.0, None),  # a bare number carries no unit
        ("", None),
        (None, None),
        ("tall", None),
        ("0 cm", None),
        ("-3 cm", None),
        ("2000 cm", None),  # a 20 m book is not a book
        ("24 furlongs", None),
    ],
)
def test_parse_length_returns_millimetres_or_nothing(text: object, expected: float | None) -> None:
    assert parse_length(text) == expected


def test_parse_length_uses_the_default_unit_for_bare_numbers() -> None:
    assert parse_length("21", default_unit="cm") == 210.0
    assert parse_length(21, default_unit="mm") == 21.0
    assert parse_length("8.25", default_unit="in") == 209.6
    assert parse_length("21 mm", default_unit="cm") == 21.0  # an explicit unit wins


@pytest.mark.parametrize(
    ("text", "expected"),
    [
        ("24 x 16 x 3.2 cm", dims(240, 160, 32)),
        ("240 \u00d7 160 \u00d7 32 mm", dims(240, 160, 32)),
        ("9.5 x 6.3 x 1.2 inches", dims(241.3, 160.0, 30.5)),
        ("9.5 X 6.3 X 1.2 IN", dims(241.3, 160.0, 30.5)),
        ("9,5 x 6,3 x 1,2 in", dims(241.3, 160.0, 30.5)),
        ("9 in x 6 in x 1 in", dims(228.6, 152.4, 25.4)),
        ("9.5 by 6.3 by 1.2 inches", dims(241.3, 160.0, 30.5)),
        ("8.5 x 5.5 inches", dims(215.9, 139.7, None)),  # height x width, no spine
        ("22 cm", dims(220, None, None)),  # a lone figure is the height (library catalogues)
        ("20.5 cm, 212 g", dims(205, None, None)),  # trailing weight is ignored
        ("24 x 17 cm; 450 p", dims(240, 170, None)),
    ],
)
def test_parse_dimensions_reads_height_width_thickness_in_that_order(
    text: str, expected: Dimensions
) -> None:
    assert parse_dimensions(text) == expected


@pytest.mark.parametrize(
    "text",
    [
        "",
        None,
        42,
        "24 x 16 x 3.2",  # no unit anywhere: cm or inch cannot be guessed
        "big",
        "x cm",
        "24 x 16 x 3 x 2 cm",  # four figures are not height, width, thickness
        "24 cm tall and 16 cm wide",
        "0 x 0 x 0 cm",
        "5000 x 3000 x 2000 cm",
        "212 g",
    ],
)
def test_parse_dimensions_gives_up_on_nonsense(text: object) -> None:
    assert parse_dimensions(text) is None


def test_parse_dimensions_keeps_the_plausible_axes_and_drops_the_rest() -> None:
    assert parse_dimensions("24 x 5000 x 3 cm") == dims(240, None, 30)


def test_parse_labelled_maps_isbndb_names_to_the_axes() -> None:
    text = "Height: 7.8 Inches, Length: 5.1 Inches, Weight: 1.1 Pounds, Width: 1.2 Inches"
    # ISBNdb's "Length" is the cover width and its "Width" is the spine.
    assert parse_labelled(text) == dims(198.1, 129.5, 30.5)


def test_parse_labelled_reads_other_units_and_ignores_unknown_labels() -> None:
    assert parse_labelled("Height: 24 cm, Colour: red") == dims(240, None, None)
    assert parse_labelled("Weight: 1.1 Pounds") is None
    assert parse_labelled("nothing useful") is None
    assert parse_labelled(None) is None


def test_parse_structured_reads_isbndb_value_unit_pairs() -> None:
    structured = {
        "height": {"unit": "inches", "value": 7.8},
        "length": {"unit": "inches", "value": 5.1},
        "width": {"unit": "centimeters", "value": 3},
        "weight": {"unit": "pounds", "value": 1.1},
    }
    assert parse_structured(structured) == dims(198.1, 129.5, 30.0)


@pytest.mark.parametrize(
    "value",
    [None, {}, "x", [], {"height": {"unit": "parsecs", "value": 1}}, {"height": {"value": "tall"}}],
)
def test_parse_structured_ignores_garbage(value: object) -> None:
    assert parse_structured(value) is None


def test_build_dimensions_from_unit_strings_like_google_books() -> None:
    parts = {"height": "24.00 cm", "width": "16.00 cm", "thickness": "3.20 cm"}
    assert build_dimensions(**parts) == dims(240, 160, 32)
    assert build_dimensions(height="24.00 cm", width=None, thickness="") == dims(240, None, None)
    assert build_dimensions(height=None, width=None, thickness=None) is None
    assert build_dimensions(height="tall", width="wide", thickness="thick") is None
