"""Auth routes: login / logout / me / setup / change-password."""

import asyncio
import ipaddress

from fastapi import APIRouter, Depends, Request, Response
from sqlalchemy.ext.asyncio import AsyncSession

from booklib.api.deps import (
    AuthStateDep,
    SessionDep,
    SettingsDep,
    optional_principal,
    require_auth,
)
from booklib.client_ip import client_ip
from booklib.config import Settings
from booklib.errors import ConflictError, ForbiddenError, UnauthorizedError
from booklib.schemas.auth import (
    AuthStatus,
    ChangePasswordRequest,
    LoginRequest,
    MeResponse,
    SetupRequest,
)
from booklib.services import auth as auth_service
from booklib.services.auth import AuthState, Principal

router = APIRouter(prefix="/auth", tags=["auth"])


FORWARDING_HEADERS = ("x-forwarded-for", "forwarded", "x-real-ip")
SETUP_FORBIDDEN = (
    "First-run setup is only open from the machine the server runs on. Open the site there "
    "(http://localhost), or set BOOKLIB_ADMIN_PASSWORD in the server's environment and restart, "
    "or set BOOKLIB_ALLOW_REMOTE_SETUP=true to allow setup from anywhere (until a password exists)."
)


def _is_loopback(address: str) -> bool:
    try:
        return ipaddress.ip_address(address).is_loopback
    except ValueError:
        return False


def setup_allowed(request: Request, settings: Settings) -> bool:
    """Loopback clients only, unless ``BOOKLIB_ALLOW_REMOTE_SETUP``. A reverse proxy on the same
    host makes every visitor look like loopback, so forwarding headers disqualify the request
    unless ``BOOKLIB_TRUST_PROXY`` says to read the real client from them."""
    if settings.allow_remote_setup:
        return True
    if not settings.trust_proxy and any(h in request.headers for h in FORWARDING_HEADERS):
        return False
    return _is_loopback(client_ip(request, settings))


async def _set_session_cookie(
    response: Response,
    session: AsyncSession,
    state: AuthState,
    settings: Settings,
    password_hash: str,
) -> None:
    epoch = await auth_service.get_epoch(session)
    response.set_cookie(
        auth_service.COOKIE_NAME,
        state.signer.issue(auth_service.fingerprint(password_hash, epoch)),
        max_age=state.signer.max_age_s,
        httponly=True,
        samesite="lax",
        secure=settings.cookie_secure,
        path="/",
    )


@router.post("/login", response_model=AuthStatus)
async def login(
    body: LoginRequest,
    request: Request,
    response: Response,
    session: SessionDep,
    state: AuthStateDep,
    settings: SettingsDep,
) -> AuthStatus:
    ip = client_ip(request, settings)
    state.throttle.check(ip)
    password_hash = await auth_service.get_password_hash(session)
    if password_hash is None:
        raise ConflictError(
            "No admin password configured yet; call /auth/setup", code="setup_required"
        )
    # Counted before verifying (no await in between), so parallel guesses share the budget.
    state.throttle.reserve(ip)
    # Hashing and the failure delay take long; do not pin a pooled connection while they run
    # (the session reconnects by itself for the success path below).
    await session.close()
    if not await auth_service.verify_password(state.hasher, password_hash, body.password):
        await asyncio.sleep(settings.login_fail_delay_s)
        raise UnauthorizedError("Invalid password", code="invalid_credentials")
    state.throttle.reset(ip)
    await _set_session_cookie(response, session, state, settings, password_hash)
    return AuthStatus(authenticated=True)


@router.post("/logout", response_model=AuthStatus)
async def logout(
    response: Response,
    session: SessionDep,
    principal: Principal | None = Depends(optional_principal),
) -> AuthStatus:
    """Clear the cookie and end every session issued so far (log out everywhere). Only a valid
    session can do that: an anonymous call or an API token just clears its own cookie."""
    if principal is not None and principal.kind == "session":
        await auth_service.bump_epoch(session)
    response.delete_cookie(auth_service.COOKIE_NAME, path="/")
    return AuthStatus(authenticated=False)


@router.get("/me", response_model=MeResponse)
async def me(
    session: SessionDep, principal: Principal | None = Depends(optional_principal)
) -> MeResponse:
    setup_required = await auth_service.get_password_hash(session) is None
    return MeResponse(authenticated=principal is not None, setup_required=setup_required)


@router.post("/setup", response_model=AuthStatus)
async def setup(
    body: SetupRequest,
    request: Request,
    response: Response,
    session: SessionDep,
    state: AuthStateDep,
    settings: SettingsDep,
) -> AuthStatus:
    """Set the admin password once. While none exists this is only allowed from a loopback
    client (or with BOOKLIB_ALLOW_REMOTE_SETUP=true); afterwards it is closed for everyone."""
    if await auth_service.get_password_hash(session) is None and not setup_allowed(
        request, settings
    ):
        raise ForbiddenError(SETUP_FORBIDDEN, code="setup_forbidden")
    password_hash = await auth_service.set_password_if_unset(session, state.hasher, body.password)
    if password_hash is None:
        raise ConflictError("Admin password is already configured", code="already_configured")
    await _set_session_cookie(response, session, state, settings, password_hash)
    return AuthStatus(authenticated=True)


@router.post("/change-password", response_model=AuthStatus, dependencies=[Depends(require_auth)])
async def change_password(
    body: ChangePasswordRequest,
    request: Request,
    response: Response,
    session: SessionDep,
    state: AuthStateDep,
    settings: SettingsDep,
) -> AuthStatus:
    # Same throttle as login: an API token (or a stolen session) must not be able to
    # guess the admin password here without limit.
    ip = client_ip(request, settings)
    state.throttle.reserve(ip)  # counted up front, like login
    current = await auth_service.get_password_hash(session)
    if current is None or not await auth_service.verify_password(
        state.hasher, current, body.current_password
    ):
        raise ForbiddenError("Current password is incorrect", code="invalid_current_password")
    state.throttle.reset(ip)
    new_hash = await auth_service.set_password(session, state.hasher, body.new_password)
    await _set_session_cookie(response, session, state, settings, new_hash)
    return AuthStatus(authenticated=True)
