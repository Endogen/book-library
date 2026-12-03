"""``Cache-Control`` for reads that can be shared (route dependencies).

The rule: a shared cache may only keep what is identical for every requester. The owner's answers
carry private data, so they are never stored; visitor answers are identical, so they may be kept
briefly, keyed on who is asking (``Vary``) in case a proxy ignores ``private``.
"""

from fastapi import Response

from booklib.api.deps import ViewerDep
from booklib.services.viewer import OWNER

VISITOR_MAX_AGE_S = 60
STATIC_MAX_AGE_S = 300
VISITOR_CACHE = f"public, max-age={VISITOR_MAX_AGE_S}"
OWNER_CACHE = "private, no-store"


def cache_static(response: Response) -> None:
    """Identical for everyone, owner included (e.g. the analytics catalog)."""
    response.headers["Cache-Control"] = f"public, max-age={STATIC_MAX_AGE_S}"


def cache_per_viewer(response: Response, viewer: ViewerDep) -> None:
    """Differs per viewer: public and short for visitors, never stored for the owner."""
    response.headers["Cache-Control"] = OWNER_CACHE if viewer is OWNER else VISITOR_CACHE
    response.headers["Vary"] = "Cookie, Authorization"


def no_store(response: Response) -> None:
    response.headers["Cache-Control"] = "no-store"
