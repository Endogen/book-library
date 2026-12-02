"""Reusable Pydantic field types: cleaning, normalisation, JSON-number serialisation."""

from decimal import Decimal
from typing import Annotated, Any

from pydantic import AfterValidator, BeforeValidator, Field, PlainSerializer, StringConstraints

from booklib.services.isbn import InvalidBarcode, normalise_barcode, normalise_isbn10


def blank_to_none(value: Any) -> Any:
    if isinstance(value, str):
        value = value.strip()
        return value or None
    return value


def clean_str_list(values: list[str]) -> list[str]:
    """Strip, drop blanks, de-duplicate preserving order."""
    seen: dict[str, None] = {}
    for value in values:
        stripped = value.strip()
        if stripped:
            seen.setdefault(stripped, None)
    return list(seen)


def _barcode(value: str | None) -> str | None:
    if value is None:
        return None
    try:
        return normalise_barcode(value).code
    except InvalidBarcode as error:
        raise ValueError(str(error)) from error


def _isbn10(value: str | None) -> str | None:
    if value is None:
        return None
    try:
        return normalise_isbn10(value)
    except InvalidBarcode as error:
        raise ValueError(str(error)) from error


def _lower(value: Any) -> Any:
    return value.lower() if isinstance(value, str) else value


def _upper(value: Any) -> Any:
    return value.upper() if isinstance(value, str) else value


_NUMBER = PlainSerializer(float, return_type=float, when_used="json")


def _optional(inner: Any, *before: Any) -> Any:
    """``inner | None`` where blank strings become None; constraints apply to ``inner`` only."""
    return Annotated[inner | None, *(BeforeValidator(fn) for fn in (*before, blank_to_none))]


OptText = _optional(Annotated[str, StringConstraints(max_length=20000)])
ShortText = _optional(Annotated[str, StringConstraints(max_length=500)])
Title = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=500)]
StrList = Annotated[list[str], AfterValidator(clean_str_list), Field(max_length=200)]
BarcodeStr = Annotated[str | None, BeforeValidator(blank_to_none), AfterValidator(_barcode)]
Isbn10Str = Annotated[str | None, BeforeValidator(blank_to_none), AfterValidator(_isbn10)]
LanguageCode = _optional(Annotated[str, StringConstraints(pattern=r"^[a-z]{2}$")], _lower)
CurrencyCode = _optional(Annotated[str, StringConstraints(pattern=r"^[A-Z]{3}$")], _upper)
HexColor = _optional(Annotated[str, StringConstraints(pattern=r"^#[0-9a-f]{6}$")], _lower)
PublishedDate = _optional(
    Annotated[str, StringConstraints(pattern=r"^[0-9]{4}(-[0-9]{2}(-[0-9]{2})?)?$")]
)
Money = Annotated[Decimal, Field(ge=0, max_digits=12, decimal_places=2), _NUMBER]
OutMoney = Annotated[Decimal, _NUMBER]
Rating = Annotated[Decimal, Field(ge=0, le=5, max_digits=2, decimal_places=1), _NUMBER]
OutNumber = Annotated[Decimal, _NUMBER]
