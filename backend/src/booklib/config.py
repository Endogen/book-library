"""Environment-driven settings (prefix ``BOOKLIB_``)."""

from typing import Annotated

from pydantic import Field, SecretStr, field_validator
from pydantic_settings import BaseSettings, NoDecode, SettingsConfigDict

DEFAULT_DATABASE_URL = "postgresql+asyncpg://postgres:postgres@127.0.0.1:5432/booklib"


def to_asyncpg_url(url: str) -> str:
    """Accept plain ``postgresql://`` URLs (docker-compose, pgserver) and force asyncpg."""
    for prefix in ("postgresql://", "postgres://"):
        if url.startswith(prefix):
            return "postgresql+asyncpg://" + url[len(prefix) :]
    return url


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_prefix="BOOKLIB_", env_file=("../.env", ".env"), extra="ignore"
    )

    database_url: str = DEFAULT_DATABASE_URL
    admin_password: SecretStr | None = None
    secret_key: SecretStr | None = None
    max_upload_mb: int = Field(default=200, ge=1)
    cors_origins: Annotated[list[str], NoDecode] = [
        "http://localhost:3000",
        "http://127.0.0.1:3000",
    ]
    cookie_secure: bool = False
    trust_proxy: bool = False
    # With trust_proxy: how many proxies of ours append to X-Forwarded-For (read from the right).
    trusted_proxy_hops: int = Field(default=1, ge=1)
    # First-run /auth/setup is only open from a loopback client unless this is true.
    allow_remote_setup: bool = False
    session_days: int = Field(default=30, ge=1)
    login_max_attempts: int = Field(default=5, ge=1)
    login_window_s: int = Field(default=900, ge=1)
    login_fail_delay_s: float = Field(default=0.5, ge=0)
    password_time_cost: int = Field(default=3, ge=1)
    password_memory_kib: int = Field(default=65536, ge=8)
    thumbnail_cache_mb: int = Field(default=64, ge=1)
    provider_timeout_s: float = Field(default=8.0, gt=0)  # per provider, lookup + live price
    price_refresh_hours: float = Field(default=0, ge=0)  # 0 = background price refresh off
    # Orphan-image sweep inside the app (cron CLI alternative): 0 = off; grace as for the CLI.
    image_cleanup_interval_minutes: float = Field(default=0, ge=0)
    image_cleanup_grace_minutes: float = Field(default=60, ge=1)
    # MCP server (docs/MCP.md): bearer tokens, generous per-token rate limit, request size guard
    mcp_require_token: bool = True  # False = read tools also work without a token
    mcp_rate_limit_per_min: int = Field(default=600, ge=0)  # per token, 0 = unlimited
    mcp_max_request_kb: int = Field(default=2048, ge=16)
    mcp_token: SecretStr | None = None  # stdio only: validated at start when set
    public_url: str | None = None  # absolute origin used in signed export links
    export_link_ttl_s: int = Field(default=600, ge=30)

    @field_validator("database_url")
    @classmethod
    def _asyncpg(cls, value: str) -> str:
        return to_asyncpg_url(value)

    @field_validator("admin_password", "secret_key", "mcp_token", "public_url", mode="before")
    @classmethod
    def _blank_is_unset(cls, value: object) -> object:
        """docker-compose passes empty strings for unset variables."""
        return None if isinstance(value, str) and not value.strip() else value

    @field_validator("cors_origins", mode="before")
    @classmethod
    def _split_origins(cls, value: object) -> object:
        if isinstance(value, str):
            return [part.strip() for part in value.split(",") if part.strip()]
        return value

    @property
    def max_upload_bytes(self) -> int:
        return self.max_upload_mb * 1024 * 1024
