"""Domain error types and the JSON error envelope (ARCHITECTURE.md §5).

Services raise ``AppError`` subclasses; ``api/errors.py`` maps them to HTTP.
"""

from typing import Any


class AppError(Exception):
    status_code = 400
    code = "bad_request"

    def __init__(
        self,
        message: str,
        *,
        code: str | None = None,
        details: dict[str, Any] | None = None,
        headers: dict[str, str] | None = None,
    ) -> None:
        super().__init__(message)
        self.message = message
        if code is not None:
            self.code = code
        self.details = details
        self.headers = headers


class NotFoundError(AppError):
    status_code = 404
    code = "not_found"


class ForbiddenError(AppError):
    status_code = 403
    code = "forbidden"


class OwnerOnly(ForbiddenError):
    """A visitor asked for something built from the owner's private data."""

    code = "owner_only"

    def __init__(self, fields: list[str]) -> None:
        names = ", ".join(fields)
        super().__init__(
            f"{names} {'is' if len(fields) == 1 else 'are'} owner-only: log in "
            "(or send an API token) to use "
            f"{'it' if len(fields) == 1 else 'them'}",
            details={"fields": fields},
        )


class ConflictError(AppError):
    status_code = 409
    code = "conflict"


class ValidationFailed(AppError):
    status_code = 422
    code = "validation_error"


class UnauthorizedError(AppError):
    status_code = 401
    code = "unauthorized"


class TooManyRequests(AppError):
    status_code = 429
    code = "too_many_attempts"


class PayloadTooLarge(AppError):
    status_code = 413
    code = "payload_too_large"


class RangeNotSatisfiable(AppError):
    status_code = 416
    code = "range_not_satisfiable"


class UpstreamError(AppError):
    status_code = 502
    code = "upstream_error"
