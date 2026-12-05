"""FilterGroup -> SQL (values are always bound parameters) and BookFilters -> FilterGroup."""

import re
from collections.abc import Callable
from dataclasses import dataclass
from decimal import Decimal
from typing import Any

from sqlalchemy import ColumnElement, Numeric, and_, any_, func, literal, not_, or_

from booklib.schemas.analytics import FilterGroup, FilterNode, FilterOp, FilterRule
from booklib.schemas.book_filters import BookFilters
from booklib.services.analytics.catalog import FIELDS, Field
from booklib.services.analytics.groupings import Expr
from booklib.services.analytics.issues import QueryIssue, unknown_key
from booklib.services.analytics.kinds import KINDS, MAX_LIST_VALUES, OperandError, ValueKind


@dataclass(frozen=True)
class Operand:
    field: Field
    kind: ValueKind
    op: str
    value: Any  # coerced: scalar, list or None


def _coerce_one(field: Field, kind: ValueKind, value: Any) -> Any:
    coerced = kind.coerce(value)
    if field.values is None:
        return coerced
    lowered = str(coerced).lower()
    if lowered not in field.values:
        valid = ", ".join(field.values)
        raise OperandError(f"'{coerced}' is not a valid value for '{field.key}'; valid: {valid}")
    return lowered


def _coerce_list(field: Field, kind: ValueKind, op: str, value: Any) -> list[Any]:
    if not isinstance(value, list):
        raise OperandError(f"operator '{op}' needs a list value")
    size = 2 if op == "between" else None
    if size and len(value) != size:
        raise OperandError("operator 'between' needs exactly two values: [low, high]")
    if not value or len(value) > MAX_LIST_VALUES:
        raise OperandError(f"operator '{op}' needs 1-{MAX_LIST_VALUES} values")
    return [_coerce_one(field, kind, item) for item in value]


def _operand_value(field: Field, kind: ValueKind, op: str, value: Any) -> Any:
    if op in ("is_null", "not_null"):
        return None
    if op in ("in", "nin", "between"):
        return _coerce_list(field, kind, op, value)
    return _coerce_one(field, kind, value)


def resolve(rule: FilterRule) -> Operand:
    """Look the rule up in the catalog and coerce its value; raises ``QueryIssue``."""
    field = FIELDS.get(rule.field)
    if field is None:
        raise unknown_key("field", rule.field, FIELDS, path="field")
    kind = KINDS[field.kind]
    allowed = field.ops or kind.ops
    if rule.op not in allowed:
        raise QueryIssue(
            f"operator '{rule.op}' is not valid for {field.kind} field '{field.key}'; "
            f"valid operators: {', '.join(sorted(allowed))}",
            path="op",
            valid=allowed,
        )
    try:
        value = _operand_value(field, kind, rule.op, rule.value)
    except OperandError as error:
        raise QueryIssue(str(error), path="value") from error
    return Operand(field, kind, rule.op, value)


# --------------------------------------------------------------------------- predicates


def _escape(text: str) -> str:
    return re.sub(r"([\\%_])", r"\\\1", text)


def _like(column: Expr, text: str) -> ColumnElement:
    return column.ilike(f"%{_escape(text)}%", escape="\\")


def _overlap(column: Expr, values: Any) -> ColumnElement[bool]:
    """``column && values``: the same SQL as the postgresql ARRAY comparator's ``overlap()``."""
    return column.bool_op("&&")(values)


SCALAR_OPS: dict[str, Callable[[Expr, Any], ColumnElement]] = {
    "eq": lambda c, v: c == v,
    "neq": lambda c, v: c.is_distinct_from(v),
    "in": lambda c, v: c.in_(v),
    "nin": lambda c, v: or_(c.is_(None), c.not_in(v)),
    "gt": lambda c, v: c > v,
    "gte": lambda c, v: c >= v,
    "lt": lambda c, v: c < v,
    "lte": lambda c, v: c <= v,
    "between": lambda c, v: c.between(v[0], v[1]),
    "contains": lambda c, v: _like(c, v),
    "is_null": lambda c, v: c.is_(None),
    "not_null": lambda c, v: c.is_not(None),
}

ARRAY_OPS: dict[str, Callable[[Expr, Any], ColumnElement]] = {
    "eq": lambda c, v: literal(v) == any_(c),
    "neq": lambda c, v: not_(literal(v) == any_(c)),
    "in": lambda c, v: _overlap(c, v),
    "nin": lambda c, v: not_(_overlap(c, v)),
    "contains": lambda c, v: _like(func.array_to_string(c, " | "), v),
    "is_null": lambda c, v: func.cardinality(c) == 0,
    "not_null": lambda c, v: func.cardinality(c) > 0,
}


def _bind(kind: ValueKind, value: Any) -> Any:
    """Numbers are bound as NUMERIC so they compare cleanly with integer and numeric columns."""
    if not kind.numeric or value is None:
        return value
    if isinstance(value, list):
        return [literal(item, Numeric) for item in value]
    return literal(value, Numeric)


def compile_rule(rule: FilterRule) -> ColumnElement:
    operand = resolve(rule)
    field = operand.field
    if field.predicate is not None:
        return field.predicate(operand.op, operand.value)
    table = ARRAY_OPS if operand.kind.name == "array" else SCALAR_OPS
    value = operand.value
    if operand.kind.name == "array" and operand.op in ("in", "nin"):
        return table[operand.op](field.column(), value)
    return table[operand.op](field.column(), _bind(operand.kind, value))


def compile_node(node: FilterNode) -> ColumnElement | None:
    if isinstance(node, FilterRule):
        return compile_rule(node)
    parts = [part for part in map(compile_node, node.children) if part is not None]
    if not parts:
        return None
    return and_(*parts) if node.op == "and" else or_(*parts)


def compile_group(group: FilterGroup | None) -> list[ColumnElement]:
    """Zero or one clause (an empty tree matches everything)."""
    clause = compile_node(group) if group is not None else None
    return [] if clause is None else [clause]


# --------------------------------------------------------------------------- BookFilters bridge

_ALL_OF = ("author", "tag", "category")  # repeated values must ALL match
_ANY_OF = ("rarity", "condition", "read_status", "binding", "language")
_FLAGS = ("has_file", "signed", "first_edition", "on_loan")
_BOUNDS: dict[str, tuple[str, FilterOp]] = {
    "rating_min": ("rating", "gte"),
    "pages_min": ("pages", "gte"),
    "pages_max": ("pages", "lte"),
    "year_min": ("published_year", "gte"),
    "year_max": ("published_year", "lte"),
    "price_min": ("price", "gte"),
    "price_max": ("price", "lte"),
}


def _plain(value: Any) -> Any:
    value = getattr(value, "value", value)
    return float(value) if isinstance(value, Decimal) else value


def _set_rules(filters: BookFilters) -> list[FilterRule]:
    rules = []
    for name in _ALL_OF:
        rules += [FilterRule(field=name, op="eq", value=v) for v in getattr(filters, name)]
    for name in _ANY_OF:
        values = [_plain(v) for v in getattr(filters, name)]
        if values:
            rules.append(FilterRule(field=name, op="in", value=values))
    return rules


def _scalar_rules(filters: BookFilters) -> list[FilterRule]:
    rules = []
    for name in _FLAGS:
        if getattr(filters, name) is not None:
            rules.append(FilterRule(field=name, op="eq", value=getattr(filters, name)))
    for name, (field, op) in _BOUNDS.items():
        if getattr(filters, name) is not None:
            rules.append(FilterRule(field=field, op=op, value=_plain(getattr(filters, name))))
    if filters.q:
        rules.append(FilterRule(field="q", op="contains", value=filters.q))
    return rules


def _book_filter_rules(filters: BookFilters) -> list[FilterRule]:
    return [*_set_rules(filters), *_scalar_rules(filters)]


def from_book_filters(filters: BookFilters | None) -> FilterGroup:
    """The ``/books`` filter parameters expressed as an AND group (same semantics)."""
    return FilterGroup(op="and", children=[*_book_filter_rules(filters)] if filters else [])


def combine(*groups: FilterGroup | None) -> FilterGroup:
    """AND several filter groups (empty ones are dropped)."""
    parts: list[FilterNode] = [g for g in groups if g is not None and g.children]
    return FilterGroup(op="and", children=parts)
