"""Analytics dashboards (ARCHITECTURE.md section 5): metadata columns + the widget definition."""

import uuid
from datetime import datetime
from typing import Any

from sqlalchemy import Boolean, func, text
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from booklib.models.base import Base


class Dashboard(Base):
    """``definition`` = ``{global_filter, date_range, widgets: [...]}`` (validated on write)."""

    __tablename__ = "dashboards"
    __mapper_args__ = {"eager_defaults": True}

    id: Mapped[uuid.UUID] = mapped_column(
        primary_key=True, default=uuid.uuid4, server_default=text("gen_random_uuid()")
    )
    slug: Mapped[str | None] = mapped_column(unique=True)  # set for the built-in dashboards
    name: Mapped[str]
    icon: Mapped[str | None]
    is_default: Mapped[bool] = mapped_column(Boolean, server_default=text("false"))
    definition: Mapped[dict[str, Any]] = mapped_column(JSONB, server_default=text("'{}'::jsonb"))
    position: Mapped[int] = mapped_column(server_default=text("0"))
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(server_default=func.now(), onupdate=func.now())
