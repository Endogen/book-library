"""Which book of the library does an incoming record denote? (dedupe rules, pure + in-memory)

1. the preserved ``id`` (unless that id belongs to a different barcode: an id collision);
2. the barcode (EAN-13, already normalised by the record validators) when the record has one;
3. otherwise the exact normalised ``title`` + first author.
"""

import unicodedata
import uuid
from dataclasses import dataclass, field

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from booklib.models import Book, WishlistItem


def normalise_text(value: str) -> str:
    """Case-, accent-, width- and whitespace-insensitive form of a title or an author."""
    folded = unicodedata.normalize("NFKD", value).casefold()
    stripped = "".join(ch for ch in folded if not unicodedata.combining(ch))
    return " ".join(stripped.split())


def title_key(title: str, authors: list[str]) -> str:
    first_author = authors[0] if authors else ""
    return f"{normalise_text(title)}\x1f{normalise_text(first_author)}"


@dataclass
class LibraryIndex:
    """Lookup tables over every book already in the library (kept current during a run), or
    over every wish (``load(session, WishlistItem)``): the same identity rules apply to both."""

    barcodes: dict[str, uuid.UUID] = field(default_factory=dict)
    keys: dict[str, uuid.UUID] = field(default_factory=dict)
    known: dict[uuid.UUID, tuple[str | None, str]] = field(default_factory=dict)

    @classmethod
    async def load(
        cls, session: AsyncSession, model: type[Book] | type[WishlistItem] = Book
    ) -> "LibraryIndex":
        index = cls()
        rows = await session.execute(select(model.id, model.barcode, model.title, model.authors))
        for book_id, barcode, title, authors in rows:
            index.add(book_id, barcode, title, authors)
        return index

    def add(self, book_id: uuid.UUID, barcode: str | None, title: str, authors: list[str]) -> None:
        """Register (or re-register after an edit) a book."""
        self.forget(book_id)
        key = title_key(title, authors)
        self.known[book_id] = (barcode, key)
        if barcode:
            self.barcodes.setdefault(barcode, book_id)
        self.keys.setdefault(key, book_id)

    def forget(self, book_id: uuid.UUID) -> None:
        barcode, key = self.known.pop(book_id, (None, ""))
        if barcode and self.barcodes.get(barcode) == book_id:
            del self.barcodes[barcode]
        if self.keys.get(key) == book_id:
            del self.keys[key]

    def is_id_collision(self, book_id: uuid.UUID | None, barcode: str | None) -> bool:
        """The id exists but belongs to a book with another barcode (not the same book)."""
        if book_id is None or book_id not in self.known:
            return False
        existing = self.known[book_id][0]
        return bool(existing and barcode and existing != barcode)

    def find(
        self, book_id: uuid.UUID | None, barcode: str | None, title: str, authors: list[str]
    ) -> uuid.UUID | None:
        if book_id in self.known and not self.is_id_collision(book_id, barcode):
            return book_id
        if barcode:
            return self.barcodes.get(barcode)
        return self.keys.get(title_key(title, authors))

    def fresh_id(self, wanted: uuid.UUID | None) -> uuid.UUID:
        """The preserved id, or a new one when it is absent or already taken."""
        return wanted if wanted is not None and wanted not in self.known else uuid.uuid4()
