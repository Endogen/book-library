from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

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


class UiSettings(BaseModel):
    model_config = ConfigDict(extra="forbid")

    columns: list[str] = Field(default_factory=lambda: list(DEFAULT_COLUMNS), min_length=1)
    default_view: ViewName = "shelf"


class SiteSettings(BaseModel):
    """Public subset of ``app_settings`` (never contains secrets)."""

    model_config = ConfigDict(extra="forbid")

    ui: UiSettings = Field(default_factory=UiSettings)
    currency: str = Field(default="EUR", pattern=r"^[A-Z]{3}$")
    locale: str = Field(default="en", min_length=2, max_length=16)


class UiSettingsUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    columns: list[str] | None = Field(default=None, min_length=1)
    default_view: ViewName | None = None


class SiteSettingsUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    ui: UiSettingsUpdate | None = None
    currency: str | None = Field(default=None, pattern=r"^[A-Za-z]{3}$")
    locale: str | None = Field(default=None, min_length=2, max_length=16)

    @field_validator("currency")
    @classmethod
    def _upper(cls, value: str | None) -> str | None:
        return value.upper() if value else value
