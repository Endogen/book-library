"""``GET /api/v1/export/download?t=<signed token>``: the link ``export_collection`` hands out."""

from typing import Annotated

from fastapi import APIRouter, Query, Request
from fastapi.responses import StreamingResponse

from booklib.api.deps import ProviderRegistryDep, SessionDep, SessionFactoryDep, SettingsDep
from booklib.api.transfer import _download as archive_response
from booklib.mcp import export_links

router = APIRouter(tags=["transfer"])


def spent_links(request: Request) -> export_links.SpentLinks:
    return request.app.state.spent_export_links


@router.get(
    "/export/download",
    response_class=StreamingResponse,
    summary="Download an export through a signed, short-lived link",
    description=(
        "Serves the `.codex` archive described by a link that the MCP tool `export_collection` "
        "created. The signed token in `t` is the credential (no cookie or bearer needed), it "
        "carries the selection and expires after `BOOKLIB_EXPORT_LINK_TTL_S` seconds (default "
        "600). It works once, and only while the API token that created it is live. 401 "
        "`unauthorized` when the token is wrong, expired, already used or its issuer revoked."
    ),
)
async def download_export(
    t: Annotated[str, Query(description="Signed token from export_collection")],
    session: SessionDep,
    settings: SettingsDep,
    factory: SessionFactoryDep,
    registry: ProviderRegistryDep,
    request: Request,
) -> StreamingResponse:
    options = await export_links.verify(session, settings, t, spent_links(request))
    return await archive_response(factory, registry, options)
