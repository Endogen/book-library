"""Use-cases of the backup / migration feature, shared by the REST API, the CLI and MCP."""

import uuid
from typing import IO

from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from booklib.errors import ValidationFailed
from booklib.exporting.export import ExportOptions, build_archive
from booklib.providers.registry import ProviderRegistry


def parse_id_list(raw: str) -> tuple[uuid.UUID, ...]:
    """``a,b,c`` -> unique UUIDs in order; anything malformed is a 422."""
    parts = [part.strip() for part in raw.split(",") if part.strip()]
    if not parts:
        raise ValidationFailed("'ids' must list at least one book id", code="validation_error")
    try:
        return tuple(dict.fromkeys(uuid.UUID(part) for part in parts))
    except ValueError as error:
        raise ValidationFailed(f"'ids' contains an invalid id: {error}") from error


async def export_archive(
    factory: async_sessionmaker[AsyncSession], registry: ProviderRegistry, options: ExportOptions
) -> IO[bytes]:
    """Build the archive in its own session (one consistent snapshot) and return the temp file."""
    async with factory() as session:
        return await build_archive(session, options, registry)
