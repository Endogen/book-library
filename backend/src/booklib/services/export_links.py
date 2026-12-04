"""Short-lived signed download links for exports, and a size estimate for them.

An agent cannot (and should not) receive a large archive inside a tool result. It gets a link to
the REST download instead (``GET /api/v1/export/download?t=<token>``); the token is signed with
the application secret, expires after ``BOOKLIB_EXPORT_LINK_TTL_S`` and carries the selection.
The MCP tool ``export_collection`` signs and estimates; the REST route (``api/transfer.py``)
verifies. No HTTP framework here: both transports call the same functions.

The link is a bearer credential in a query string, so it is narrowed as far as it can be:
* bound to the API token that asked for it (revoking that token kills the link),
* single use (``SpentLinks`` remembers each nonce until the link would have expired anyway).
"""

import secrets
import time
import uuid
from collections.abc import Callable
from dataclasses import dataclass
from typing import Any

from itsdangerous import BadSignature, URLSafeTimedSerializer
from sqlalchemy import func, select, union
from sqlalchemy.ext.asyncio import AsyncSession

from booklib.config import Settings
from booklib.errors import UnauthorizedError
from booklib.exporting.export import ExportOptions
from booklib.models import Book, BookFile, Image
from booklib.services import auth as auth_service
from booklib.services import tokens

SALT = "codex-export-link"
DOWNLOAD_PATH = "/api/v1/export/download"
BYTES_PER_BOOK = 2048  # books.jsonl line, generous
INLINE_LIMIT_BYTES = 1024 * 1024


@dataclass(frozen=True)
class Estimate:
    books: int
    files: int
    images: int
    approx_bytes: int

    def view(self) -> dict[str, int]:
        return {
            "books": self.books,
            "digital_files": self.files,
            "images": self.images,
            "approx_bytes": self.approx_bytes,
        }


def _selection(ids: tuple[uuid.UUID, ...] | None) -> list[Any]:
    return [] if ids is None else [Book.id.in_(ids)]


async def _count(session: AsyncSession, statement: Any) -> tuple[int, int]:
    row = (await session.execute(statement)).one()
    return int(row[0]), int(row[1])


async def _images(session: AsyncSession, ids: tuple[uuid.UUID, ...] | None) -> tuple[int, int]:
    covers = select(Book.cover_image_id).where(Book.cover_image_id.is_not(None), *_selection(ids))
    spines = select(Book.spine_image_id).where(Book.spine_image_id.is_not(None), *_selection(ids))
    used = union(covers, spines).subquery()
    statement = select(func.count(), func.coalesce(func.sum(func.octet_length(Image.data)), 0))
    return await _count(session, statement.where(Image.id.in_(select(used.c.cover_image_id))))


async def _files(session: AsyncSession, ids: tuple[uuid.UUID, ...] | None) -> tuple[int, int]:
    statement = select(func.count(), func.coalesce(func.sum(BookFile.size_bytes), 0))
    if ids is not None:
        statement = statement.where(BookFile.book_id.in_(ids))
    return await _count(session, statement)


async def estimate(session: AsyncSession, options: ExportOptions) -> Estimate:
    """Rows and bytes the archive will hold (before compression, so an upper-ish bound)."""
    ids = options.ids
    count = select(func.count()).select_from(Book).where(*_selection(ids))
    books = (await session.execute(count)).scalar_one()
    files, file_bytes = await _files(session, ids) if options.include_files else (0, 0)
    images, image_bytes = await _images(session, ids) if options.include_images else (0, 0)
    return Estimate(books, files, images, books * BYTES_PER_BOOK + file_bytes + image_bytes)


async def missing_ids(session: AsyncSession, ids: tuple[uuid.UUID, ...]) -> list[str]:
    found = set(await session.scalars(select(Book.id).where(Book.id.in_(ids))))
    return [str(book_id) for book_id in ids if book_id not in found]


class SpentLinks:
    """Nonces of links already used, kept until those links would have expired anyway.

    In memory, so it assumes ONE server process: with several workers a link could be used once
    per worker within its lifetime. (The signature, expiry and issuer checks hold regardless.)
    """

    def __init__(self, clock: Callable[[], float] = time.monotonic) -> None:
        self._clock = clock
        self._expires: dict[str, float] = {}

    def __len__(self) -> int:
        return len(self._expires)

    def consume(self, nonce: str, ttl_s: int) -> bool:
        """True the first time a nonce is presented, False for every replay."""
        now = self._clock()
        self._expires = {n: until for n, until in self._expires.items() if until > now}
        if nonce in self._expires:
            return False
        self._expires[nonce] = now + ttl_s
        return True


def _serializer(secret: str) -> URLSafeTimedSerializer:
    return URLSafeTimedSerializer(secret, salt=SALT)


def _payload(options: ExportOptions, issuer: uuid.UUID | None) -> dict[str, Any]:
    ids = None if options.ids is None else [str(i) for i in options.ids]
    return {
        "ids": ids,
        "files": options.include_files,
        "images": options.include_images,
        "tid": None if issuer is None else str(issuer),  # None: the local (stdio) user
        "n": secrets.token_urlsafe(12),
    }


async def sign(
    session: AsyncSession, settings: Settings, options: ExportOptions, issuer: uuid.UUID | None
) -> str:
    """A link for ``options`` bound to the token ``issuer`` (None for the local stdio user)."""
    secret = await auth_service.resolve_secret(session, settings)
    return _serializer(secret).dumps(_payload(options, issuer))


def _refusal(reason: str) -> UnauthorizedError:
    return UnauthorizedError(
        f"This download link {reason}: ask the agent to call export_collection again for a "
        "fresh link"
    )


def _load(secret: str, settings: Settings, token: str) -> dict[str, Any]:
    try:
        data = _serializer(secret).loads(token, max_age=settings.export_link_ttl_s)
        if not {"ids", "files", "images", "n"} <= data.keys():
            raise KeyError("link of an older format")
    except (BadSignature, KeyError, TypeError, AttributeError) as error:
        raise _refusal("is invalid or has expired") from error
    return data


async def verify(
    session: AsyncSession, settings: Settings, token: str, spent: SpentLinks
) -> ExportOptions:
    """The selection a valid, unexpired, unused link was issued for; 401 otherwise.
    Using a link spends it, and it stops working when its issuing token is revoked."""
    secret = await auth_service.resolve_secret(session, settings)
    data = _load(secret, settings, token)
    issuer = data.get("tid")
    if issuer is not None and not await tokens.is_live(session, uuid.UUID(issuer)):
        raise _refusal("was issued by an API token that has been revoked")
    if not spent.consume(data["n"], settings.export_link_ttl_s):
        raise _refusal("has already been used")
    ids = None if data["ids"] is None else tuple(uuid.UUID(i) for i in data["ids"])
    return ExportOptions(ids, data["files"], data["images"])


def link(settings: Settings, base_url: str | None, token: str) -> dict[str, str]:
    """Absolute URL when the public origin is known, always the server-relative path."""
    path = f"{DOWNLOAD_PATH}?t={token}"
    origin = (settings.public_url or base_url or "").rstrip("/")
    return {"url": origin + path, "path": path} if origin else {"path": path}
