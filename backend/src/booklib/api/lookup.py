"""Lookup, candidate import, provider test and live price routes (thin: logic is in services)."""

import uuid
from typing import Annotated

from fastapi import APIRouter, Query

from booklib.api.deps import (
    AuthDep,
    ProviderRegistryDep,
    RemoteFetcherDep,
    SessionDep,
    SettingsDep,
)
from booklib.schemas.book import BookOut
from booklib.schemas.lookup import (
    BarcodeLookup,
    CandidateImport,
    LiveRefresh,
    ProviderTestResult,
    TextLookup,
)
from booklib.services import books, candidate_import, live_prices, lookup, provider_check
from booklib.services.viewer import OWNER

router = APIRouter(tags=["lookup"])

ProviderQuery = Annotated[
    str | None,
    Query(description="Provider key, `all`, or omit for the default provider with fallback"),
]


@router.get("/lookup/barcode/{code}", response_model=BarcodeLookup, dependencies=[AuthDep])
async def lookup_barcode(
    code: str,
    session: SessionDep,
    registry: ProviderRegistryDep,
    settings: SettingsDep,
    provider: ProviderQuery = None,
) -> BarcodeLookup:
    """Look an ISBN/EAN up (owner only: it spends provider quota). `provider=all` asks every
    active provider in parallel."""
    return await lookup.lookup_barcode(
        session, registry, code, provider, settings.provider_timeout_s
    )


@router.get("/lookup/text", response_model=TextLookup, dependencies=[AuthDep])
async def lookup_text(
    session: SessionDep,
    registry: ProviderRegistryDep,
    settings: SettingsDep,
    title: Annotated[str, Query(min_length=1, max_length=300)],
    author: Annotated[str | None, Query(max_length=200)] = None,
    provider: ProviderQuery = None,
) -> TextLookup:
    """Search by (OCR) title and author (owner only); candidates are ranked by fuzzy-match
    confidence."""
    return await lookup.lookup_text(
        session, registry, title, author, provider, settings.provider_timeout_s
    )


@router.post(
    "/lookup/candidate/import", response_model=BookOut, status_code=201, dependencies=[AuthDep]
)
async def import_candidate(
    body: CandidateImport,
    session: SessionDep,
    settings: SettingsDep,
    fetcher: RemoteFetcherDep,
) -> BookOut:
    """Create a book from a provider candidate; its cover is downloaded. 409 if owned already."""
    book = await candidate_import.import_candidate(
        session, fetcher, body.candidate, body.extra, settings.max_upload_bytes
    )
    return await books.book_detail(session, book, OWNER)


@router.post("/providers/{key}/test", response_model=ProviderTestResult, dependencies=[AuthDep])
async def test_provider(
    key: str, session: SessionDep, registry: ProviderRegistryDep, settings: SettingsDep
) -> ProviderTestResult:
    """Ask the provider for a well-known ISBN; reports ok/message without leaking secrets."""
    return await provider_check.check_provider(session, registry, key, settings.provider_timeout_s)


@router.post("/books/{book_id}/live/refresh", response_model=LiveRefresh, dependencies=[AuthDep])
async def refresh_live_price(
    book_id: uuid.UUID, session: SessionDep, registry: ProviderRegistryDep, settings: SettingsDep
) -> LiveRefresh:
    """Ask price providers (by barcode), record price history, return the updated live block."""
    return await live_prices.refresh_book(session, registry, book_id, settings.provider_timeout_s)
