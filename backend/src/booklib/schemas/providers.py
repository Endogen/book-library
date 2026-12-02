from pydantic import BaseModel, ConfigDict, Field

from booklib.providers.base import Capability


class ConfigFieldOut(BaseModel):
    field: str
    label: str
    secret: bool
    required: bool


class ProviderOut(BaseModel):
    key: str
    name: str
    enabled: bool
    is_default: bool
    priority: int
    configured: bool
    capabilities: list[Capability]
    config_schema: list[ConfigFieldOut]
    has_secrets: dict[str, bool] = Field(description="Per secret field: is a value stored?")
    config: dict[str, str] = Field(description="Stored values of NON-secret fields only")


class ProviderUpdate(BaseModel):
    """Partial update. In ``config``: a string sets, null/blank clears, omitted keeps."""

    model_config = ConfigDict(extra="forbid")

    enabled: bool | None = None
    is_default: bool | None = None
    priority: int | None = Field(default=None, ge=0, le=10000)
    config: dict[str, str | None] | None = None
