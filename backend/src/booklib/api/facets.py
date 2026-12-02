from typing import Annotated

from fastapi import APIRouter, Query

from booklib.api.deps import SessionDep
from booklib.schemas.facets import Facets
from booklib.services import facets

router = APIRouter(tags=["facets"])


@router.get("/facets", response_model=Facets)
async def get_facets(
    session: SessionDep, limit: Annotated[int, Query(ge=1, le=5000)] = facets.DEFAULT_LIMIT
) -> Facets:
    """Distinct tags, categories, authors, languages and publishers with counts."""
    return await facets.get_facets(session, limit)
