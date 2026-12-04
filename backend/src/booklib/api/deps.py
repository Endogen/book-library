"""FastAPI dependencies: settings, DB session, authentication."""

from collections.abc import AsyncIterator
from typing import Annotated

from fastapi import Depends, Request
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from booklib.config import Settings
from booklib.errors import ForbiddenError, UnauthorizedError
from booklib.providers.registry import ProviderRegistry
from booklib.services import auth as auth_service
from booklib.services.auth import AuthState, Principal
from booklib.services.export_links import SpentLinks
from booklib.services.remote_fetch import RemoteFetcher
from booklib.services.viewer import OWNER, VISITOR, Viewer


def get_settings(request: Request) -> Settings:
    return request.app.state.settings


def get_session_factory(request: Request) -> async_sessionmaker[AsyncSession]:
    return request.app.state.session_factory


async def get_session(request: Request) -> AsyncIterator[AsyncSession]:
    """One session per request. Services commit their own writes."""
    async with request.app.state.session_factory() as session:
        yield session


def get_auth_state(request: Request) -> AuthState:
    return request.app.state.auth


def get_remote_fetcher(request: Request) -> RemoteFetcher:
    return request.app.state.remote_fetcher


def get_registry(request: Request) -> ProviderRegistry:
    return request.app.state.provider_registry


def get_spent_export_links(request: Request) -> SpentLinks:
    return request.app.state.spent_export_links


ProviderRegistryDep = Annotated[ProviderRegistry, Depends(get_registry)]
RemoteFetcherDep = Annotated[RemoteFetcher, Depends(get_remote_fetcher)]
SettingsDep = Annotated[Settings, Depends(get_settings)]
SessionDep = Annotated[AsyncSession, Depends(get_session)]
SessionFactoryDep = Annotated[async_sessionmaker[AsyncSession], Depends(get_session_factory)]
AuthStateDep = Annotated[AuthState, Depends(get_auth_state)]
SpentExportLinksDep = Annotated[SpentLinks, Depends(get_spent_export_links)]


async def optional_principal(
    request: Request, session: SessionDep, state: AuthStateDep
) -> Principal | None:
    return await auth_service.authenticate_request(
        session,
        state,
        authorization=request.headers.get("authorization"),
        cookie=request.cookies.get(auth_service.COOKIE_NAME),
    )


async def require_auth(
    principal: Annotated[Principal | None, Depends(optional_principal)],
) -> Principal:
    if principal is None:
        raise UnauthorizedError(
            "Authentication required: log in or send 'Authorization: Bearer <api token>'",
            headers={"WWW-Authenticate": "Bearer"},
        )
    return principal


AuthDep = Depends(require_auth)


async def require_session(
    principal: Annotated[Principal, Depends(require_auth)],
) -> Principal:
    """Browser session only: an API token must not be able to manage API tokens."""
    if principal.kind != "session":
        raise ForbiddenError(
            "This needs a browser session: log in with the admin password. "
            "API tokens cannot manage API tokens.",
            code="session_required",
        )
    return principal


SessionOnlyDep = Depends(require_session)


async def get_viewer(
    principal: Annotated[Principal | None, Depends(optional_principal)],
) -> Viewer:
    """The owner (cookie or bearer token) or an anonymous visitor."""
    return OWNER if principal is not None else VISITOR


ViewerDep = Annotated[Viewer, Depends(get_viewer)]
