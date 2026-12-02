"""``GET /api/v1/export/download?t=<signed token>``: the link ``export_collection`` hands out."""

from typing import Annotated

from fastapi import APIRouter, Query
from fastapi.responses import StreamingResponse

from booklib.api.deps import ProviderRegistryDep, SessionDep, SessionFactoryDep, SettingsDep
from booklib.api.transfer import _download as archive_response
from booklib.mcp import export_links

router = APIRouter(tags=["transfer"])


@router.get(
    "/export/download",
    response_class=StreamingResponse,
    summary="Download an export through a signed, short-lived link",
    description=(
        "Serves the `.codex` archive described by a link that the MCP tool `export_collection` "
        "created. The signed token in `t` is the credential (no cookie or bearer needed), it "
        "carries the selection and expires after `BOOKLIB_EXPORT_LINK_TTL_S` seconds (default "
        "600). 401 `unauthorized` when the token is wrong or expired."
    ),
)
async def download_export(
    t: Annotated[str, Query(description="Signed token from export_collection")],
    session: SessionDep,
    settings: SettingsDep,
    factory: SessionFactoryDep,
    registry: ProviderRegistryDep,
) -> StreamingResponse:
    options = await export_links.verify(session, settings, t)
    return await archive_response(factory, registry, options)
