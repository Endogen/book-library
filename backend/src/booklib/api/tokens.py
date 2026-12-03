import uuid

from fastapi import APIRouter, Response

from booklib.api.deps import SessionDep, SessionOnlyDep
from booklib.schemas.tokens import TokenCreate, TokenCreated, TokenOut
from booklib.services import tokens

router = APIRouter(prefix="/tokens", tags=["tokens"], dependencies=[SessionOnlyDep])


@router.get("", response_model=list[TokenOut])
async def list_tokens(session: SessionDep) -> list[TokenOut]:
    return [TokenOut.model_validate(t) for t in await tokens.list_tokens(session)]


@router.post("", response_model=TokenCreated, status_code=201)
async def create_token(body: TokenCreate, session: SessionDep) -> TokenCreated:
    token, plaintext = await tokens.create_token(session, body.name)
    return TokenCreated(**TokenOut.model_validate(token).model_dump(), token=plaintext)


@router.delete("/{token_id}", status_code=204)
async def revoke_token(token_id: uuid.UUID, session: SessionDep) -> Response:
    await tokens.revoke_token(session, token_id)
    return Response(status_code=204)
