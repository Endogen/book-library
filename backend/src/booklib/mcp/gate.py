"""ASGI gate in front of the MCP transport: bearer-token authentication and JSON-RPC 401s."""

from starlette.requests import Request
from starlette.responses import JSONResponse
from starlette.types import ASGIApp, Receive, Scope, Send

from booklib.client_ip import client_ip
from booklib.errors import TooManyRequests
from booklib.mcp.caller import ANONYMOUS, BASE_URL_KEY, CALLER_KEY, Caller
from booklib.mcp.guard import AUTH_REQUIRED, RATE_LIMITED, TOKEN_HELP
from booklib.mcp.runtime import McpRuntime
from booklib.services import auth as auth_service
from booklib.services.throttle import LoginThrottle

MISSING = "Authentication required: this Codex MCP server needs an API token. " + TOKEN_HELP
INVALID = (
    "The API token was not accepted (unknown or revoked). "
    + TOKEN_HELP
    + " Revoked tokens stay invalid; create a new one."
)
FAILURES_PER_MINUTE = 20


class Rejection(Exception):
    def __init__(self, status: int, code: int, message: str, headers: dict[str, str]) -> None:
        super().__init__(message)
        self.status, self.code, self.message, self.headers = status, code, message, headers

    def response(self) -> JSONResponse:
        body = {"jsonrpc": "2.0", "id": None, "error": {"code": self.code, "message": self.message}}
        return JSONResponse(body, status_code=self.status, headers=self.headers)


def _bearer_present(header: str | None) -> bool:
    return bool(header) and header.lower().startswith("bearer ")  # type: ignore[union-attr]


class McpGate:
    """Authenticates each HTTP request, then hands it to the MCP session manager."""

    def __init__(self, rt: McpRuntime, handle: ASGIApp) -> None:
        self._rt = rt
        self._handle = handle
        self._failures = LoginThrottle(FAILURES_PER_MINUTE, 60)

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        request = Request(scope, receive)
        try:
            scope[CALLER_KEY] = await self._identify(request)
        except Rejection as rejection:
            await rejection.response()(scope, receive, send)
            return
        scope[BASE_URL_KEY] = str(request.base_url).rstrip("/")
        await self._handle(scope, receive, send)

    async def _identify(self, request: Request) -> Caller:
        header = request.headers.get("authorization")
        if not _bearer_present(header):
            if self._rt.settings.mcp_require_token:
                raise Rejection(401, AUTH_REQUIRED, MISSING, {"WWW-Authenticate": "Bearer"})
            return ANONYMOUS
        client = client_ip(request, self._rt.settings)  # behind a proxy: the real client
        self._guard_failures(client)
        async with self._rt.session() as session:
            principal = await auth_service.authenticate_request(
                session, self._rt.auth_state, authorization=header, cookie=None
            )
        if principal is None:
            self._failures.record_failure(client)
            raise Rejection(
                401, AUTH_REQUIRED, INVALID, {"WWW-Authenticate": 'Bearer error="invalid_token"'}
            )
        return Caller("token", principal.token_id)

    def _guard_failures(self, client: str) -> None:
        try:
            self._failures.check(client)
        except TooManyRequests as error:
            raise Rejection(
                429,
                RATE_LIMITED,
                error.message,
                {"Retry-After": str((error.details or {})["retry_after_s"])},
            ) from error
