"""Aggregates every REST router under ``/api/v1``.

Extension point: other agents add ``from booklib.api import <module>`` and an
``api_router.include_router(<module>.router)`` line below (lookup, analytics,
export/import, ...). Keep route modules thin; business logic lives in ``services/``.
"""

from fastapi import APIRouter

from booklib.api import (
    analytics,
    auth,
    book_records,
    books,
    dashboards,
    facets,
    files,
    health,
    images,
    lookup,
    providers,
    settings,
    tokens,
    transfer,
    wishlist,
)

api_router = APIRouter()
api_router.include_router(health.router)
api_router.include_router(analytics.router)
api_router.include_router(dashboards.router)
api_router.include_router(auth.router)
api_router.include_router(tokens.router)
api_router.include_router(settings.router)
api_router.include_router(books.router)
api_router.include_router(book_records.router)
api_router.include_router(images.router)
api_router.include_router(files.router)
api_router.include_router(facets.router)
api_router.include_router(providers.router)
api_router.include_router(lookup.router)
api_router.include_router(transfer.router)
api_router.include_router(wishlist.router)
