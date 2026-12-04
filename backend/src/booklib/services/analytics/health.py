"""Data-quality report: missing fields, probable duplicates, author spellings, barcode problems."""

import re
import unicodedata
from collections import defaultdict
from collections.abc import Callable, Sequence
from dataclasses import dataclass
from difflib import SequenceMatcher
from typing import Any

from sqlalchemy import ColumnElement, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from booklib.models import Book
from booklib.schemas.analytics import (
    FilterGroup,
    FilterOp,
    FilterRule,
    HealthCheck,
    HealthReport,
    HealthSeverity,
)
from booklib.services.analytics import filters, privacy
from booklib.services.analytics.kinds import MAX_LIST_VALUES
from booklib.services.viewer import Viewer

EXAMPLES = 5
FUZZY_MIN_LENGTH = 8
FUZZY_RATIO = 0.9
MAX_FUZZY_NAMES = 1500


def _rule(field: str, op: FilterOp, value: Any = None) -> FilterRule:
    return FilterRule(field=field, op=op, value=value)


@dataclass(frozen=True)
class MissingCheck:
    """A check expressed purely in the filter language (so its count, examples and drill agree)."""

    key: str
    label: str
    description: str
    phrase: str  # completes "N books ..." in the insights feed
    severity: HealthSeverity
    weight: int  # 0 = not part of the completeness score
    rules: tuple[FilterRule, ...]

    @property
    def group(self) -> FilterGroup:
        return FilterGroup(op="and", children=list(self.rules))


def _missing(
    key: str,
    label: str,
    description: str,
    phrase: str,
    severity: HealthSeverity,
    weight: int,
    *rules: FilterRule,
) -> MissingCheck:
    return MissingCheck(key, label, description, phrase, severity, weight, tuple(rules))


MISSING_CHECKS: tuple[MissingCheck, ...] = (
    _missing(
        "missing_cover",
        "Missing cover",
        "Books without a cover image",
        "have no cover image",
        "warning",
        3,
        _rule("has_cover", "eq", False),
    ),
    _missing(
        "missing_barcode",
        "Missing barcode",
        "Books without an ISBN/EAN barcode",
        "lack a barcode",
        "warning",
        3,
        _rule("has_barcode", "eq", False),
    ),
    _missing(
        "missing_pages",
        "Missing page count",
        "Books without a page count",
        "lack a page count",
        "info",
        2,
        _rule("pages", "is_null"),
    ),
    _missing(
        "missing_category",
        "No category",
        "Books that are not in any category",
        "are not in any category",
        "warning",
        2,
        _rule("category", "is_null"),
    ),
    _missing(
        "missing_language",
        "Missing language",
        "Books without a language",
        "lack a language",
        "info",
        2,
        _rule("language", "is_null"),
    ),
    _missing(
        "missing_summary",
        "Missing summary",
        "Books without a summary",
        "have no summary",
        "info",
        1,
        _rule("summary", "is_null"),
    ),
    _missing(
        "missing_price",
        "Missing purchase price",
        "Books without a purchase price",
        "lack a purchase price",
        "info",
        1,
        _rule("price", "is_null"),
    ),
    _missing(
        "missing_publisher",
        "Missing publisher",
        "Books without a publisher",
        "lack a publisher",
        "info",
        1,
        _rule("publisher", "is_null"),
    ),
    _missing(
        "missing_published",
        "Missing publication date",
        "Books without a publication year",
        "lack a publication year",
        "info",
        1,
        _rule("published_year", "is_null"),
    ),
    _missing(
        "unrated_read",
        "Read but unrated",
        "Books marked as read that have no rating",
        "are read but unrated",
        "info",
        0,
        _rule("read_status", "eq", "read"),
        _rule("rating", "is_null"),
    ),
    _missing(
        "series_without_index",
        "Series without volume number",
        "Books in a series that have no series index",
        "are in a series without a volume number",
        "info",
        0,
        _rule("series", "not_null"),
        _rule("series_index", "is_null"),
    ),
)

PHRASES = {check.key: check.phrase for check in MISSING_CHECKS}


# ---------------------------------------------------------------------------- pure helpers


def fold(text: str) -> str:
    """Lowercase, accent-free, alphanumeric words joined by single spaces."""
    plain = unicodedata.normalize("NFKD", text).encode("ascii", "ignore").decode()
    return " ".join(re.findall(r"[a-z0-9]+", plain.lower()))


_ARTICLES = ("the ", "a ", "an ", "der ", "die ", "das ", "le ", "la ", "les ", "el ")


def title_key(title: str, first_author: str | None) -> tuple[str, str]:
    folded = fold(title)
    for article in _ARTICLES:
        if folded.startswith(article):
            folded = folded[len(article) :]
            break
    return folded, fold(first_author or "")


def probable_duplicates(rows: Sequence[tuple[str, str, str | None]]) -> list[list[tuple[str, str]]]:
    """Groups of (id, title) whose normalised title and first author coincide."""
    groups: dict[tuple[str, str], list[tuple[str, str]]] = defaultdict(list)
    for book_id, title, author in rows:
        groups[title_key(title, author)].append((book_id, title))
    return [books for key, books in groups.items() if key[0] and len(books) > 1]


def gtin_valid(code: str) -> bool:
    """GS1 check digit for EAN-8 / UPC-A / EAN-13 / GTIN-14."""
    if not code.isdigit() or len(code) not in (8, 12, 13, 14):
        return False
    body = [int(c) for c in reversed(code[:-1])]
    total = sum(d * (3 if i % 2 == 0 else 1) for i, d in enumerate(body))
    return (10 - total % 10) % 10 == int(code[-1])


def _neighbours(code: str) -> set[str]:
    """Codes one wrong digit or one adjacent transposition away."""
    swaps = {
        code[:i] + code[i + 1] + code[i] + code[i + 2 :]
        for i in range(len(code) - 1)
        if code[i] != code[i + 1]
    }
    wrong = {
        code[:i] + digit + code[i + 1 :]
        for i in range(len(code))
        for digit in "0123456789"
        if digit != code[i]
    }
    return swaps | wrong


@dataclass(frozen=True)
class BarcodeRow:
    id: str
    code: str
    isbn10: str | None
    title: str


def near_identical_barcodes(rows: Sequence[BarcodeRow]) -> list[list[str]]:
    """Groups of book ids whose barcodes differ by a single digit / swap, or share an ISBN-10."""
    by_code = {row.code: row.id for row in rows}
    pairs: set[frozenset[str]] = set()
    for code, book_id in by_code.items():
        for near in _neighbours(code) & by_code.keys():
            pairs.add(frozenset((book_id, by_code[near])))
    by_isbn: dict[str, list[str]] = defaultdict(list)
    for row in rows:
        if row.isbn10:
            by_isbn[row.isbn10].append(row.id)
    pairs |= {frozenset(ids[:2]) for ids in by_isbn.values() if len(ids) > 1}
    return _merge_pairs(pairs)


def _merge_pairs(pairs: set[frozenset[str]]) -> list[list[str]]:
    parent: dict[str, str] = {}

    def find(item: str) -> str:
        parent.setdefault(item, item)
        while parent[item] != item:
            parent[item] = parent[parent[item]]
            item = parent[item]
        return item

    for pair in pairs:
        first, *rest = sorted(pair)
        for other in rest:
            parent[find(other)] = find(first)
    groups: dict[str, list[str]] = defaultdict(list)
    for item in list(parent):
        groups[find(item)].append(item)
    return [sorted(members) for members in groups.values() if len(members) > 1]


def _name_key(name: str) -> str:
    return " ".join(sorted(fold(name).split()))


def _similar(a: str, b: str) -> bool:
    long_enough = min(len(a), len(b)) >= FUZZY_MIN_LENGTH
    return (
        long_enough
        and abs(len(a) - len(b)) <= 3
        and SequenceMatcher(None, a, b).ratio() >= FUZZY_RATIO
    )


def author_variants(names: Sequence[str]) -> list[list[str]]:
    """Groups of author spellings that probably denote one person.

    Spellings are equal after folding case/accents/punctuation and word order ("Tolkien, J.R.R." =
    "J.R.R. Tolkien"); remaining names are compared by string similarity (typos).
    """
    distinct = sorted(set(names))
    pairs: set[frozenset[str]] = set()
    keyed: dict[str, list[str]] = defaultdict(list)
    for name in distinct:
        keyed[_name_key(name)].append(name)
    for spellings in keyed.values():
        pairs |= {frozenset((spellings[0], other)) for other in spellings[1:]}
    if len(keyed) <= MAX_FUZZY_NAMES:
        pairs |= _typo_pairs(keyed)
    return _merge_pairs(pairs)


def _typo_pairs(keyed: dict[str, list[str]]) -> set[frozenset[str]]:
    blocks: dict[str, list[str]] = defaultdict(list)
    for key in keyed:
        blocks[key[:1]].append(key)
    pairs: set[frozenset[str]] = set()
    for keys in blocks.values():
        for i, a in enumerate(keys):
            pairs |= {
                frozenset((keyed[a][0], keyed[b][0])) for b in keys[i + 1 :] if _similar(a, b)
            }
    return pairs


# ---------------------------------------------------------------------------- database


async def _titles(session: AsyncSession, conditions: list[ColumnElement]) -> list[str]:
    statement = (
        select(Book.title).where(*conditions).order_by(func.lower(Book.title)).limit(EXAMPLES)
    )
    return list((await session.scalars(statement)).all())


async def _missing_counts(session: AsyncSession) -> tuple[int, dict[str, int]]:
    clauses = {c.key: filters.compile_group(c.group)[0] for c in MISSING_CHECKS}
    columns = [func.count().filter(clause).label(key) for key, clause in clauses.items()]
    row = (await session.execute(select(func.count().label("total"), *columns))).one()
    return row.total, {key: getattr(row, key) for key in clauses}


async def _missing_check(session: AsyncSession, check: MissingCheck, count: int) -> HealthCheck:
    examples = await _titles(session, filters.compile_group(check.group)) if count else []
    return HealthCheck(
        key=check.key,
        label=check.label,
        description=check.description,
        count=count,
        severity=check.severity,
        filter=check.group,
        examples=examples,
    )


def _ids_filter(ids: Sequence[str]) -> FilterGroup:
    return FilterGroup(children=[_rule("id", "in", list(ids)[:MAX_LIST_VALUES])])


def _special(
    key: str,
    label: str,
    description: str,
    severity: HealthSeverity,
    ids: Sequence[str],
    examples: Sequence[str],
) -> HealthCheck:
    return HealthCheck(
        key=key,
        label=label,
        description=description,
        count=len(ids),
        severity=severity,
        filter=_ids_filter(ids) if ids else None,
        examples=list(examples)[:EXAMPLES],
    )


async def _duplicates_check(session: AsyncSession) -> HealthCheck:
    rows = (await session.execute(select(Book.id, Book.title, Book.authors))).all()
    prepared = [(str(r.id), r.title, r.authors[0] if r.authors else None) for r in rows]
    groups = probable_duplicates(prepared)
    ids = [book_id for group in groups for book_id, _ in group]
    examples = [f"{group[0][1]} (x{len(group)})" for group in groups]
    return _special(
        "duplicates",
        "Probable duplicates",
        "Books sharing a normalised title and first author with another book",
        "critical",
        ids,
        examples,
    )


async def _barcode_rows(session: AsyncSession) -> list[BarcodeRow]:
    statement = select(Book.id, Book.barcode, Book.isbn10, Book.title)
    statement = statement.where(Book.barcode.is_not(None))
    return [
        BarcodeRow(str(r.id), r.barcode, r.isbn10, r.title)
        for r in (await session.execute(statement)).all()
    ]


async def _barcode_checks(session: AsyncSession) -> list[HealthCheck]:
    rows = await _barcode_rows(session)
    titles = {row.id: row.title for row in rows}
    invalid = [row.id for row in rows if not gtin_valid(row.code)]
    groups = near_identical_barcodes(rows)
    clash = [book_id for group in groups for book_id in group]
    return [
        _special(
            "invalid_barcode",
            "Invalid barcode checksum",
            "Barcodes whose check digit does not match",
            "critical",
            invalid,
            [titles[i] for i in invalid],
        ),
        _special(
            "barcode_clash",
            "Near-identical barcodes",
            "Barcodes that differ by one digit or a swap, or books sharing an ISBN-10",
            "warning",
            clash,
            [" / ".join(titles[i] for i in g[:2]) for g in groups],
        ),
    ]


async def _author_check(session: AsyncSession) -> HealthCheck:
    names = list((await session.scalars(select(func.unnest(Book.authors)).distinct())).all())
    groups = author_variants(names)
    variants = [name for group in groups for name in group]
    ids: list[str] = []
    if variants:
        statement = select(Book.id).where(Book.authors.overlap(variants))
        ids = [str(i) for i in (await session.scalars(statement)).all()]
    check = _special(
        "author_spelling",
        "Inconsistent author spellings",
        "Books by authors written in more than one way",
        "warning",
        ids,
        [" / ".join(group[:3]) for group in groups],
    )
    if variants:
        check.filter = FilterGroup(children=[_rule("author", "in", variants[:MAX_LIST_VALUES])])
    return check


def _is_private(check: MissingCheck) -> bool:
    return bool(privacy.private_in_filter(check.group))


def completeness_score(total: int, counts: dict[str, int], *, owner: bool = True) -> int | None:
    """0-100: weighted share of (book, field) slots that are filled in. A visitor's score
    leaves out the checks on private fields, so it does not reveal them."""
    scored = [c for c in MISSING_CHECKS if c.weight and (owner or not _is_private(c))]
    if total == 0:
        return None
    weight_sum = sum(c.weight for c in scored)
    missing = sum(c.weight * min(counts[c.key], total) / total for c in scored)
    return round(100 * (1 - missing / weight_sum))


SPECIAL_CHECKS: tuple[Callable[[AsyncSession], Any], ...] = (
    _duplicates_check,
    _barcode_checks,
    _author_check,
)


async def _special_checks(session: AsyncSession) -> list[HealthCheck]:
    found: list[HealthCheck] = []
    for build in SPECIAL_CHECKS:
        result = await build(session)
        found += result if isinstance(result, list) else [result]
    return found


async def checks(session: AsyncSession) -> tuple[int, dict[str, int], list[HealthCheck]]:
    """(total books, missing counts, all checks)."""
    total, counts = await _missing_counts(session)
    special = await _special_checks(session)
    missing = [await _missing_check(session, c, counts[c.key]) for c in MISSING_CHECKS]
    return total, counts, [*special, *missing]


async def report(session: AsyncSession, viewer: Viewer) -> HealthReport:
    total, counts, all_checks = await checks(session)
    if not viewer.is_owner:
        all_checks = [c for c in all_checks if not privacy.private_in_filter(c.filter)]
    score = completeness_score(total, counts, owner=viewer.is_owner)
    return HealthReport(total_books=total, score=score, checks=all_checks)
