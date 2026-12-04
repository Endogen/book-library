"""Bodies and replies of the bulk book routes (``/books/ids``, ``/books/bulk/*``)."""

import uuid
from typing import Annotated, Self

from pydantic import BaseModel, ConfigDict, Field, StringConstraints, model_validator

from booklib.services.book_bulk import MAX_BULK_IDS

BulkIds = Annotated[
    list[uuid.UUID],
    Field(min_length=1, max_length=MAX_BULK_IDS, description="Book ids (duplicates count once)"),
]
TagEdits = Annotated[
    list[Annotated[str, StringConstraints(max_length=200)]],
    Field(max_length=50, description="Tags, matched case-insensitively"),
]


class BookIds(BaseModel):
    """Every id matching the filters of ``GET /books``, in the same order."""

    ids: list[uuid.UUID]
    total: int


class BulkTagRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    ids: BulkIds
    add: TagEdits = []
    remove: TagEdits = []

    @model_validator(mode="after")
    def _something_to_do(self) -> Self:
        if not any(tag.strip() for tag in [*self.add, *self.remove]):
            raise ValueError("give at least one tag in `add` or `remove`")
        return self


class BulkTagResult(BaseModel):
    """``changed + unchanged`` books were found; ``missing`` lists the ids that were not."""

    changed: int
    unchanged: int
    missing: list[uuid.UUID]


class BulkDeleteRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    ids: BulkIds


class BulkDeleteResult(BaseModel):
    deleted: int
    missing: list[uuid.UUID]
