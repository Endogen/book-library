"""ISBN / EAN normalisation: prefixes, separators, ASCII digits only."""

import pytest

from booklib.services.isbn import InvalidBarcode, normalise_barcode, normalise_isbn10

ISBN13 = "9780306406157"
ISBN10 = "0306406152"
X_ISBN10 = "080442957X"
X_ISBN13 = "9780804429573"


@pytest.mark.parametrize(
    "raw",
    [
        ISBN13,
        "978-0-306-40615-7",
        " 978 0 306 40615 7 ",
        f"ISBN {ISBN13}",
        f"isbn {ISBN13}",
        "ISBN: 978-0-306-40615-7",
        "isbn:978-0-306-40615-7",
        "ISBN-13: 978-0-306-40615-7",
        "isbn-13 978 0 306 40615 7",
        "ISBN13: 9780306406157",
        "ISBN-10: 0-306-40615-2",
        f"  ISBN - {ISBN13}",
        ISBN10,
        f"ISBN {ISBN10}",
        "ISBN10:0 306 40615 2",
    ],
)
def test_prefixes_and_separators_are_accepted(raw: str) -> None:
    assert normalise_barcode(raw).code == ISBN13


def test_x_check_digit_of_isbn10_is_kept_in_any_case() -> None:
    for raw in (X_ISBN10, "080442957x", "ISBN: 0-8044-2957-X", "isbn 0-8044-2957-x"):
        assert normalise_isbn10(raw) == X_ISBN10
        assert normalise_barcode(raw).code == X_ISBN13
    assert normalise_barcode(X_ISBN13).isbn10 == X_ISBN10


def test_isbn13_may_not_end_in_x() -> None:
    with pytest.raises(InvalidBarcode):
        normalise_barcode("978030640615X")


def _script_digits(digits: str, zero: int) -> str:
    """The same digits written in another Unicode decimal block (``int()`` accepts them)."""
    return "".join(chr(zero + int(d)) for d in digits)


ARABIC_INDIC, FULLWIDTH = 0x0660, 0xFF10


@pytest.mark.parametrize(
    "raw",
    [
        _script_digits(ISBN13, ARABIC_INDIC),
        _script_digits(ISBN13, FULLWIDTH),
        _script_digits(ISBN10, ARABIC_INDIC),
        "ISBN " + _script_digits(ISBN13, ARABIC_INDIC),
    ],
)
def test_non_ascii_digits_are_rejected(raw: str) -> None:
    with pytest.raises(InvalidBarcode):
        normalise_barcode(raw)
    with pytest.raises(InvalidBarcode):
        normalise_isbn10(raw)


@pytest.mark.parametrize(
    "raw", ["", "ISBN", "ISBN:", "ISBN 123", "XISBN 9780306406157", "ISBN-14 9780306406157"]
)
def test_garbage_and_unknown_prefixes_are_rejected(raw: str) -> None:
    with pytest.raises(InvalidBarcode):
        normalise_barcode(raw)


def _isbn10_with_check(first9: str) -> str:
    remainder = (11 - sum(int(d) * (10 - i) for i, d in enumerate(first9)) % 11) % 11
    return first9 + ("X" if remainder == 10 else str(remainder))


@pytest.mark.parametrize("first9", ["130640615", "100640615"])
def test_an_isbn10_that_starts_like_a_prefix_is_still_just_digits(first9: str) -> None:
    isbn10 = _isbn10_with_check(first9)
    assert normalise_isbn10(f"ISBN {isbn10}") == isbn10
    assert normalise_barcode(f"ISBN{isbn10}").isbn10 == isbn10


NBSP = chr(0xA0)


def test_no_break_space_from_a_paste_is_a_separator() -> None:
    assert normalise_barcode(f"ISBN{NBSP}978{NBSP}0306406157").code == ISBN13
