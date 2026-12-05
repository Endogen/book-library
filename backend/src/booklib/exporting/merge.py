"""Merge rules of ``strategy=update`` (pure functions over plain value dicts).

* an incoming empty value (null, blank, empty list, default flag) never overwrites anything;
* a field that is empty in the library is filled from the import;
* when both sides hold a different value the record with the newer ``updated_at`` wins;
* the live price block is taken (or kept) as a unit, by its ``live_checked_at``.
"""

from collections.abc import Mapping, Sequence
from datetime import datetime
from typing import Any

from booklib.exporting.format import BookRecord, WishRecord
from booklib.models.enums import ReadStatus

LIVE_FIELDS = (
    "live_price",
    "live_currency",
    "live_availability",
    "live_source",
    "live_url",
    "live_checked_at",
)
IMAGE_FIELDS = ("cover_image", "spine_image")
NOT_MERGED = {"id", "created_at", "updated_at", "price_history", "files", *LIVE_FIELDS}
NOT_MERGED |= {"cover_image_id", "spine_image_id"}
MERGE_FIELDS = tuple(name for name in BookRecord.model_fields if name not in NOT_MERGED)
WISH_MERGE_FIELDS = tuple(name for name in WishRecord.model_fields if name not in NOT_MERGED)
_DEFAULTS: dict[str, Any] = {
    "is_signed": False,
    "is_first_edition": False,
    "read_status": ReadStatus.unread,
}


def is_empty(field: str, value: Any) -> bool:
    if field in _DEFAULTS:
        return value == _DEFAULTS[field]
    return value is None or value == "" or value == [] or value == {}


def _live_is_empty(values: Mapping[str, Any]) -> bool:
    return all(values.get(name) is None for name in LIVE_FIELDS)


def _incoming_live_wins(existing: Mapping[str, Any], incoming: Mapping[str, Any]) -> bool:
    if _live_is_empty(incoming):
        return False
    if _live_is_empty(existing):
        return True
    old, new = existing.get("live_checked_at"), incoming.get("live_checked_at")
    return new is not None and (old is None or new > old)


def _live_changes(existing: Mapping[str, Any], incoming: Mapping[str, Any]) -> dict[str, Any]:
    if not _incoming_live_wins(existing, incoming):
        return {}
    if all(incoming.get(name) == existing.get(name) for name in LIVE_FIELDS):
        return {}
    return {name: incoming.get(name) for name in LIVE_FIELDS}


def plan_merge(
    existing: Mapping[str, Any],
    incoming: Mapping[str, Any],
    *,
    incoming_newer: bool,
    fields: Sequence[str] = MERGE_FIELDS,
) -> dict[str, Any]:
    """Field -> new value for everything that should change on the existing book (or wish, with
    ``fields=WISH_MERGE_FIELDS``)."""
    changes: dict[str, Any] = {}
    for name in fields:
        new, old = incoming.get(name), existing.get(name)
        if is_empty(name, new) or new == old:
            continue
        if incoming_newer or is_empty(name, old):
            changes[name] = new
    return changes | _live_changes(existing, incoming)


def is_newer(incoming: datetime | None, existing: datetime) -> bool:
    return incoming is not None and incoming > existing
