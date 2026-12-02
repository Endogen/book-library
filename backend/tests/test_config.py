"""Settings parsing from the environment."""

import pytest

from booklib.config import Settings


def load(monkeypatch: pytest.MonkeyPatch, **env: str) -> Settings:
    for key, value in env.items():
        monkeypatch.setenv(f"BOOKLIB_{key.upper()}", value)
    return Settings(_env_file=None)


def test_plain_postgres_urls_are_converted_to_asyncpg(monkeypatch: pytest.MonkeyPatch) -> None:
    settings = load(monkeypatch, database_url="postgresql://u:p@db:5432/codex")
    assert settings.database_url == "postgresql+asyncpg://u:p@db:5432/codex"
    already = load(monkeypatch, database_url="postgresql+asyncpg://u:p@db/x")
    assert already.database_url == "postgresql+asyncpg://u:p@db/x"


def test_cors_origins_are_comma_separated(monkeypatch: pytest.MonkeyPatch) -> None:
    settings = load(monkeypatch, cors_origins="https://a.example, https://b.example ,")
    assert settings.cors_origins == ["https://a.example", "https://b.example"]


def test_blank_secrets_count_as_unset(monkeypatch: pytest.MonkeyPatch) -> None:
    settings = load(monkeypatch, admin_password="", secret_key="  ")
    assert settings.admin_password is None
    assert settings.secret_key is None


def test_upload_limit_in_bytes(monkeypatch: pytest.MonkeyPatch) -> None:
    assert load(monkeypatch, max_upload_mb="3").max_upload_bytes == 3 * 1024 * 1024


def test_upload_limit_defaults_to_200_mb() -> None:
    assert Settings(_env_file=None).max_upload_mb == 200
