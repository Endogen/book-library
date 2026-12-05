"""Who is looking: the owner (session cookie or API token) or an anonymous visitor.

Every read that can carry the owner's private data takes a ``Viewer``. A visitor gets the book
without purchase data, notes (the book's and those on its reads and quotes), shelf location,
loans and digital copies (``redact_book``), and
cannot reach those through filters, sorts or analytics (``services.analytics.privacy``).
"""

from dataclasses import dataclass

from booklib.schemas.book import BookOut, BookSummary


@dataclass(frozen=True)
class Viewer:
    is_owner: bool


OWNER = Viewer(is_owner=True)
VISITOR = Viewer(is_owner=False)

# Set to null for a visitor. ``condition``, ``buy_currency``, live prices and the price history
# stay public. ``files`` becomes [] and ``has_file`` false (see ``redact_book``).
PRIVATE_BOOK_FIELDS = ("buy_price", "buy_date", "bought_at", "notes", "lent_to", "location")


def redact_book[Book: (BookSummary, BookOut)](book: Book, viewer: Viewer) -> Book:
    """The same book without the owner's private fields (unchanged for the owner)."""
    if viewer.is_owner:
        return book
    for name in PRIVATE_BOOK_FIELDS:
        if name in type(book).model_fields:
            setattr(book, name, None)
    book.has_file = False
    if isinstance(book, BookOut):
        _redact_detail(book)
    return book


def _redact_detail(book: BookOut) -> None:
    book.files = []
    book.loans = []
    for reading in book.readings:
        reading.note = None
    for quote in book.quotes:
        quote.note = None
