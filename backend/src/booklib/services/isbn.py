"""ISBN / EAN barcode normalisation. Pure functions, no I/O."""

import re
from dataclasses import dataclass

# ASCII digits only: a bare ``\d`` also matches Arabic-Indic and fullwidth digits.
_SEPARATORS = re.compile(r"[\s\-]")  # unicode \s on purpose: pasted codes carry NBSP
_PREFIX = re.compile(r"\s*[Ii][Ss][Bb][Nn](?:-?1[03](?=[\s:]))?\s*:?")
_ISBN10 = re.compile(r"\d{9}[\dX]", re.ASCII)
_EAN13 = re.compile(r"\d{13}", re.ASCII)
_UPC_A = re.compile(r"\d{12}", re.ASCII)


class InvalidBarcode(ValueError):
    """Raised when a code is not a valid ISBN-10, ISBN-13/EAN-13 or UPC-A."""


@dataclass(frozen=True)
class Barcode:
    code: str  # normalised EAN-13 digits
    isbn10: str | None  # present when the code is a 978-prefixed ISBN-13


def _ean13_check_digit(first12: str) -> int:
    total = sum(int(d) * (3 if i % 2 else 1) for i, d in enumerate(first12))
    return (10 - total % 10) % 10


def with_check_digit(first12: str) -> str:
    """Complete a 12-digit EAN/ISBN-13 body with its check digit."""
    return first12 + str(_ean13_check_digit(first12))


def _isbn10_check_digit(first9: str) -> str:
    total = sum(int(d) * (10 - i) for i, d in enumerate(first9))
    remainder = (11 - total % 11) % 11
    return "X" if remainder == 10 else str(remainder)


def is_valid_isbn10(value: str) -> bool:
    return bool(_ISBN10.fullmatch(value)) and _isbn10_check_digit(value[:9]) == value[9]


def is_valid_ean13(value: str) -> bool:
    return bool(_EAN13.fullmatch(value)) and _ean13_check_digit(value[:12]) == int(value[12])


def isbn10_to_isbn13(isbn10: str) -> str:
    body = "978" + isbn10[:9]
    return body + str(_ean13_check_digit(body))


def isbn13_to_isbn10(isbn13: str) -> str | None:
    if not isbn13.startswith("978"):
        return None
    body = isbn13[3:12]
    return body + _isbn10_check_digit(body)


def clean(raw: str) -> str:
    """Drop an ``ISBN`` / ``ISBN-13`` / ``ISBN:`` label, spaces and hyphens; upper-case ``x``."""
    return _SEPARATORS.sub("", _PREFIX.sub("", raw, count=1)).upper()


def normalise_isbn10(raw: str) -> str:
    value = clean(raw)
    if not is_valid_isbn10(value):
        raise InvalidBarcode(f"'{raw}' is not a valid ISBN-10 (bad length or check digit)")
    return value


def normalise_barcode(raw: str) -> Barcode:
    """Strip separators, convert ISBN-10 / UPC-A to EAN-13 and validate the checksum."""
    value = clean(raw)
    if _ISBN10.fullmatch(value):
        value = isbn10_to_isbn13(normalise_isbn10(value))
    elif _UPC_A.fullmatch(value):
        value = "0" + value
    if not is_valid_ean13(value):
        raise InvalidBarcode(
            f"'{raw}' is not a valid ISBN-10, ISBN-13/EAN-13 or UPC-A code (bad length or checksum)"
        )
    return Barcode(code=value, isbn10=isbn13_to_isbn10(value))
