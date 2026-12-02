"""Value kinds of filterable fields: which operators apply and how operands are coerced."""

import math
import uuid
from collections.abc import Callable
from dataclasses import dataclass
from datetime import date
from decimal import Decimal, InvalidOperation
from typing import Any

MAX_LIST_VALUES = 500

_ORDERED = frozenset({"eq", "neq", "in", "nin", "gt", "gte", "lt", "lte", "between"})
_NULLABLE = frozenset({"is_null", "not_null"})
_SET = frozenset({"eq", "neq", "in", "nin"})


class OperandError(ValueError):
    """An operand does not fit the field; the message is shown to the API client."""


def _text(value: Any) -> str:
    if not isinstance(value, str):
        raise OperandError(f"expected a string, got {value!r}")
    return value


def _number(value: Any) -> Decimal:
    if isinstance(value, bool) or not isinstance(value, int | float | Decimal | str):
        raise OperandError(f"expected a number, got {value!r}")
    try:
        number = Decimal(str(value))
    except InvalidOperation as error:
        raise OperandError(f"expected a number, got {value!r}") from error
    if not number.is_finite() or (isinstance(value, float) and not math.isfinite(value)):
        raise OperandError(f"expected a finite number, got {value!r}")
    return number


def _integer(value: Any) -> Decimal:
    number = _number(value)
    if number != number.to_integral_value():
        raise OperandError(f"expected a whole number, got {value!r}")
    return number


def _date(value: Any) -> date:
    try:
        return date.fromisoformat(_text(value))
    except ValueError as error:
        raise OperandError(f"expected an ISO date YYYY-MM-DD, got {value!r}") from error


def _bool(value: Any) -> bool:
    if not isinstance(value, bool):
        raise OperandError(f"expected true or false, got {value!r}")
    return value


def _uuid(value: Any) -> str:
    try:
        return str(uuid.UUID(_text(value)))
    except ValueError as error:
        raise OperandError(f"expected a UUID, got {value!r}") from error


@dataclass(frozen=True)
class ValueKind:
    name: str
    ops: frozenset[str]
    coerce: Callable[[Any], Any]
    numeric: bool = False


KINDS: dict[str, ValueKind] = {
    kind.name: kind
    for kind in (
        ValueKind("text", _SET | {"contains"} | _NULLABLE, _text),
        ValueKind("array", _SET | {"contains"} | _NULLABLE, _text),
        ValueKind("enum", _SET | _NULLABLE, _text),
        ValueKind("number", _ORDERED | _NULLABLE, _number, numeric=True),
        ValueKind("integer", _ORDERED | _NULLABLE, _integer, numeric=True),
        ValueKind("date", _ORDERED | _NULLABLE, _date),
        ValueKind("bool", frozenset({"eq", "neq"}), _bool),
        ValueKind("uuid", _SET, _uuid),
    )
}
