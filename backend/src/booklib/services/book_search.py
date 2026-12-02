"""Full-text + typo-tolerant search over books.

Three signals are OR-ed together:
* prefix full-text match on the generated ``search_vector`` (GIN-indexed),
* trigram containment of the query in ``title + authors`` (GIN-indexed overlap prefilter),
* exact barcode when the query is an ISBN/EAN.
"""

import re

from sqlalchemy import Boolean, ColumnElement, Float, and_, func, literal_column, or_
from sqlalchemy.dialects.postgresql import ARRAY
from sqlalchemy.types import Text

from booklib.models import Book
from booklib.services.isbn import InvalidBarcode, normalise_barcode

FUZZY_MIN_CHARS = 4
FUZZY_MIN_CONTAINMENT = 0.45
_WORD = re.compile(r"[^\W_]+")


def tokens(query: str) -> list[str]:
    return _WORD.findall(query.lower())


def _tsquery(words: list[str]) -> ColumnElement:
    return func.to_tsquery("simple", " & ".join(f"{word}:*" for word in words))


def _doc_trigrams() -> ColumnElement:
    """Must match the expression of index ``ix_books_trigrams`` exactly."""
    joined = func.lower(Book.title).op("||")(literal_column("' '"))
    joined = joined.op("||")(func.booklib_array_join(Book.authors))
    return func.booklib_trigrams(joined, type_=ARRAY(Text))


def _query_trigrams(words: list[str]) -> ColumnElement:
    return func.booklib_trigrams(" ".join(words), type_=ARRAY(Text))


def _containment(words: list[str]) -> ColumnElement:
    return func.booklib_trigram_containment(_query_trigrams(words), _doc_trigrams(), type_=Float)


def _fuzzy(words: list[str]) -> ColumnElement | None:
    if len("".join(words)) < FUZZY_MIN_CHARS:
        return None
    overlaps = _doc_trigrams().op("&&", return_type=Boolean)(_query_trigrams(words))
    return and_(overlaps, _containment(words) >= FUZZY_MIN_CONTAINMENT)


def _barcode(query: str) -> ColumnElement | None:
    try:
        return Book.barcode == normalise_barcode(query).code
    except InvalidBarcode:
        return None


def search_condition(query: str) -> ColumnElement[bool]:
    words = tokens(query)
    if not words:
        return literal_column("false")
    candidates = [
        Book.search_vector.op("@@", return_type=Boolean)(_tsquery(words)),
        _fuzzy(words),
        _barcode(query),
    ]
    return or_(*(c for c in candidates if c is not None))


def relevance(query: str) -> ColumnElement | None:
    """Higher is better: full-text rank plus trigram containment. None if nothing to rank."""
    words = tokens(query)
    if not words:
        return None
    return func.ts_rank(Book.search_vector, _tsquery(words)) + _containment(words)
