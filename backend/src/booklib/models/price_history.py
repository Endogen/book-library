import uuid
from datetime import datetime
from decimal import Decimal

from sqlalchemy import ForeignKey, Numeric, func, text
from sqlalchemy.orm import Mapped, mapped_column

from booklib.models.base import Base, pg_enum
from booklib.models.enums import Availability


class PriceHistory(Base):
    __tablename__ = "price_history"

    id: Mapped[uuid.UUID] = mapped_column(
        primary_key=True, default=uuid.uuid4, server_default=text("gen_random_uuid()")
    )
    book_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("books.id", ondelete="CASCADE"))
    price: Mapped[Decimal | None] = mapped_column(Numeric(12, 2))
    currency: Mapped[str | None]
    availability: Mapped[Availability] = mapped_column(
        pg_enum(Availability, "availability"), server_default=text("'unknown'")
    )
    source: Mapped[str]
    checked_at: Mapped[datetime] = mapped_column(server_default=func.now())
