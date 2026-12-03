"""Which address counts as "the client": one rule for login throttling, setup and the MCP gate."""

import pytest
from starlette.requests import Request

from booklib.client_ip import client_ip
from booklib.config import Settings
from tests.conftest import make_settings


def request_from(peer: str | None, forwarded: str | None = None) -> Request:
    headers = [(b"x-forwarded-for", forwarded.encode())] if forwarded is not None else []
    scope = {
        "type": "http",
        "headers": headers,
        "client": (peer, 1234) if peer is not None else None,
    }
    return Request(scope)


def settings(**overrides: object) -> Settings:
    return make_settings("postgresql://nowhere/none", **overrides)


def test_the_header_is_ignored_unless_the_proxy_is_trusted() -> None:
    request = request_from("192.0.2.1", "203.0.113.9")
    assert client_ip(request, settings()) == "192.0.2.1"


def test_a_trusted_proxy_chain_is_read_from_the_right() -> None:
    """The client may put anything at the left of the header; only what our own proxy appended
    (the right end) can be believed."""
    forged = request_from("10.0.0.2", "6.6.6.6, 203.0.113.9")
    assert client_ip(forged, settings(trust_proxy=True)) == "203.0.113.9"


def test_rotating_forged_left_entries_do_not_change_the_key() -> None:
    config = settings(trust_proxy=True)
    keys = {
        client_ip(request_from("10.0.0.2", f"198.51.100.{n}, 203.0.113.9"), config)
        for n in range(50)
    }
    assert keys == {"203.0.113.9"}


def test_the_hop_count_says_how_many_proxies_are_ours() -> None:
    request = request_from("10.0.0.2", "6.6.6.6, 203.0.113.9, 10.0.0.1")
    two = settings(trust_proxy=True, trusted_proxy_hops=2)
    assert client_ip(request, two) == "203.0.113.9"
    three = settings(trust_proxy=True, trusted_proxy_hops=3)
    assert client_ip(request, three) == "6.6.6.6"


@pytest.mark.parametrize(
    "forwarded",
    [None, "", " , ", "not-an-ip", "<script>, 203.0.113.9", "6.6.6.6"],
)
def test_a_missing_short_or_garbled_chain_falls_back_to_the_peer(forwarded: str | None) -> None:
    """Fewer entries than trusted hops means the request did not pass all our proxies; a value
    that is no address would let a client mint endless throttle keys."""
    config = settings(trust_proxy=True, trusted_proxy_hops=2)
    assert client_ip(request_from("192.0.2.1", forwarded), config) == "192.0.2.1"


def test_ipv6_entries_are_normalised() -> None:
    request = request_from("10.0.0.2", "2001:DB8:0:0:0:0:0:1")
    assert client_ip(request, settings(trust_proxy=True)) == "2001:db8::1"


def test_no_peer_is_unknown() -> None:
    assert client_ip(request_from(None), settings()) == "unknown"


def test_the_hop_count_must_be_positive() -> None:
    with pytest.raises(ValueError):
        settings(trusted_proxy_hops=0)
