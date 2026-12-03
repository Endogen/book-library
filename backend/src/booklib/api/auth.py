"""Auth routes: login / logout / me / setup / change-password."""

import asyncio

from fastapi import APIRouter, Depends, Request, Response

from booklib.api.deps import (
    AuthStateDep,
    SessionDep,
    SettingsDep,
    optional_principal,
    require_auth,
)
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


def client_ip(request: Request, settings: Settings) -> str:
    if settings.trust_proxy:
        forwarded = request.headers.get("x-forwarded-for")
        if forwarded:
            return forwarded.split(",")[0].strip()
    return request.client.host if request.client else "unknown"


def _set_session_cookie(
    response: Response, state: AuthState, settings: Settings, password_hash: str
) -> None:
    response.set_cookie(
        auth_service.COOKIE_NAME,
        state.signer.issue(auth_service.fingerprint(password_hash)),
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
    if not await auth_service.verify_password(state.hasher, password_hash, body.password):
        state.throttle.record_failure(ip)
        await asyncio.sleep(settings.login_fail_delay_s)
        raise UnauthorizedError("Invalid password", code="invalid_credentials")
    state.throttle.reset(ip)
    _set_session_cookie(response, state, settings, password_hash)
    return AuthStatus(authenticated=True)


@router.post("/logout", response_model=AuthStatus)
async def logout(response: Response) -> AuthStatus:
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
    response: Response,
    session: SessionDep,
    state: AuthStateDep,
    settings: SettingsDep,
) -> AuthStatus:
    password_hash = await auth_service.set_password_if_unset(session, state.hasher, body.password)
    if password_hash is None:
        raise ConflictError("Admin password is already configured", code="already_configured")
    _set_session_cookie(response, state, settings, password_hash)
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
    state.throttle.check(ip)
    current = await auth_service.get_password_hash(session)
    if current is None or not await auth_service.verify_password(
        state.hasher, current, body.current_password
    ):
        state.throttle.record_failure(ip)
        raise ForbiddenError("Current password is incorrect", code="invalid_current_password")
    state.throttle.reset(ip)
    new_hash = await auth_service.set_password(session, state.hasher, body.new_password)
    _set_session_cookie(response, state, settings, new_hash)
    return AuthStatus(authenticated=True)
