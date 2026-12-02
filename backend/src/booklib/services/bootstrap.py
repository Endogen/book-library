"""Start-up work: seed the admin password from env, resolve the signing secret."""

from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from booklib.config import Settings
from booklib.services import auth
from booklib.services.auth import AuthState, SessionSigner
from booklib.services.throttle import LoginThrottle


async def bootstrap(factory: async_sessionmaker[AsyncSession], settings: Settings) -> AuthState:
    hasher = auth.make_hasher(settings)
    async with factory() as session:
        await auth.ensure_password_from_env(session, hasher, settings)
        secret = await auth.resolve_secret(session, settings)
    return AuthState(
        signer=SessionSigner(secret, max_age_s=settings.session_days * 86400),
        throttle=LoginThrottle(settings.login_max_attempts, settings.login_window_s),
        hasher=hasher,
    )
