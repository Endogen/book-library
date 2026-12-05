"""Argument types and parsers shared by the tools."""

import uuid
from typing import Annotated, Any, TypeAlias, TypeVar

from pydantic import Field

from booklib.mcp.reply import ActionableError

T = TypeVar("T")

# Not a PEP 695 alias: pydantic would turn that into a $ref in the MCP tool schema.
OneOrMany: TypeAlias = list[T] | T  # noqa: UP040
MAX_BATCH = 100

BookIdArg = Annotated[
    str,
    Field(description="Book id (UUID) as returned by search_books, get_book or add_book"),
]
BookIdsArg = Annotated[
    list[str],
    Field(
        description="One or more book ids (UUIDs from search_books); max 100 per call",
        min_length=1,
        max_length=MAX_BATCH,
    ),
]


WishIdArg = Annotated[
    str,
    Field(description="Wishlist item id (UUID) as returned by list_wishlist or add_to_wishlist"),
]


def _parse_id(value: str, what: str, finder: str) -> uuid.UUID:
    try:
        return uuid.UUID(value.strip())
    except (ValueError, AttributeError) as error:
        raise ActionableError(
            f"'{value}' is not a valid {what} id (a UUID like 3f2b8c1e-...)",
            next_step=f"call {finder} to find the {what} and use the 'id' it returns",
        ) from error


def parse_book_id(value: str) -> uuid.UUID:
    return _parse_id(value, "book", "search_books")


def parse_wish_id(value: str) -> uuid.UUID:
    return _parse_id(value, "wishlist item", "list_wishlist")


def as_list(value: Any) -> list[Any]:
    """A filter given as one value or as a list, as a list (None -> [])."""
    if value is None:
        return []
    return list(value) if isinstance(value, list | tuple) else [value]
