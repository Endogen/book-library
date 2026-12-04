"""Export / import endpoints (ARCHITECTURE.md section 5, format: docs/EXPORT_FORMAT.md).

Also ``GET /export/download?t=``, the signed link the MCP tool ``export_collection`` hands out
(signing and checking live in ``services/export_links.py``).
"""

import asyncio
import json
from collections.abc import AsyncIterator
from typing import IO, Annotated

from fastapi import APIRouter, Form, Query, UploadFile
from fastapi.responses import Response, StreamingResponse
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from booklib.api.deps import (
    AuthDep,
    ProviderRegistryDep,
    SessionDep,
    SessionFactoryDep,
    SettingsDep,
    SpentExportLinksDep,
)
from booklib.api.http import CHUNK, content_disposition
from booklib.errors import PayloadTooLarge, ValidationFailed
from booklib.exporting.export import ExportOptions, download_name
from booklib.exporting.importer import ImportOptions
from booklib.exporting.reader import ArchiveLimits
from booklib.exporting.sources.columns import parse_mapping
from booklib.exporting.sources.csv_source import template_csv
from booklib.providers.registry import ProviderRegistry
from booklib.schemas.transfer import CsvFlavour, ExportRequest, ImportResult, Strategy
from booklib.services import export_links, transfer

router = APIRouter(tags=["transfer"])


async def _stream_and_close(source: IO[bytes]) -> AsyncIterator[bytes]:
    try:
        while chunk := await asyncio.to_thread(source.read, CHUNK):
            yield chunk
    finally:
        source.close()


async def archive_response(
    factory: async_sessionmaker[AsyncSession], registry: ProviderRegistry, options: ExportOptions
) -> StreamingResponse:
    """The ``.codex`` archive of ``options`` as a download (the owner's export routes and the
    signed link)."""
    source = await transfer.export_archive(factory, registry, options)
    size = source.seek(0, 2)
    source.seek(0)
    headers = {
        "Content-Disposition": content_disposition(download_name(), attachment=True),
        "Content-Length": str(size),
        "Cache-Control": "no-store",
    }
    return StreamingResponse(
        _stream_and_close(source), media_type="application/zip", headers=headers
    )


@router.post("/export", dependencies=[AuthDep], response_class=StreamingResponse)
async def export_post(
    body: ExportRequest, factory: SessionFactoryDep, registry: ProviderRegistryDep
) -> StreamingResponse:
    """Download the whole collection (no ``ids``) or a selection as one ``.codex`` file."""
    ids = tuple(dict.fromkeys(body.ids)) if body.ids else None
    options = ExportOptions(ids, body.include_files, body.include_images)
    return await archive_response(factory, registry, options)


@router.get("/export", dependencies=[AuthDep], response_class=StreamingResponse)
async def export_get(
    factory: SessionFactoryDep,
    registry: ProviderRegistryDep,
    ids: str | None = Query(default=None, description="Comma separated book ids"),
    include_files: bool = True,
    include_images: bool = True,
) -> StreamingResponse:
    """Convenience form of ``POST /export`` for small selections."""
    selected = transfer.parse_id_list(ids) if ids is not None else None
    return await archive_response(
        factory, registry, ExportOptions(selected, include_files, include_images)
    )


def _ensure_within_limit(file: UploadFile, max_bytes: int) -> None:
    if file.size is not None and file.size > max_bytes:
        raise PayloadTooLarge(
            f"Upload exceeds the limit of {max_bytes // (1024 * 1024)} MB",
            details={"max_bytes": max_bytes},
        )


@router.post("/import", dependencies=[AuthDep])
async def import_archive(
    file: UploadFile,
    session: SessionDep,
    settings: SettingsDep,
    registry: ProviderRegistryDep,
    dry_run: Annotated[bool, Form()] = False,
    strategy: Annotated[Strategy, Form()] = Strategy.skip,
    include_settings: Annotated[bool, Form()] = False,
) -> ImportResult:
    """Import a ``.codex`` archive. Idempotent: books already present are skipped or merged."""
    _ensure_within_limit(file, settings.max_upload_bytes)
    options = ImportOptions(strategy, dry_run, include_settings)
    limits = ArchiveLimits.from_settings(settings)
    return await transfer.import_archive(session, file.file, options, limits, registry)


def _parse_mapping(raw: str | None) -> dict[str, str] | None:
    if raw is None or not raw.strip():
        return None
    try:
        return parse_mapping(json.loads(raw))
    except ValueError as error:
        if isinstance(error, ValidationFailed):
            raise
        raise ValidationFailed("'mapping' is not valid JSON") from error


@router.post("/import/csv", dependencies=[AuthDep])
async def import_csv(
    file: UploadFile,
    session: SessionDep,
    settings: SettingsDep,
    dry_run: Annotated[bool, Form()] = False,
    strategy: Annotated[Strategy, Form()] = Strategy.skip,
    source: Annotated[CsvFlavour, Form()] = "auto",
    mapping: Annotated[str | None, Form(description="JSON {csv header: book field}")] = None,
) -> ImportResult:
    """Import a Goodreads export or a generic CSV (``GET /import/csv/template``)."""
    _ensure_within_limit(file, settings.max_upload_bytes)
    options = ImportOptions(strategy, dry_run)
    flavour = None if source == "auto" else source
    return await transfer.import_csv(
        session, file.file, options, flavour=flavour, mapping=_parse_mapping(mapping)
    )


@router.get("/import/csv/template")
async def csv_template() -> Response:
    """A ready-to-fill CSV with every column the generic importer understands."""
    headers = {
        "Content-Disposition": content_disposition("codex-import-template.csv", attachment=True)
    }
    return Response(template_csv(), media_type="text/csv; charset=utf-8", headers=headers)


@router.get(
    "/export/download",
    response_class=StreamingResponse,
    summary="Download an export through a signed, short-lived link",
    description=(
        "Serves the `.codex` archive described by a link that the MCP tool `export_collection` "
        "created. The signed token in `t` is the credential (no cookie or bearer needed), it "
        "carries the selection and expires after `BOOKLIB_EXPORT_LINK_TTL_S` seconds (default "
        "600). It works once, and only while the API token that created it is live. 401 "
        "`unauthorized` when the token is wrong, expired, already used or its issuer revoked."
    ),
)
async def download_export(
    t: Annotated[str, Query(description="Signed token from export_collection")],
    session: SessionDep,
    settings: SettingsDep,
    factory: SessionFactoryDep,
    registry: ProviderRegistryDep,
    spent: SpentExportLinksDep,
) -> StreamingResponse:
    # No AuthDep: the signed link is the credential (export_links.verify checks it).
    options = await export_links.verify(session, settings, t, spent)
    return await archive_response(factory, registry, options)
