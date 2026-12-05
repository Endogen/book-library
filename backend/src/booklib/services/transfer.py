"""Use-cases of the backup / migration feature, shared by the REST API, the CLI and MCP."""

import asyncio
import uuid
from typing import IO

from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from booklib.errors import ValidationFailed
from booklib.exporting import importer, settings_io
from booklib.exporting.export import ExportOptions, build_archive
from booklib.exporting.importer import ImportOptions, NoAssets, import_records
from booklib.exporting.reader import ArchiveLimits, ArchiveReader
from booklib.exporting.sources.csv_source import CsvSource
from booklib.exporting.wishlist_import import import_wishes
from booklib.providers.registry import ProviderRegistry
from booklib.schemas.transfer import ImportResult


def parse_id_list(raw: str) -> tuple[uuid.UUID, ...]:
    """``a,b,c`` -> unique UUIDs in order; anything malformed is a 422."""
    parts = [part.strip() for part in raw.split(",") if part.strip()]
    if not parts:
        raise ValidationFailed("'ids' must list at least one book id")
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


def _open_verified(source: IO[bytes], limits: ArchiveLimits) -> ArchiveReader:
    reader = ArchiveReader(source, limits)
    try:
        reader.verify_records()
    except BaseException:
        reader.close()
        raise
    return reader


async def import_archive(
    session: AsyncSession,
    source: IO[bytes],
    options: ImportOptions,
    limits: ArchiveLimits,
    registry: ProviderRegistry,
) -> ImportResult:
    """Import a ``.codex`` archive. Archive-level damage raises (422), bad records are reported."""
    reader = await asyncio.to_thread(_open_verified, source, limits)
    try:
        # Parsed before the first book is written: an unreadable settings document is archive-level
        # damage (422) and must leave the library untouched.
        documents = settings_io.load_documents(reader) if options.include_settings else None
        run = await importer.begin(session, reader, options)
        await importer.apply_records(run, reader.records())
        wishes = reader.wishes()
        if wishes is not None:  # after the books: a wish the archive's books own is not restored
            await import_wishes(run, wishes)
        result = await importer.finish(run)
        if documents is not None:
            result.settings_imported = await settings_io.import_documents(
                session, documents, registry, options.strategy, dry_run=options.dry_run
            )
            result.errors.extend(documents.refused)
        return result
    finally:
        reader.close()


async def import_csv(
    session: AsyncSession,
    source: IO[bytes],
    options: ImportOptions,
    *,
    flavour: str | None = None,
    mapping: dict[str, str] | None = None,
) -> ImportResult:
    """Import a spreadsheet (Goodreads export or generic CSV) through the same pipeline."""
    rows = CsvSource(source, flavour=flavour, mapping=mapping)
    result = await import_records(session, rows.records(), NoAssets(), options)
    result.warnings = sorted([*result.warnings, *rows.warnings], key=lambda w: w.line)
    return result
