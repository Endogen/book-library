"""Aggregates every REST router under ``/api/v1``.

Extension point: other agents add ``from booklib.api import <module>`` and an
``api_router.include_router(<module>.router)`` line below (lookup, stats/analytics,
export/import, ...). Keep route modules thin; business logic lives in ``services/``.
"""

from fastapi import APIRouter

from booklib.api import auth, health

api_router = APIRouter()
api_router.include_router(health.router)
api_router.include_router(auth.router)
