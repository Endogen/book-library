"""Forgiving parsers for spreadsheet cells. Each returns ``(value, warning)``; never raises."""

import html
import re
from datetime import UTC, date, datetime
from decimal import ROUND_HALF_UP, Decimal
from itertools import product

from booklib.currencies import iso_currency
from booklib.models.enums import Binding, Condition, ReadStatus
from booklib.providers.dimensions import parse_dimensions, parse_length
from booklib.services import isbn

Parsed = tuple[object | None, str | None]

_LIST_SEPARATORS = re.compile(r"[;|\n]")
_TAG_SEPARATORS = re.compile(r"[,;|\n]")
_GROUPED_INT = re.compile(r"\d{1,3}(?:[.,\s]\d{3})+")
_WHOLE_NUMBER = re.compile(r"(\d+)(?:[.,]0+)?")
_NUMBER_TOKEN = re.compile(r"(?<![\d.,-])-?\d[\d.,]*")
_US_GROUPED = re.compile(r"\d{1,3}(?:,\d{3})+(?:\.\d+)?")
_EU_GROUPED = re.compile(r"\d{1,3}(?:\.\d{3})+,\d+")
_PLAIN_DECIMAL = re.compile(r"\d+(?:[.,]\d+)?")
_WRAPPED = re.compile(r'^=?\s*"?(.*?)"?\s*$', re.DOTALL)
_YEAR = re.compile(r"\b(1\d{3}|20\d{2})\b")
_DATE_FORMATS = (
    "%Y-%m-%d",
    "%Y/%m/%d",
    "%d.%m.%Y",
    "%Y.%m.%d",
    "%B %d, %Y",
    "%b %d, %Y",
    "%d %B %Y",
    "%d %b %Y",
)
_CURRENCY_SYMBOLS = {"€": "EUR", "$": "USD", "£": "GBP", "¥": "JPY"}
_CURRENCY_WORD = re.compile(r"(?<![A-Za-z])([A-Za-z]{3})(?![A-Za-z])")
# "4.5", "9/10", "80 %": a number, optionally on its own scale (/max or percent)
_RATING_CELL = re.compile(r"(\d+(?:[.,]\d+)?)\s*(?:/\s*(\d+(?:[.,]\d+)?)|(%))?")
_RATING_MAX = Decimal(5)

_STATUS_WORDS = {
    ReadStatus.read: {"read", "finished", "completed", "done", "gelesen"},
    ReadStatus.reading: {"reading", "currently reading", "currently-reading", "in progress"}
    | {"lese ich", "am lesen"},
    ReadStatus.unread: {
        "unread",
        "to read",
        "to-read",
        "want to read",
        "tbr",
        "ungelesen",
        "owned",
    },
    ReadStatus.abandoned: {"abandoned", "dnf", "did not finish", "did-not-finish", "abgebrochen"},
}
_STATUS = {word: status for status, words in _STATUS_WORDS.items() for word in words}
_BINDING_WORDS = (
    ("audio", Binding.audiobook),
    ("kindle", Binding.ebook),
    ("ebook", Binding.ebook),
    ("e-book", Binding.ebook),
    ("nook", Binding.ebook),
    ("hardcover", Binding.hardcover),
    ("gebunden", Binding.hardcover),
    ("paperback", Binding.paperback),
    ("taschenbuch", Binding.paperback),
)
_CONDITION_WORDS = {
    "new": Condition.mint,
    "as new": Condition.near_mint,
    "like new": Condition.near_mint,
}


def clean(value: str | None) -> str | None:
    stripped = (value or "").strip()
    return stripped or None


def split_authors(value: str | None) -> list[str]:
    parts = _LIST_SEPARATORS.split(value or "")
    if len(parts) == 1 and " & " in parts[0]:
        parts = parts[0].split(" & ")
    return [part.strip() for part in parts if part.strip()]


def split_tags(value: str | None) -> list[str]:
    return [part.strip() for part in _TAG_SEPARATORS.split(value or "") if part.strip()]


def unwrap_excel_text(value: str | None) -> str | None:
    """Goodreads writes ISBNs as ``="9780547928227"`` so spreadsheets keep the leading zeros."""
    match = _WRAPPED.match(value or "")
    return clean(match.group(1)) if match else None


def parse_barcode(value: str | None, label: str = "ISBN") -> Parsed:
    code = unwrap_excel_text(value)
    if code is None:
        return None, None
    try:
        return isbn.normalise_barcode(code).code, None
    except isbn.InvalidBarcode:
        return None, f"ignored invalid {label} {code!r}"


def parse_date(value: str | None, label: str = "date") -> Parsed:
    text = clean(value)
    if text is None:
        return None, None
    for candidate, pattern in product((text, text[:10]), _DATE_FORMATS):  # 2020-01-02 10:11:12
        try:
            return datetime.strptime(candidate, pattern).date(), None
        except ValueError:
            continue
    return None, f"ignored unreadable {label} {text!r}"


def parse_published(value: str | None) -> Parsed:
    text = clean(value)
    if text is None:
        return None, None
    parsed, _ = parse_date(text)
    if isinstance(parsed, date):
        return parsed.isoformat(), None
    if re.fullmatch(r"\d{4}(-\d{2})?", text):
        return text, None
    year = _YEAR.search(text)
    if year:
        return year.group(1), None
    return None, f"ignored unreadable publication date {text!r}"


def parse_int(value: str | None, label: str) -> Parsed:
    """A whole number: ``1,024`` / ``1.024`` / ``1 024`` are a thousand and a bit (groups of
    three digits), ``312.0`` / ``312,00`` (spreadsheets and pandas) are 312."""
    text = clean(value)
    if text is None:
        return None, None
    if _GROUPED_INT.fullmatch(text):
        return int(re.sub(r"[.,\s]", "", text)), None
    if whole := _WHOLE_NUMBER.fullmatch(text):
        return int(whole[1]), None
    return None, f"ignored unreadable {label} {text!r}"


def _decimal_of(token: str) -> Decimal | None:
    """``1,234.50`` (US) / ``1.234,50`` (European, only with its decimal comma) / ``12,50``."""
    sign, digits = ("-", token[1:]) if token.startswith("-") else ("", token)
    if _US_GROUPED.fullmatch(digits):
        digits = digits.replace(",", "")
    elif _EU_GROUPED.fullmatch(digits):
        digits = digits.replace(".", "").replace(",", ".")
    elif _PLAIN_DECIMAL.fullmatch(digits):
        digits = digits.replace(",", ".")
    else:
        return None
    return Decimal(sign + digits)


def _decimal_places(number: Decimal) -> int:
    """Digits after the point (0 for whole numbers; NaN / infinity never get here)."""
    exponent = number.as_tuple().exponent
    return -exponent if isinstance(exponent, int) and exponent < 0 else 0


def parse_decimal(value: str | None, label: str, places: int | None = 2) -> Parsed:
    """The first standalone number of the cell, never digits glued together from several
    ("$1,234" is 1234, "Vol. 3" is 3, "1 of 3" is 1). A negative number, or one with more than
    ``places`` decimals, is ignored with a warning (prices and series numbers allow neither)."""
    text = clean(value)
    if text is None:
        return None, None
    token = _NUMBER_TOKEN.search(text)
    number = _decimal_of(token[0].rstrip(".,")) if token else None
    if number is None:
        return None, f"ignored unreadable {label} {text!r}"
    if number < 0:
        return None, f"ignored {label} {text!r}: must not be negative"
    if places is not None and _decimal_places(number.normalize()) > places:
        return None, f"ignored {label} {text!r}: at most {places} decimal places"
    if places is not None and _decimal_places(number) > places:
        number = number.quantize(Decimal(1).scaleb(-places))  # 12.500 -> 12.50
    return number, None


def parse_length_cell(value: str | None, label: str) -> Parsed:
    """A size cell in millimetres, or with its own unit ("19,8 cm", "5.1 in")."""
    text = clean(value)
    if text is None:
        return None, None
    length = parse_length(text, default_unit="mm")
    return (length, None) if length else (None, f"ignored unreadable {label} {text!r}")


def parse_size_cell(value: str | None) -> Parsed:
    """A combined size cell ("24 x 16 x 3.2 cm"): height x width x thickness, unit required."""
    text = clean(value)
    if text is None:
        return None, None
    found = parse_dimensions(text)
    if found is None:
        return None, f"ignored unreadable dimensions {text!r} (write e.g. 24 x 16 x 3.2 cm)"
    return found.model_dump(exclude_none=True), None


def _rating_and_scale(text: str) -> tuple[Decimal | None, Decimal, str | None]:
    """``(number, scale, warning)``: "9/10" is 9 of 10, "80%" 80 of 100, a bare number of 5."""
    match = _RATING_CELL.fullmatch(text)
    if match is None and ("/" in text or "%" in text):
        return None, _RATING_MAX, f"ignored unreadable rating {text!r}"
    if match is None:
        number, warning = parse_decimal(text, "rating", places=None)
        return (number if isinstance(number, Decimal) else None), _RATING_MAX, warning
    scale = Decimal(100) if match[3] else _RATING_MAX
    if match[2]:
        scale = Decimal(match[2].replace(",", "."))
    return Decimal(match[1].replace(",", ".")), scale, None


def parse_rating(value: str | None) -> Parsed:
    """0 means 'not rated' (Goodreads convention); stored on the 0-5 scale with one decimal.
    Other scales ("9/10", "4/5", "80%") are converted, not read digit by digit."""
    text = clean(value)
    if text is None:
        return None, None
    number, scale, warning = _rating_and_scale(text)
    if number is None:
        return None, warning
    if number == 0 and scale > 0:
        return None, None
    if not 0 < number <= scale:
        return None, f"ignored rating {text!r}: must be between 0 and {scale.normalize():f}"
    return (number * _RATING_MAX / scale).quantize(Decimal("0.1"), rounding=ROUND_HALF_UP), None


def parse_status(value: str | None) -> Parsed:
    text = clean(value)
    if text is None:
        return None, None
    status = _STATUS.get(text.lower().replace("_", " "))
    if status is None:
        return None, f"ignored unknown status {text!r}; used 'unread'"
    return status, None


def parse_binding(value: str | None) -> Parsed:
    text = clean(value)
    if text is None:
        return None, None
    lowered = text.lower()
    return next((b for word, b in _BINDING_WORDS if word in lowered), Binding.other), None


def parse_condition(value: str | None) -> Parsed:
    text = clean(value)
    if text is None:
        return None, None
    key = text.lower().replace("-", " ").replace("_", " ")
    known = {c.value.replace("_", " "): c for c in Condition}
    found = known.get(key) or _CONDITION_WORDS.get(key)
    return (found, None) if found else (None, f"ignored unknown condition {text!r}")


def currency_of(value: str | None) -> str | None:
    """A currency symbol, or a three-letter word that is a real ISO 4217 code (not "and")."""
    text = value or ""
    for symbol, code in _CURRENCY_SYMBOLS.items():
        if symbol in text:
            return code
    return next((c for word in _CURRENCY_WORD.findall(text) if (c := iso_currency(word))), None)


def strip_markup(value: str | None) -> str | None:
    """Goodreads reviews are HTML fragments (``<br/>`` for line breaks)."""
    text = re.sub(r"<br\s*/?>", "\n", value or "", flags=re.IGNORECASE)
    return clean(html.unescape(re.sub(r"<[^>]+>", "", text)))


def midnight_utc(day: date) -> datetime:
    return datetime(day.year, day.month, day.day, tzinfo=UTC)
