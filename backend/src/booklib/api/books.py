import uuid
from typing import Annotated

from fastapi import APIRouter, Query, Response, UploadFile
from pydantic import BaseModel, ConfigDict, Field

from booklib.api.deps import AuthDep, RemoteFetcherDep, SessionDep, SettingsDep, ViewerDep
from booklib.api.http import read_upload
from booklib.schemas.book import (
    BookCreate,
    BookFileMeta,
    BookOut,
    BookPage,
    BookUpdate,
)
from booklib.schemas.book_filters import BookListQuery, BookSortQuery
from booklib.schemas.bulk import (
    BookIds,
    BulkDeleteRequest,
    BulkDeleteResult,
    BulkTagRequest,
    BulkTagResult,
)
from booklib.services import book_bulk, books, files, images
from booklib.services.viewer import OWNER

router = APIRouter(prefix="/books", tags=["books"])


class CoverFromUrl(BaseModel):
    model_config = ConfigDict(extra="forbid")

    url: str = Field(min_length=8, max_length=2000)


@router.get("", response_model=BookPage)
async def list_books(
    session: SessionDep, query: Annotated[BookListQuery, Query()], viewer: ViewerDep
) -> BookPage:
    """List books. Repeat `author`/`tag`/`category` to require all; other enum filters match any.

    Visitors get purchase data, notes, location, loans and files redacted, and a 403
    `owner_only` for `has_file`, `price_min`, `price_max` and `sort=price`."""
    items, total = await books.list_books(session, query, viewer)
    return BookPage(items=items, total=total, limit=query.limit, offset=query.offset)


@router.post("", response_model=BookOut, status_code=201, dependencies=[AuthDep])
async def create_book(body: BookCreate, session: SessionDep) -> BookOut:
    book = await books.create_book(session, body)
    return await books.book_detail(session, book, OWNER)


@router.get("/ids", response_model=BookIds)
async def list_book_ids(
    session: SessionDep, query: Annotated[BookSortQuery, Query()], viewer: ViewerDep
) -> BookIds:
    """Every id matching the same filters as `GET /books` (no paging), in the same order.

    For "select all" over a whole filtered result; visitors get the same `403 owner_only`
    as on `GET /books` for `has_file`, `price_min`, `price_max` and `sort=price`."""
    ids = await books.matching_ids(session, query, viewer)
    return BookIds(ids=ids, total=len(ids))


@router.post("/bulk/tags", response_model=BulkTagResult, dependencies=[AuthDep])
async def bulk_edit_tags(body: BulkTagRequest, session: SessionDep) -> BulkTagResult:
    """Add and/or remove tags on many books in one transaction (case-insensitive; a book keeps
    its own spelling). Unknown ids are listed in `missing`; the others still change."""
    result = await book_bulk.edit_tags(session, body.ids, body.add, body.remove)
    return BulkTagResult(
        changed=result.changed,
        unchanged=len(result.outcomes) - result.changed,
        missing=result.missing,
    )


@router.post("/bulk/delete", response_model=BulkDeleteResult, dependencies=[AuthDep])
async def bulk_delete(body: BulkDeleteRequest, session: SessionDep) -> BulkDeleteResult:
    """Delete many books with their files and price history in one transaction. Unknown ids
    are listed in `missing`, so repeating a request is safe."""
    result = await book_bulk.delete_books(session, body.ids)
    return BulkDeleteResult(deleted=len(result.deleted), missing=result.missing)


@router.get("/by-barcode/{barcode}", response_model=BookOut)
async def get_by_barcode(barcode: str, session: SessionDep, viewer: ViewerDep) -> BookOut:
    """Find a book in the collection by ISBN-10/13 or EAN (hyphens allowed); 404 if absent."""
    book = await books.get_book_by_barcode(session, barcode)
    return await books.book_detail(session, book, viewer)


@router.get("/{book_id}", response_model=BookOut)
async def get_book(book_id: uuid.UUID, session: SessionDep, viewer: ViewerDep) -> BookOut:
    return await books.get_book_detail(session, book_id, viewer)


@router.patch("/{book_id}", response_model=BookOut, dependencies=[AuthDep])
async def update_book(book_id: uuid.UUID, body: BookUpdate, session: SessionDep) -> BookOut:
    book = await books.update_book(session, book_id, body)
    return await books.book_detail(session, book, OWNER)


@router.delete("/{book_id}", status_code=204, dependencies=[AuthDep])
async def delete_book(book_id: uuid.UUID, session: SessionDep) -> Response:
    await books.delete_book(session, book_id)
    return Response(status_code=204)


async def _set_cover(session: SessionDep, book_id: uuid.UUID, data: bytes) -> BookOut:
    meta = await images.store_image(session, data)
    book = await books.update_book(session, book_id, BookUpdate(cover_image_id=meta.id))
    return await books.book_detail(session, book, OWNER)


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


@router.get("/{book_id}/files", response_model=list[BookFileMeta], dependencies=[AuthDep])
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
