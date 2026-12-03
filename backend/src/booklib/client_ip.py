"""The one rule for "which address is the client", shared by REST and the MCP gate."""

import ipaddress

from starlette.requests import HTTPConnection

from booklib.config import Settings

UNKNOWN = "unknown"


def _valid(candidate: str) -> str | None:
    try:
        return str(ipaddress.ip_address(candidate))
    except ValueError:
        return None


def _forwarded_entries(header: str) -> list[str]:
    return [part.strip() for part in header.split(",") if part.strip()]


def _from_proxy_chain(header: str | None, hops: int) -> str | None:
    """The address ``hops`` entries from the right: each trusted proxy appends the address it
    saw, so the right end is ours and everything to its left is client-controlled. A chain
    shorter than ``hops`` (a proxy was bypassed) or an entry that is no address is not
    believed, so a client cannot mint endless throttle keys."""
    entries = _forwarded_entries(header or "")
    if len(entries) < hops:
        return None
    return _valid(entries[-hops])


def client_ip(connection: HTTPConnection, settings: Settings) -> str:
    """The peer address, or with ``BOOKLIB_TRUST_PROXY`` the client the trusted proxies saw."""
    peer = connection.client.host if connection.client else UNKNOWN
    if not settings.trust_proxy:
        return peer
    header = connection.headers.get("x-forwarded-for")
    return _from_proxy_chain(header, settings.trusted_proxy_hops) or peer
