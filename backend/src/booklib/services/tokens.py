"""API bearer tokens for agents / MCP. Plaintext is returned once; only a hash is stored."""

import hashlib
import secrets
import uuid
from datetime import UTC, datetime

from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from booklib.errors import NotFoundError
from booklib.models import ApiToken

TOKEN_PREFIX = "cdx_"


def hash_token(plaintext: str) -> str:
    return hashlib.sha256(plaintext.encode()).hexdigest()


async def create_token(session: AsyncSession, name: str) -> tuple[ApiToken, str]:
    plaintext = TOKEN_PREFIX + secrets.token_urlsafe(32)
    token = ApiToken(name=name, token_hash=hash_token(plaintext))
    session.add(token)
    await session.commit()
    return token, plaintext


async def list_tokens(session: AsyncSession) -> list[ApiToken]:
    rows = await session.execute(
        select(ApiToken).where(ApiToken.revoked_at.is_(None)).order_by(ApiToken.created_at)
    )
    return list(rows.scalars())


async def revoke_token(session: AsyncSession, token_id: uuid.UUID) -> None:
    token = await session.get(ApiToken, token_id)
    if token is None or token.revoked_at is not None:
        raise NotFoundError("API token not found", code="token_not_found")
    token.revoked_at = datetime.now(UTC)
    await session.commit()


async def is_live(session: AsyncSession, token_id: uuid.UUID) -> bool:
    """True while the token exists and has not been revoked."""
    statement = select(ApiToken.id).where(ApiToken.id == token_id, ApiToken.revoked_at.is_(None))
    return await session.scalar(statement) is not None


async def authenticate_token(session: AsyncSession, plaintext: str) -> uuid.UUID | None:
    """Return the token id when ``plaintext`` is a live token (and stamp ``last_used_at``)."""
    row = await session.execute(
        update(ApiToken)
        .where(ApiToken.token_hash == hash_token(plaintext), ApiToken.revoked_at.is_(None))
        .values(last_used_at=datetime.now(UTC))
        .returning(ApiToken.id)
    )
    token_id = row.scalar_one_or_none()
    await session.commit()
    return token_id
