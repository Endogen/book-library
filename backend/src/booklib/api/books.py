import uuid
from typing import Annotated

from fastapi import APIRouter, Query, Response, UploadFile
from pydantic import BaseModel, ConfigDict, Field

from booklib.api.deps import AuthDep, RemoteFetcherDep, SessionDep, SettingsDep
from booklib.api.http import read_upload
from booklib.schemas.book import (
    BookCreate,
    BookFileMeta,
    BookOut,
    BookPage,
    BookUpdate,
    PricePoint,
)
from booklib.schemas.book_filters import BookListQuery
from booklib.services import books, files, images
from booklib.services import price_history as prices

router = APIRouter(prefix="/books", tags=["books"])


class CoverFromUrl(BaseModel):
    model_config = ConfigDict(extra="forbid")

    url: str = Field(min_length=8, max_length=2000)


@router.get("", response_model=BookPage)
async def list_books(session: SessionDep, query: Annotated[BookListQuery, Query()]) -> BookPage:
    """List books. Repeat `author`/`tag`/`category` to require all; other enum filters match any."""
    items, total = await books.list_books(session, query)
    return BookPage(items=items, total=total, limit=query.limit, offset=query.offset)


@router.post("", response_model=BookOut, status_code=201, dependencies=[AuthDep])
async def create_book(body: BookCreate, session: SessionDep) -> BookOut:
    book = await books.create_book(session, body)
    return await books.book_detail(session, book)


@router.get("/by-barcode/{barcode}", response_model=BookOut)
async def get_by_barcode(barcode: str, session: SessionDep) -> BookOut:
    """Find a book in the collection by ISBN-10/13 or EAN (hyphens allowed); 404 if absent."""
    return await books.book_detail(session, await books.get_book_by_barcode(session, barcode))


@router.get("/{book_id}", response_model=BookOut)
async def get_book(book_id: uuid.UUID, session: SessionDep) -> BookOut:
    return await books.get_book_detail(session, book_id)


@router.patch("/{book_id}", response_model=BookOut, dependencies=[AuthDep])
async def update_book(book_id: uuid.UUID, body: BookUpdate, session: SessionDep) -> BookOut:
    book = await books.update_book(session, book_id, body)
    return await books.book_detail(session, book)


@router.delete("/{book_id}", status_code=204, dependencies=[AuthDep])
async def delete_book(book_id: uuid.UUID, session: SessionDep) -> Response:
    await books.delete_book(session, book_id)
    return Response(status_code=204)


async def _set_cover(session: SessionDep, book_id: uuid.UUID, data: bytes) -> BookOut:
    meta = await images.store_image(session, data)
    book = await books.update_book(session, book_id, BookUpdate(cover_image_id=meta.id))
    return await books.book_detail(session, book)


@router.post("/{book_id}/cover", response_model=BookOut, dependencies=[AuthDep])
async def upload_cover(
    book_id: uuid.UUID, file: UploadFile, session: SessionDep, settings: SettingsDep
) -> BookOut:
    await books.get_book(session, book_id)
    return await _set_cover(session, book_id, await read_upload(file, settings.max_upload_bytes))


@router.post("/{book_id}/cover-from-url", response_model=BookOut, dependencies=[AuthDep])
async def cover_from_url(
    book_id: uuid.UUID,
    body: CoverFromUrl,
    session: SessionDep,
    settings: SettingsDep,
    fetcher: RemoteFetcherDep,
) -> BookOut:
    """Download a cover from a public http(s) URL (private/loopback hosts are refused)."""
    await books.get_book(session, book_id)
    data = await fetcher.fetch(body.url, max_bytes=settings.max_upload_bytes)
    return await _set_cover(session, book_id, data)


@router.get("/{book_id}/files", response_model=list[BookFileMeta])
async def list_book_files(book_id: uuid.UUID, session: SessionDep) -> list[BookFileMeta]:
    await books.get_book(session, book_id)
    return await files.list_file_meta(session, book_id)


@router.post(
    "/{book_id}/files", response_model=BookFileMeta, status_code=201, dependencies=[AuthDep]
)
async def upload_book_file(
    book_id: uuid.UUID,
    file: UploadFile,
    response: Response,
    session: SessionDep,
    settings: SettingsDep,
) -> BookFileMeta:
    """Attach a digital copy (`kind` is inferred). Re-uploading identical bytes returns 200."""
    data = await read_upload(file, settings.max_upload_bytes)
    meta, created = await files.add_file(session, book_id, file.filename, data)
    if not created:
        response.status_code = 200
    return meta


@router.get("/{book_id}/price-history", response_model=list[PricePoint])
async def price_history(
    book_id: uuid.UUID, session: SessionDep, limit: Annotated[int, Query(ge=1, le=1000)] = 200
) -> list[PricePoint]:
    await books.get_book(session, book_id)
    return await prices.list_price_points(session, book_id, limit)
