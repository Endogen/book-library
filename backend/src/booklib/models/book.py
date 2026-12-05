import uuid
from datetime import date, datetime
from decimal import Decimal
from typing import Any

from sqlalchemy import Computed, ForeignKey, Integer, Numeric, func, text
from sqlalchemy.dialects.postgresql import TSVECTOR
from sqlalchemy.orm import Mapped, mapped_column

from booklib.models.base import Base, pg_enum
from booklib.models.enums import Availability, Binding, Condition, Rarity, ReadStatus

_EMPTY_ARRAY = text("'{}'::text[]")


class Book(Base):
    """A book in the collection (ARCHITECTURE.md §3).

    ``search_vector`` and ``published_year`` are generated columns defined in the
    initial migration; they are read-only here.
    """

    __tablename__ = "books"
    __mapper_args__ = {"eager_defaults": True}

    id: Mapped[uuid.UUID] = mapped_column(
        primary_key=True, default=uuid.uuid4, server_default=text("gen_random_uuid()")
    )
    # --- general
    title: Mapped[str]
    subtitle: Mapped[str | None]
    authors: Mapped[list[str]] = mapped_column(server_default=_EMPTY_ARRAY)
    barcode: Mapped[str | None] = mapped_column(unique=True)
    isbn10: Mapped[str | None]
    publisher: Mapped[str | None]
    published_date: Mapped[str | None]
    published_year: Mapped[int | None] = mapped_column(
        Integer,
        Computed(
            "CASE WHEN published_date ~ '^[0-9]{4}' THEN substr(published_date, 1, 4)::int END",
            persisted=True,
        ),
    )
    language: Mapped[str | None]
    page_count: Mapped[int | None]
    summary: Mapped[str | None]
    series_name: Mapped[str | None]
    series_index: Mapped[Decimal | None] = mapped_column(Numeric)
    edition: Mapped[str | None]
    binding: Mapped[Binding | None] = mapped_column(pg_enum(Binding, "binding"))
    rarity: Mapped[Rarity | None] = mapped_column(pg_enum(Rarity, "rarity"))
    rating: Mapped[Decimal | None] = mapped_column(Numeric(2, 1))
    cover_image_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("images.id", ondelete="SET NULL")
    )
    spine_image_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("images.id", ondelete="SET NULL")
    )
    spine_color: Mapped[str | None]
    dimensions: Mapped[dict[str, Any] | None]
    # --- collector
    tags: Mapped[list[str]] = mapped_column(server_default=_EMPTY_ARRAY)
    categories: Mapped[list[str]] = mapped_column(server_default=_EMPTY_ARRAY)
    condition: Mapped[Condition | None] = mapped_column(pg_enum(Condition, "condition"))
    buy_price: Mapped[Decimal | None] = mapped_column(Numeric(12, 2))
    buy_currency: Mapped[str | None]
    buy_date: Mapped[date | None]
    bought_at: Mapped[str | None]
    is_signed: Mapped[bool] = mapped_column(server_default=text("false"))
    is_first_edition: Mapped[bool] = mapped_column(server_default=text("false"))
    read_status: Mapped[ReadStatus] = mapped_column(
        pg_enum(ReadStatus, "read_status"), server_default=text("'unread'")
    )
    started_date: Mapped[date | None]
    read_date: Mapped[date | None]
    location: Mapped[str | None]
    lent_to: Mapped[str | None]
    notes: Mapped[str | None]
    review: Mapped[str | None]
    # Reading position of the open read; the reading log (``readings``) keeps it null otherwise.
    current_page: Mapped[int | None]
    # --- live market data
    live_price: Mapped[Decimal | None] = mapped_column(Numeric(12, 2))
    live_currency: Mapped[str | None]
    live_availability: Mapped[Availability | None] = mapped_column(
        pg_enum(Availability, "availability")
    )
    live_source: Mapped[str | None]
    live_url: Mapped[str | None]
    live_checked_at: Mapped[datetime | None]
    # --- meta
    metadata_source: Mapped[str | None]
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(server_default=func.now(), onupdate=func.now())
    search_vector: Mapped[Any] = mapped_column(
        TSVECTOR,
        Computed("to_tsvector('simple', title)", persisted=True),  # real expr: migration 0001
        deferred=True,
    )
