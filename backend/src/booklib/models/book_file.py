import uuid
from datetime import datetime

from sqlalchemy import BigInteger, ForeignKey, LargeBinary, func, text
from sqlalchemy.orm import Mapped, mapped_column

from booklib.models.base import Base, pg_enum
from booklib.models.enums import FileKind


class BookFile(Base):
    """A digital copy of a book. ``data``/``text_content`` are deferred (large)."""

    __tablename__ = "book_files"

    id: Mapped[uuid.UUID] = mapped_column(
        primary_key=True, default=uuid.uuid4, server_default=text("gen_random_uuid()")
    )
    book_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("books.id", ondelete="CASCADE"))
    kind: Mapped[FileKind] = mapped_column(pg_enum(FileKind, "file_kind"))
    filename: Mapped[str]
    mime: Mapped[str]
    size_bytes: Mapped[int] = mapped_column(BigInteger)
    sha256: Mapped[str]
    data: Mapped[bytes] = mapped_column(LargeBinary, deferred=True)
    text_content: Mapped[str | None] = mapped_column(deferred=True)
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())
