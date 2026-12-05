"""Query-string models for listing/filtering books.

``BookFilters`` is shared with the analytics drill-down (``book_filters``: the same
params as /books); ``BookSortQuery`` adds sorting (``/books/ids``), ``BookListQuery``
adds pagination.
"""

import re
from decimal import Decimal
from typing import Annotated

from pydantic import BaseModel, ConfigDict, Field, field_validator

from booklib.models.enums import Binding, Condition, Rarity, ReadStatus

SORT_KEYS = ("title", "author", "added", "published", "rating", "pages", "price", "rarity")
SORT_KEYS_WITH_RELEVANCE = (*SORT_KEYS, "relevance")
_SORT_PATTERN = re.compile(rf"-?({'|'.join(SORT_KEYS_WITH_RELEVANCE)})")


class BookFilters(BaseModel):
    """Repeated values: ``author``/``tag``/``category`` must ALL match (AND);
    ``rarity``/``condition``/``read_status``/``binding``/``language`` match ANY (OR)."""

    model_config = ConfigDict(extra="forbid")

    q: str | None = Field(default=None, max_length=200, description="Full-text + fuzzy search")
    author: list[str] = []
    tag: list[str] = []
    category: list[str] = []
    rarity: list[Rarity] = []
    condition: list[Condition] = []
    read_status: list[ReadStatus] = []
    binding: list[Binding] = []
    language: list[str] = []
    has_file: bool | None = None
    on_loan: bool | None = Field(default=None, description="Lent to someone now (owner only)")
    signed: bool | None = None
    first_edition: bool | None = None
    rating_min: Annotated[float, Field(ge=0, le=5)] | None = None
    pages_min: Annotated[int, Field(ge=0)] | None = None
    pages_max: Annotated[int, Field(ge=0)] | None = None
    year_min: Annotated[int, Field(ge=0, le=9999)] | None = None
    year_max: Annotated[int, Field(ge=0, le=9999)] | None = None
    price_min: Annotated[Decimal, Field(ge=0)] | None = None
    price_max: Annotated[Decimal, Field(ge=0)] | None = None

    @field_validator("q", mode="before")
    @classmethod
    def _blank_q(cls, value: object) -> object:
        if isinstance(value, str):
            return value.strip() or None
        return value


class BookSortQuery(BookFilters):
    """The filters plus an order: ``GET /books/ids`` (every match, no paging)."""

    sort: str | None = Field(
        default=None,
        description=f"One of {', '.join(SORT_KEYS)} (prefix '-' for descending). "
        "Defaults to relevance when `q` is given, else title.",
    )

    @field_validator("sort")
    @classmethod
    def _valid_sort(cls, value: str | None) -> str | None:
        if value is not None and not _SORT_PATTERN.fullmatch(value):
            raise ValueError(
                f"sort must be one of {', '.join(SORT_KEYS)} (optionally prefixed by -)"
            )
        return value


class BookListQuery(BookSortQuery):
    limit: Annotated[int, Field(ge=1, le=200)] = 50
    offset: Annotated[int, Field(ge=0)] = 0
