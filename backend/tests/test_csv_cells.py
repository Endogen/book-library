"""Spreadsheet cell parsers: ratings on any common scale, and currencies that really are one."""

from decimal import Decimal

import pytest

from booklib.exporting.sources.fields import currency_of, parse_decimal, parse_rating


@pytest.mark.parametrize(
    ("cell", "rating"),
    [
        ("4.5", "4.5"),
        ("4,5", "4.5"),
        ("5", "5"),
        ("4.5/5", "4.5"),
        ("4.5 / 5", "4.5"),
        ("4/5", "4"),
        ("5/5", "5"),
        ("9/10", "4.5"),
        ("7/10", "3.5"),
        ("10/10", "5"),
        ("3/10", "1.5"),
        ("7/8", "4.4"),
        ("80%", "4"),
        ("100%", "5"),
        ("90 %", "4.5"),
        ("85%", "4.3"),  # 4.25 rounds half up
        ("0/5", None),
        ("0", None),
        ("0%", None),
        ("", None),
    ],
)
def test_ratings_are_scaled_to_five_without_digit_mangling(cell: str, rating: str | None) -> None:
    value, warning = parse_rating(cell)
    assert warning is None
    assert value == (Decimal(rating) if rating is not None else None)


@pytest.mark.parametrize("cell", ["6", "9", "6/5", "11/10", "101%", "4/0", "-3/5", "x/5", "abc"])
def test_ratings_out_of_range_or_unreadable_are_ignored_with_a_warning(cell: str) -> None:
    value, warning = parse_rating(cell)
    assert value is None
    assert warning and cell in warning


@pytest.mark.parametrize(
    ("cell", "code"),
    [
        ("$12.50", "USD"),
        ("€ 9,90", "EUR"),
        ("£7", "GBP"),
        ("12.50 EUR", "EUR"),
        ("usd 3", "USD"),
        ("CHF 12", "CHF"),
        ("EUR", "EUR"),
        ("Price: 12 and", None),
        ("one for 12", None),
        ("buy now 12", None),
        ("12 abc", None),
        ("Buchfink 12", None),  # contains "chf" but is no currency
        ("kr 12", None),
        ("", None),
        (None, None),
    ],
)
def test_only_real_currencies_are_recognised(cell: str | None, code: str | None) -> None:
    assert currency_of(cell) == code


@pytest.mark.parametrize(
    ("cell", "number"),
    [
        ("$1,234", "1234"),
        ("1,234", "1234"),
        ("1,234.56", "1234.56"),
        ("€ 1.234,50", "1234.50"),
        ("12,50 €", "12.50"),
        ("USD 9.99", "9.99"),
        ("12.500", "12.50"),
        ("2.5", "2.5"),
        ("Vol. 3", "3"),
        ("1 of 3", "1"),
        ("#2", "2"),
    ],
)
def test_decimal_cells_read_the_first_number_with_its_grouping(cell: str, number: str) -> None:
    assert parse_decimal(cell, "price") == (Decimal(number), None)


@pytest.mark.parametrize("cell", ["-3.00", "12.345", "1.234", "x", "1.2.3"])
def test_decimal_cells_that_are_no_valid_amount_are_ignored_with_a_warning(cell: str) -> None:
    value, warning = parse_decimal(cell, "price")
    assert value is None
    assert warning and cell in warning
