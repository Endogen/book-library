"""Admin authentication: password hashing, signed session cookies, bearer tokens."""

import asyncio
import hashlib
import secrets
import uuid
from dataclasses import dataclass
from typing import Literal

from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerifyMismatchError
from itsdangerous import BadSignature, URLSafeTimedSerializer
from sqlalchemy import select, text
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from booklib.config import Settings
from booklib.models import AppSetting
from booklib.services import app_settings, tokens
from booklib.services.throttle import LoginThrottle

COOKIE_NAME = "codex_session"
PASSWORD_KEY = "admin_password_hash"
SECRET_KEY = "session_secret"
EPOCH_KEY = "session_epoch"
MIN_PASSWORD_LENGTH = 8


@dataclass(frozen=True)
class Principal:
    kind: Literal["session", "token"]
    token_id: uuid.UUID | None = None


class SessionSigner:
    """Signs cookie values. The payload is a fingerprint of the current password hash and the
    session epoch, so changing the password or logging out invalidates every issued session."""

    def __init__(self, secret: str, max_age_s: int) -> None:
        self._serializer = URLSafeTimedSerializer(secret, salt="codex-session")
        self.max_age_s = max_age_s

    def issue(self, fingerprint: str) -> str:
        return self._serializer.dumps(fingerprint)

    def verify(self, cookie: str) -> str | None:
        try:
            value = self._serializer.loads(cookie, max_age=self.max_age_s)
        except BadSignature:
            return None
        return value if isinstance(value, str) else None


@dataclass
class AuthState:
    signer: SessionSigner
    throttle: LoginThrottle
    hasher: PasswordHasher


def fingerprint(password_hash: str, epoch: int = 0) -> str:
    """Epoch 0 keeps the original format, so cookies issued before epochs existed stay valid."""
    material = password_hash if epoch == 0 else f"{password_hash}:{epoch}"
    return hashlib.sha256(material.encode()).hexdigest()[:16]


def make_hasher(settings: Settings) -> PasswordHasher:
    return PasswordHasher(
        time_cost=settings.password_time_cost, memory_cost=settings.password_memory_kib
    )


async def hash_password(hasher: PasswordHasher, password: str) -> str:
    return await asyncio.to_thread(hasher.hash, password)


async def verify_password(hasher: PasswordHasher, password_hash: str, password: str) -> bool:
    def check() -> bool:
        try:
            return hasher.verify(password_hash, password)
        except (VerifyMismatchError, InvalidHashError):
            return False

    return await asyncio.to_thread(check)


async def get_password_hash(session: AsyncSession) -> str | None:
    return await app_settings.get_value(session, PASSWORD_KEY)


async def get_epoch(session: AsyncSession) -> int:
    return int(await app_settings.get_value(session, EPOCH_KEY, 0))


async def bump_epoch(session: AsyncSession) -> int:
    """End every session issued so far ("log out everywhere"; one owner, so that is fine).
    One atomic upsert, so two concurrent logouts cannot lose an increment."""
    statement = text(
        "INSERT INTO app_settings (key, value) VALUES (:key, to_jsonb(1)) "
        "ON CONFLICT (key) DO UPDATE SET value = to_jsonb((app_settings.value #>> '{}')::int + 1) "
        "RETURNING (value #>> '{}')::int"
    )
    epoch = (await session.execute(statement, {"key": EPOCH_KEY})).scalar_one()
    await session.commit()
    return int(epoch)


async def set_password(session: AsyncSession, hasher: PasswordHasher, password: str) -> str:
    """Store a new password (its hash changes the fingerprint) and end all sessions."""
    password_hash = await hash_password(hasher, password)
    await app_settings.set_value(session, PASSWORD_KEY, password_hash)
    await bump_epoch(session)
    return password_hash


async def set_password_if_unset(
    session: AsyncSession, hasher: PasswordHasher, password: str
) -> str | None:
    """Atomically store the first password hash. Returns it, or None if one already exists."""
    if await get_password_hash(session) is not None:
        return None
    password_hash = await hash_password(hasher, password)
    statement = (
        insert(AppSetting)
        .values(key=PASSWORD_KEY, value=password_hash)
        .on_conflict_do_nothing(index_elements=["key"])
        .returning(AppSetting.key)
    )
    created = (await session.execute(statement)).scalar_one_or_none()
    await session.commit()
    return password_hash if created else None


async def ensure_password_from_env(
    session: AsyncSession, hasher: PasswordHasher, settings: Settings
) -> None:
    if settings.admin_password is not None:
        await set_password_if_unset(session, hasher, settings.admin_password.get_secret_value())


async def resolve_secret(session: AsyncSession, settings: Settings) -> str:
    """Env secret wins; otherwise generate one once and persist it so sessions survive restarts."""
    if settings.secret_key is not None:
        return settings.secret_key.get_secret_value()
    stored = await app_settings.get_value(session, SECRET_KEY)
    if stored:
        return stored
    candidate = secrets.token_urlsafe(48)
    statement = (
        insert(AppSetting)
        .values(key=SECRET_KEY, value=candidate)
        .on_conflict_do_nothing(index_elements=["key"])
    )
    await session.execute(statement)
    await session.commit()
    row = await session.execute(select(AppSetting.value).where(AppSetting.key == SECRET_KEY))
    return row.scalar_one()


def _bearer(authorization: str | None) -> str | None:
    if authorization and authorization.lower().startswith("bearer "):
        return authorization[7:].strip()
    return None


async def _session_principal(
    session: AsyncSession, state: AuthState, cookie: str | None
) -> Principal | None:
    if not cookie:
        return None
    signed = state.signer.verify(cookie)
    if signed is None:
        return None
    stored = await app_settings.get_values(session, [PASSWORD_KEY, EPOCH_KEY])
    current = stored.get(PASSWORD_KEY)
    if current is None or signed != fingerprint(current, int(stored.get(EPOCH_KEY, 0))):
        return None
    return Principal(kind="session")


async def authenticate_request(
    session: AsyncSession, state: AuthState, *, authorization: str | None, cookie: str | None
) -> Principal | None:
    """Bearer token first (agents), then the session cookie. None means anonymous."""
    bearer = _bearer(authorization)
    if bearer is not None:
        token_id = await tokens.authenticate_token(session, bearer)
        return Principal(kind="token", token_id=token_id) if token_id else None
    return await _session_principal(session, state, cookie)
