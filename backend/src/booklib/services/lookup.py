"""Barcode and text lookup across metadata providers (ARCHITECTURE.md section 5).

* default provider first, falling back to the next active provider (by priority) when it has no
  hit or fails;
* ``provider=all`` queries every active provider concurrently, each with its own timeout, and
  one provider's failure never affects the others;
* ``provider=<key>`` queries exactly that provider.

Active = enabled and configured (``services.providers.enabled_providers``). Secrets stay inside
this module's calls to the providers and never reach a result.
"""

import asyncio
import logging
from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession

from booklib.errors import NotFoundError, ValidationFailed
from booklib.providers.base import BookCandidate, Capability, Provider, ProviderConfig
from booklib.providers.http import ProviderError, redact
from booklib.providers.registry import ProviderRegistry
from booklib.schemas.lookup import BarcodeLookup, ProviderResult, TextGroup, TextLookup
from booklib.services import books, isbn, match_score
from booklib.services.candidate_merge import merge_candidates
from booklib.services.providers import ProviderState, default_provider_key, load_states

logger = logging.getLogger("booklib.lookup")

ALL = "all"
MAX_TEXT_CANDIDATES = 10

ProviderCall = Callable[[Provider, ProviderConfig], Awaitable[Any]]


@dataclass(frozen=True)
class Attempt:
    """Outcome of one provider call: a value, or a user-presentable error."""

    provider: str
    value: Any = None
    error: str | None = None

    @property
    def ok(self) -> bool:
        return self.error is None


def _secret_values(state: ProviderState) -> list[str]:
    return [
        str(state.config[f.field])
        for f in state.provider.config_schema
        if f.secret and state.config.get(f.field)
    ]


async def attempt(state: ProviderState, call: ProviderCall, timeout_s: float) -> Attempt:
    """Run one provider call with a timeout; never raises (cancellation excepted)."""
    key = state.provider.key
    try:
        async with asyncio.timeout(timeout_s):
            return Attempt(key, value=await call(state.provider, state.config))
    except TimeoutError:
        return Attempt(key, error=f"The provider did not answer within {timeout_s:g} s")
    except ProviderError as error:
        return Attempt(key, error=redact(str(error), _secret_values(state)))
    except Exception as error:  # a buggy provider must not break the others
        logger.exception("Provider %s failed unexpectedly", key)
        return Attempt(key, error=f"Unexpected provider failure ({type(error).__name__})")


async def attempt_all(
    states: list[ProviderState], call: ProviderCall, timeout_s: float
) -> list[Attempt]:
    return list(await asyncio.gather(*(attempt(s, call, timeout_s) for s in states)))


async def attempt_until_hit(
    states: list[ProviderState],
    call: ProviderCall,
    timeout_s: float,
    is_hit: Callable[[Any], bool],
) -> list[Attempt]:
    """Sequential fallback: stop at the first provider whose value counts as a hit."""
    attempts: list[Attempt] = []
    for state in states:
        outcome = await attempt(state, call, timeout_s)
        attempts.append(outcome)
        if outcome.ok and is_hit(outcome.value):
            break
    return attempts


async def select_states(
    session: AsyncSession,
    registry: ProviderRegistry,
    provider: str | None,
    capability: Capability,
) -> tuple[list[ProviderState], bool]:
    """Providers to query and whether they are queried concurrently (``all``)."""
    states = await load_states(session, registry)
    if provider not in (None, ALL):
        return [_require_usable(states, provider, capability)], False
    active = [s for s in states if s.active and capability in s.provider.capabilities]
    return sorted(active, key=lambda s: not s.is_default), provider == ALL


def _require_usable(
    states: list[ProviderState], key: str | None, capability: Capability
) -> ProviderState:
    state = next((s for s in states if s.provider.key == key), None)
    if state is None:
        raise NotFoundError(f"Unknown provider '{key}'", code="provider_not_found")
    if not state.active:
        raise ValidationFailed(
            f"Provider '{key}' is not enabled and configured: enable it in the provider settings",
            code="provider_not_configured",
        )
    if capability not in state.provider.capabilities:
        raise ValidationFailed(
            f"Provider '{key}' does not support {capability.value}",
            code="unsupported_capability",
        )
    return state


def _barcode_result(outcome: Attempt) -> ProviderResult:
    return ProviderResult(
        provider=outcome.provider, ok=outcome.ok, error=outcome.error, candidate=outcome.value
    )


async def lookup_barcode(
    session: AsyncSession,
    registry: ProviderRegistry,
    raw_code: str,
    provider: str | None,
    timeout_s: float,
) -> BarcodeLookup:
    try:
        code = isbn.normalise_barcode(raw_code).code
    except isbn.InvalidBarcode as error:
        raise ValidationFailed(str(error), code="invalid_barcode") from error
    states, concurrent = await select_states(session, registry, provider, Capability.metadata)

    async def call(p: Provider, config: ProviderConfig) -> BookCandidate | None:
        return await p.lookup_barcode(code, config)

    if concurrent:
        attempts = await attempt_all(states, call, timeout_s)
    else:
        attempts = await attempt_until_hit(states, call, timeout_s, lambda v: v is not None)
    results = [_barcode_result(a) for a in attempts]
    hits = [r.candidate for r in results if r.candidate is not None]
    default_key = await default_provider_key(session, registry)
    return BarcodeLookup(
        code=raw_code,
        normalised_code=code,
        results=results,
        default_provider=default_key,
        duplicate_book_id=await books.find_by_barcode(session, code),
        merged=merge_candidates(hits, default_key),
    )


def rank_candidates(
    candidates: list[BookCandidate], title: str, author: str | None
) -> list[BookCandidate]:
    """Set each candidate's confidence from the fuzzy match and sort best first."""
    scored = [
        c.model_copy(
            update={
                "confidence": match_score.confidence(title, author, c.title, c.authors, c.subtitle)
            }
        )
        for c in candidates
    ]
    return sorted(scored, key=lambda c: -c.confidence)[:MAX_TEXT_CANDIDATES]


async def lookup_text(
    session: AsyncSession,
    registry: ProviderRegistry,
    title: str,
    author: str | None,
    provider: str | None,
    timeout_s: float,
) -> TextLookup:
    states, concurrent = await select_states(session, registry, provider, Capability.search_by_text)

    async def call(p: Provider, config: ProviderConfig) -> list[BookCandidate]:
        return await p.search_text(title, author, config)

    if concurrent:
        attempts = await attempt_all(states, call, timeout_s)
    else:
        attempts = await attempt_until_hit(states, call, timeout_s, bool)
    return TextLookup(
        results=[
            TextGroup(
                provider=a.provider,
                ok=a.ok,
                error=a.error,
                candidates=rank_candidates(a.value or [], title, author),
            )
            for a in attempts
        ]
    )
