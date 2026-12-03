from typing import Annotated, Literal

from pydantic import (
    AfterValidator,
    BaseModel,
    ConfigDict,
    Field,
    StringConstraints,
    field_validator,
)

DEFAULT_COLUMNS = [
    "cover",
    "title",
    "authors",
    "published_date",
    "page_count",
    "rating",
    "read_status",
    "tags",
]
ViewName = Literal["shelf", "library", "list"]

MAX_COLUMNS = 40
# Column ids are identifiers the frontend defines (book fields); the backend only keeps them
# short and harmless, it does not know the list.
ColumnId = Annotated[str, StringConstraints(pattern=r"^[A-Za-z][A-Za-z0-9_.-]{0,39}$")]
# BCP-47-like: a language subtag, then hyphen-separated alphanumeric subtags ("de-DE").
Locale = Annotated[
    str, StringConstraints(pattern=r"^[A-Za-z]{2,8}(-[A-Za-z0-9]{1,8})*$", max_length=35)
]


def _unique(columns: list[str]) -> list[str]:
    if len(set(columns)) != len(columns):
        raise ValueError("columns must not contain duplicates")
    return columns


Columns = Annotated[
    list[ColumnId], Field(min_length=1, max_length=MAX_COLUMNS), AfterValidator(_unique)
]


class UiSettings(BaseModel):
    model_config = ConfigDict(extra="forbid")

    columns: Columns = Field(default_factory=lambda: list(DEFAULT_COLUMNS))
    default_view: ViewName = "shelf"


class SiteSettings(BaseModel):
    """Public subset of ``app_settings`` (never contains secrets)."""

    model_config = ConfigDict(extra="forbid")

    ui: UiSettings = Field(default_factory=UiSettings)
    currency: str = Field(default="EUR", pattern=r"^[A-Z]{3}$")
    locale: Locale = "en"


class UiSettingsUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    columns: Columns | None = None
    default_view: ViewName | None = None


class SiteSettingsUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    ui: UiSettingsUpdate | None = None
    currency: str | None = Field(default=None, pattern=r"^[A-Za-z]{3}$")
    locale: Locale | None = None

    @field_validator("currency")
    @classmethod
    def _upper(cls, value: str | None) -> str | None:
        return value.upper() if value else value
