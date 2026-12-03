"""Turn provider-specific raw values into the library's normalised shapes. Pure functions.

Conventions (ARCHITECTURE.md section 3/5): language ISO 639-1, dates ``YYYY[-MM[-DD]]``,
authors as "First Last", categories title-cased / deduplicated / capped at 8.
"""

import re
import unicodedata
from collections.abc import Iterable
from decimal import Decimal, InvalidOperation
from typing import Any

from booklib.models.enums import Binding
from booklib.schemas.candidate import BookCandidate
from booklib.services import isbn

MAX_CATEGORIES = 8
_MAX_CATEGORY_LENGTH = 60

# ISO 639-2 (B and T), ISO 639-1 and English/German names -> ISO 639-1
_LANGUAGES: dict[str, str] = {}
for _code, _aliases in {
    "en": "eng english englisch",
    "de": "ger deu german deutsch",
    "fr": "fre fra french francais französisch",
    "es": "spa spanish espanol spanisch",
    "it": "ita italian italiano italienisch",
    "pt": "por portuguese portugues portugiesisch",
    "nl": "dut nld dutch nederlands niederländisch",
    "sv": "swe swedish svenska schwedisch",
    "da": "dan danish dansk",
    "no": "nor norwegian norsk nob nno",
    "fi": "fin finnish suomi",
    "pl": "pol polish polski polnisch",
    "cs": "cze ces czech tschechisch",
    "sk": "slo slk slovak",
    "hu": "hun hungarian ungarisch",
    "ro": "rum ron romanian",
    "ru": "rus russian russisch",
    "uk": "ukr ukrainian",
    "el": "gre ell greek griechisch",
    "tr": "tur turkish türkisch",
    "ar": "ara arabic arabisch",
    "he": "heb hebrew hebräisch",
    "hi": "hin hindi",
    "ja": "jpn japanese japanisch",
    "zh": "chi zho chinese chinesisch",
    "ko": "kor korean koreanisch",
    "la": "lat latin latein",
    "ca": "cat catalan",
    "hr": "hrv croatian",
    "sr": "srp serbian",
    "bg": "bul bulgarian",
    "sl": "slv slovenian",
    "lt": "lit lithuanian",
    "lv": "lav latvian",
    "et": "est estonian",
    "is": "ice isl icelandic",
}.items():
    _LANGUAGES[_code] = _code
    _LANGUAGES.update({alias: _code for alias in _aliases.split()})

_MONTHS = {
    name: number
    for number, names in enumerate(
        [
            "jan january januar",
            "feb february februar",
            "mar march märz maerz",
            "apr april",
            "may mai",
            "jun june juni",
            "jul july juli",
            "aug august",
            "sep sept september",
            "oct october oktober okt",
            "nov november",
            "dec december dezember dez",
        ],
        start=1,
    )
    for name in names.split()
}
_ISO_DATE = re.compile(r"^\D{0,2}(\d{4})(?:-(\d{2})(?:-(\d{2}))?)?")
_WORD_DATE = re.compile(
    r"(?:(\d{1,2})[.\s]+)?([a-zäéû]{3,9})\.?,?\s+(?:(\d{1,2}),?\s+)?(\d{4})", re.I
)
_YEAR = re.compile(r"(?<!\d)(1\d{3}|20\d{2})(?!\d)")


def language_code(value: Any) -> str | None:
    """'eng' / 'ger' / 'de-DE' / 'German' -> 'en' / 'de' / 'de' / 'de'."""
    if not isinstance(value, str):
        return None
    text = value.strip().casefold().split("/")[-1]
    return _LANGUAGES.get(text) or _LANGUAGES.get(re.split(r"[-_]", text)[0])


def _valid_parts(year: str, month: str | None, day: str | None) -> str | None:
    if month is not None and not 1 <= int(month) <= 12:
        month = day = None
    if day is not None and not 1 <= int(day) <= 31:
        day = None
    return "-".join(part for part in (year, month, day) if part)


def published_date(value: Any) -> str | None:
    """Keep the precision the source has: YYYY, YYYY-MM or YYYY-MM-DD."""
    if isinstance(value, int):
        value = str(value)
    if not isinstance(value, str) or not value.strip():
        return None
    text = value.strip()
    if match := _ISO_DATE.match(text):
        return _valid_parts(*match.groups())
    if (match := _WORD_DATE.search(text)) and (month := _MONTHS.get(match[2].casefold())):
        day = match[1] or match[3]
        return _valid_parts(match[4], f"{month:02d}", f"{int(day):02d}" if day else None)
    year = _YEAR.search(text)
    return year[1] if year else None


def page_count(value: Any) -> int | None:
    if isinstance(value, bool):
        return None
    if isinstance(value, str):
        match = re.search(r"\d+", value)
        value = match[0] if match else None
    try:
        count = int(value)  # type: ignore[arg-type]
    except (TypeError, ValueError):
        return None
    return count if 0 < count < 100000 else None


def author_name(raw: str) -> str:
    """'Tolkien, J.R.R.' -> 'J.R.R. Tolkien'; other spellings only get whitespace cleaned."""
    text = " ".join(nfc(raw).split())
    last, comma, first = text.partition(",")
    if comma and first.strip() and "," not in first:
        return f"{first.strip()} {last.strip()}"
    return text


def clean_authors(values: Iterable[Any]) -> list[str]:
    seen: dict[str, str] = {}
    for value in values:
        if isinstance(value, str) and (name := author_name(value)) and name.lower() != "et al.":
            seen.setdefault(name.casefold(), name)
    return list(seen.values())


def _title_case(text: str) -> str:
    return " ".join(
        word[:1].upper() + word[1:] if word.islower() else word for word in text.split()
    )


def _is_category_noise(text: str) -> bool:
    return not text or "_" in text or len(text) > _MAX_CATEGORY_LENGTH or text.isdigit()


def clean_categories(values: Iterable[Any], limit: int = MAX_CATEGORIES) -> list[str]:
    """Split 'Fiction / Classics', drop machine tags, title-case, dedupe, cap."""
    seen: dict[str, str] = {}
    for value in values:
        if not isinstance(value, str):
            continue
        for part in re.split(r"\s+/\s+|;", value):
            text = _title_case(nfc(part).strip())
            if not _is_category_noise(text):
                seen.setdefault(text.casefold(), text)
    return list(seen.values())[:limit]


_BINDING_WORDS = {  # checked in order: 'audio' before 'ebook' before print formats
    Binding.audiobook: "audio",
    Binding.ebook: "ebook e-book kindle epub digital online-ressource",
    Binding.hardcover: "hardcover hardback gebunden pappband leinen cloth gb. pp. lw.",
    Binding.paperback: (
        "paperback taschenbuch softcover kartoniert broschur broschiert mass-market "
        "trade-paper kt. br."
    ),
}


def binding_of(value: Any) -> Binding | None:
    if not isinstance(value, str):
        return None
    text = value.casefold()
    for binding, words in _BINDING_WORDS.items():
        if any(word in text for word in words.split()):
            return binding
    return Binding.other if text.strip() else None


def money(value: Any) -> Decimal | None:
    """'29.90', 29.9, '29,90' -> Decimal('29.90'); None when not a non-negative number."""
    if value is None or isinstance(value, bool):
        return None
    text = str(value).strip().replace(",", ".")
    try:
        amount = Decimal(text)
    except InvalidOperation:
        return None
    return amount.quantize(Decimal("0.01")) if amount.is_finite() and amount >= 0 else None


def clean_text(value: Any, limit: int = 20000) -> str | None:
    if not isinstance(value, str):
        return None
    text = nfc(value).replace("\r\n", "\n").strip()
    return text[:limit] or None


def nfc(text: str) -> str:
    """Composed form: catalogues (DNB) deliver 'a' + combining diaeresis, users type 'ä'."""
    return unicodedata.normalize("NFC", text)


def ascii_fold(text: str) -> str:
    """Casefold and strip diacritics ('Fiódor' -> 'fiodor')."""
    decomposed = unicodedata.normalize("NFKD", text.casefold())
    return "".join(char for char in decomposed if not unicodedata.combining(char))


def make_candidate(provider: str, **raw: Any) -> BookCandidate | None:
    """Build a normalised candidate from raw provider values; None when there is no title."""
    title = clean_text(raw.get("title"), 500)
    if not title:
        return None
    code = barcode_of(raw.get("barcode")) or barcode_of(raw.get("isbn10"))
    return BookCandidate(
        title=title,
        provider=provider,
        subtitle=clean_text(raw.get("subtitle"), 500),
        authors=clean_authors(raw.get("authors") or []),
        barcode=code,
        isbn10=isbn.isbn13_to_isbn10(code) if code else None,
        publisher=clean_text(raw.get("publisher"), 500),
        published_date=published_date(raw.get("published_date")),
        language=language_code(raw.get("language")),
        page_count=page_count(raw.get("page_count")),
        summary=clean_text(raw.get("summary")),
        categories=clean_categories(raw.get("categories") or []),
        binding=binding_of(raw.get("binding")),
        dimensions=raw.get("dimensions"),
        cover_url=raw.get("cover_url") or None,
        provider_url=raw.get("provider_url") or None,
        list_price=money(raw.get("list_price")),
        currency=raw.get("currency") if raw.get("list_price") is not None else None,
        availability=raw.get("availability"),
        community_rating=raw.get("community_rating"),
        community_ratings_count=raw.get("community_ratings_count"),
    )


def barcode_of(value: Any) -> str | None:
    if not isinstance(value, str):
        return None
    try:
        return isbn.normalise_barcode(value).code
    except isbn.InvalidBarcode:
        return None
