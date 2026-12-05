import uuid
from datetime import datetime
from decimal import Decimal

from sqlalchemy import ForeignKey, Numeric, func, text
from sqlalchemy.orm import Mapped, mapped_column

from booklib.models.base import Base, pg_enum
from booklib.models.enums import Availability, Binding, WishPriority

_EMPTY_ARRAY = text("'{}'::text[]")


class WishlistItem(Base):
    """A book the owner wants but does not own yet (ARCHITECTURE.md §3, *wishlist_items*).

    Deliberately not a row of ``books``: the collection, its analytics and its public view stay
    exactly what the owner has. The metadata columns mirror the book's, so "mark as bought"
    becomes a ``BookCreate`` without retyping anything.
    """

    __tablename__ = "wishlist_items"
    __mapper_args__ = {"eager_defaults": True}

    id: Mapped[uuid.UUID] = mapped_column(
        primary_key=True, default=uuid.uuid4, server_default=text("gen_random_uuid()")
    )
    # --- the book wanted
    title: Mapped[str]
    subtitle: Mapped[str | None]
    authors: Mapped[list[str]] = mapped_column(server_default=_EMPTY_ARRAY)
    barcode: Mapped[str | None] = mapped_column(unique=True)
    isbn10: Mapped[str | None]
    publisher: Mapped[str | None]
    published_date: Mapped[str | None]
    language: Mapped[str | None]
    page_count: Mapped[int | None]
    summary: Mapped[str | None]
    series_name: Mapped[str | None]
    series_index: Mapped[Decimal | None] = mapped_column(Numeric)
    categories: Mapped[list[str]] = mapped_column(server_default=_EMPTY_ARRAY)
    binding: Mapped[Binding | None] = mapped_column(pg_enum(Binding, "binding"))
    cover_image_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("images.id", ondelete="SET NULL")
    )
    metadata_source: Mapped[str | None]
    # --- why and for how much
    priority: Mapped[WishPriority] = mapped_column(
        pg_enum(WishPriority, "wish_priority"), server_default=text("'medium'")
    )
    notes: Mapped[str | None]
    target_price: Mapped[Decimal | None] = mapped_column(Numeric(12, 2))
    target_currency: Mapped[str | None]
    list_price: Mapped[Decimal | None] = mapped_column(Numeric(12, 2))
    list_currency: Mapped[str | None]
    # --- latest live quote (no history: that starts once the book is bought)
    live_price: Mapped[Decimal | None] = mapped_column(Numeric(12, 2))
    live_currency: Mapped[str | None]
    live_availability: Mapped[Availability | None] = mapped_column(
        pg_enum(Availability, "availability")
    )
    live_source: Mapped[str | None]
    live_url: Mapped[str | None]
    live_checked_at: Mapped[datetime | None]
    # --- meta
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(server_default=func.now(), onupdate=func.now())
