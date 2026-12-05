"""The semantic layer: declarative registries of measures, dimensions and filter fields.

Adding a measure, a dimension or a filterable field is ONE entry in the lists below; the query
engine, validation, the ``/analytics/catalog`` endpoint, the explorer and MCP pick it up.
"""

from collections.abc import Callable
from dataclasses import dataclass
from decimal import Decimal
from typing import Any

from sqlalchemy import (
    BigInteger,
    ColumnElement,
    Date,
    Integer,
    Numeric,
    Text,
    and_,
    cast,
    distinct,
    extract,
    func,
    select,
    true,
)
from sqlalchemy.orm import aliased

from booklib.models import Book, BookFile
from booklib.models.enums import Binding, Condition, Rarity, ReadStatus
from booklib.schemas.analytics import DimensionType, Polarity
from booklib.services import book_filters, book_search
from booklib.services.analytics import groupings as g
from booklib.services.analytics.groupings import Expr, Grouping, Source

READ = ReadStatus.read

# --------------------------------------------------------------------------- joins
# Named FROM extensions a measure/dimension can require (`requires=("file_counts",)`).

FILE_COUNTS = (
    select(BookFile.book_id.label("book_id"), func.count().label("n"))
    .group_by(BookFile.book_id)
    .subquery("file_counts")
)
JOINS: dict[str, Callable[[Any], Any]] = {
    "file_counts": lambda frm: frm.outerjoin(FILE_COUNTS, FILE_COUNTS.c.book_id == Book.id),
}


# --------------------------------------------------------------------------- measures


@dataclass(frozen=True, kw_only=True)
class Measure:
    key: str
    label: str
    description: str
    unit: str  # books | pages | authors | files | currency | rating | percent | days
    format: str  # integer | decimal | currency | percent | rating | days
    build: Callable[[], ColumnElement]  # aggregate expression over the (filtered) books
    additive: bool = True  # True: empty groups are 0; False: empty groups are NULL
    polarity: Polarity = "up"  # is an increase good ("up"), bad ("down") or neutral
    requires: tuple[str, ...] = ()
    owner_only: bool = False  # built from the owner's private data: visitors get 403


def _books(*conditions: Expr) -> ColumnElement:
    count = func.count(distinct(Book.id))
    return count.filter(and_(*conditions)) if conditions else count


def _sum(column: Expr, *conditions: Expr) -> ColumnElement:
    total = func.sum(column)
    return func.coalesce(total.filter(and_(*conditions)) if conditions else total, 0)


def _avg(column: Expr, *conditions: Expr) -> ColumnElement:
    mean = func.avg(column)
    return mean.filter(and_(*conditions)) if conditions else mean


def _share(part: Expr, whole: Expr) -> ColumnElement:
    return cast(100, Numeric) * part / func.nullif(whole, 0)


def _authors_distinct() -> ColumnElement:
    """Distinct authors of the group's books (correlated: an aggregate over an unnest)."""
    other = aliased(Book)
    names = func.unnest(other.authors).table_valued("name").render_derived(name="an").lateral("an")
    in_group = other.id == func.any(func.array_agg(Book.id))
    return (
        select(func.count(distinct(names.c.name)))
        .select_from(other)
        .join(names, true())
        .where(in_group)
        .scalar_subquery()
    )


def _distinct(column: Expr) -> ColumnElement:
    return func.count(distinct(g.clean_text(column)))


_PRICED_BOTH = (Book.live_price.is_not(None), Book.buy_price.is_not(None))
_STARTED = Book.read_status.in_([ReadStatus.read, ReadStatus.reading, ReadStatus.abandoned])
_RARE = Book.rarity.in_([Rarity.rare, Rarity.very_rare, Rarity.legendary])
_FILES = func.coalesce(FILE_COUNTS.c.n, 0)


def _value_delta() -> ColumnElement:
    return _sum(Book.live_price - Book.buy_price, *_PRICED_BOTH)


def _value_delta_pct() -> ColumnElement:
    return _share(_value_delta(), _sum(Book.buy_price, *_PRICED_BOTH))


def _days_to_finish() -> ColumnElement:
    return _avg(
        Book.read_date - Book.started_date,
        Book.read_date.is_not(None),
        Book.started_date.is_not(None),
        Book.read_date >= Book.started_date,
    )


_MEASURE_LIST: tuple[Measure, ...] = (
    Measure(
        key="books",
        label="Books",
        unit="books",
        format="integer",
        build=_books,
        description="Number of distinct books",
    ),
    Measure(
        key="pages",
        label="Pages",
        unit="pages",
        format="integer",
        build=lambda: _sum(Book.page_count),
        description="Total page count (books without a page count contribute 0)",
    ),
    Measure(
        key="authors_distinct",
        label="Authors",
        unit="authors",
        format="integer",
        build=_authors_distinct,
        additive=True,
        description="Number of distinct authors across the books",
    ),
    Measure(
        key="series_distinct",
        label="Series",
        unit="series",
        format="integer",
        build=lambda: _distinct(Book.series_name),
        description="Number of distinct series",
    ),
    Measure(
        key="publishers_distinct",
        label="Publishers",
        unit="publishers",
        format="integer",
        build=lambda: _distinct(Book.publisher),
        description="Number of distinct publishers",
    ),
    Measure(
        key="languages_distinct",
        label="Languages",
        unit="languages",
        format="integer",
        build=lambda: _distinct(Book.language),
        description="Number of distinct languages",
    ),
    Measure(
        key="avg_rating",
        label="Average rating",
        unit="rating",
        format="rating",
        build=lambda: _avg(Book.rating),
        additive=False,
        description="Mean personal rating (0-5) over rated books",
    ),
    Measure(
        key="rated_books",
        label="Rated books",
        unit="books",
        format="integer",
        build=lambda: func.count(Book.rating),
        description="Books that have a rating",
    ),
    Measure(
        key="avg_pages",
        label="Average pages",
        unit="pages",
        format="integer",
        build=lambda: _avg(Book.page_count),
        additive=False,
        description="Mean page count over books that have one",
    ),
    Measure(
        key="spent",
        owner_only=True,
        label="Spent",
        unit="currency",
        format="currency",
        polarity="neutral",
        build=lambda: _sum(Book.buy_price),
        description="Sum of purchase prices (currencies are not converted)",
    ),
    Measure(
        key="avg_price",
        owner_only=True,
        label="Average price",
        unit="currency",
        format="currency",
        build=lambda: _avg(Book.buy_price),
        additive=False,
        polarity="neutral",
        description="Mean purchase price over books that have one",
    ),
    Measure(
        key="live_value",
        label="Live value",
        unit="currency",
        format="currency",
        build=lambda: _sum(Book.live_price),
        description="Sum of the latest live market prices (books without one contribute 0)",
    ),
    Measure(
        key="value_delta",
        owner_only=True,
        label="Value change",
        unit="currency",
        format="currency",
        build=_value_delta,
        description="Live price minus purchase price, over books that have both",
    ),
    Measure(
        key="value_delta_pct",
        owner_only=True,
        label="Value change %",
        unit="percent",
        format="percent",
        build=_value_delta_pct,
        additive=False,
        description="Value change as % of the purchase price of those same books",
    ),
    Measure(
        key="read_pct",
        label="Read %",
        unit="percent",
        format="percent",
        build=lambda: _share(_books(Book.read_status == READ), _books()),
        additive=False,
        description="Share of books with status 'read'",
    ),
    Measure(
        key="completion_rate",
        label="Completion rate",
        unit="percent",
        format="percent",
        build=lambda: _share(_books(Book.read_status == READ), _books(_STARTED)),
        additive=False,
        description="Of the books you started (reading, read, abandoned), the % finished",
    ),
    Measure(
        key="books_read",
        label="Books read",
        unit="books",
        format="integer",
        build=lambda: _books(Book.read_status == READ),
        description="Books with status 'read'",
    ),
    Measure(
        key="unread_books",
        label="Unread books",
        unit="books",
        format="integer",
        polarity="neutral",
        build=lambda: _books(Book.read_status == ReadStatus.unread),
        description="Books with status 'unread'",
    ),
    Measure(
        key="pages_read",
        label="Pages read",
        unit="pages",
        format="integer",
        build=lambda: _sum(Book.page_count, Book.read_status == READ),
        description="Total pages of books with status 'read'",
    ),
    Measure(
        key="avg_days_to_finish",
        label="Days to finish",
        unit="days",
        format="days",
        build=_days_to_finish,
        additive=False,
        polarity="down",
        description="Mean days between started and finished date",
    ),
    Measure(
        key="files",
        owner_only=True,
        label="Digital files",
        unit="files",
        format="integer",
        build=lambda: cast(func.coalesce(func.sum(_FILES), 0), BigInteger),
        requires=("file_counts",),
        description="Number of attached digital copies",
    ),
    Measure(
        key="books_with_files",
        owner_only=True,
        label="Books with a file",
        unit="books",
        format="integer",
        build=lambda: _books(_FILES > 0),
        requires=("file_counts",),
        description="Books that have at least one digital copy",
    ),
    Measure(
        key="signed",
        label="Signed",
        unit="books",
        format="integer",
        build=lambda: _books(Book.is_signed.is_(True)),
        description="Signed copies",
    ),
    Measure(
        key="first_editions",
        label="First editions",
        unit="books",
        format="integer",
        build=lambda: _books(Book.is_first_edition.is_(True)),
        description="First-edition copies",
    ),
    Measure(
        key="rare_books",
        label="Rare books",
        unit="books",
        format="integer",
        build=lambda: _books(_RARE),
        description="Books with rarity rare, very_rare or legendary",
    ),
)


# --------------------------------------------------------------------------- fields


@dataclass(frozen=True, kw_only=True)
class Field:
    """Something a filter rule can talk about."""

    key: str
    label: str
    description: str
    kind: str  # key of kinds.KINDS
    column: Source  # SQL expression filters compare against
    values: tuple[str, ...] | None = None  # allowed values of an enum field
    ops: frozenset[str] | None = None  # restrict the operators of the kind
    predicate: Callable[[str, Any], ColumnElement] | None = None  # custom compilation
    owner_only: bool = False  # the owner's private data: visitors get 403


@dataclass(frozen=True, kw_only=True)
class Dimension(Field):
    """A field that can also be grouped by."""

    type: DimensionType
    grouping: Grouping

    @property
    def is_temporal(self) -> bool:
        return self.type == "temporal"


def _text_col(column: Expr) -> Source:
    return lambda: g.clean_text(column)


def _text(key: str, label: str, description: str, column: Expr, **extra: Any) -> Dimension:
    return Dimension(
        key=key,
        label=label,
        description=description,
        kind="text",
        type="categorical",
        column=_text_col(column),
        grouping=g.Plain(lambda: column),
        **extra,
    )


def _multi(key: str, label: str, description: str, column: Expr) -> Dimension:
    return Dimension(
        key=key,
        label=label,
        description=description,
        kind="array",
        type="multi_value",
        column=lambda: column,
        grouping=g.FanOut(lambda: column),
    )


def _enum(key: str, label: str, description: str, column: Expr, enum: Any) -> Dimension:
    values = tuple(member.value for member in enum)
    return Dimension(
        key=key,
        label=label,
        description=description,
        kind="enum",
        values=values,
        type="categorical",
        column=lambda: cast(column, Text),
        grouping=g.Enum(lambda: column, values),
    )


def _flag(key: str, label: str, description: str, expression: Source, **extra: Any) -> Dimension:
    return Dimension(
        key=key,
        label=label,
        description=description,
        kind="bool",
        type="categorical",
        column=expression,
        grouping=g.Boolean(expression),
        **extra,
    )


def _bucketed(key: str, label: str, description: str, column: Expr, **options: Any) -> Dimension:
    kind = "integer" if options.pop("whole", False) else "number"
    owner_only = options.pop("owner_only", False)
    return Dimension(
        key=key,
        label=label,
        description=description,
        kind=kind,
        type="numeric",
        column=lambda: column,
        grouping=g.Bucketed(lambda: column, **options),
        owner_only=owner_only,
    )


def _series(key: str, label: str, description: str, column: Source, **options: Any) -> Dimension:
    return Dimension(
        key=key,
        label=label,
        description=description,
        kind="integer",
        type="numeric",
        column=column,
        grouping=g.IntegerSeries(column, **options),
    )


def _when(key: str, label: str, description: str, column: Source, **extra: Any) -> Dimension:
    return Dimension(
        key=key,
        label=label,
        description=description,
        kind="date",
        type="temporal",
        column=column,
        grouping=g.Temporal(column),
        **extra,
    )


def _part(
    key: str, label: str, description: str, date_of: Source, part: str, names: tuple[str, ...]
) -> Dimension:
    def number() -> ColumnElement:
        return cast(extract(part, date_of()), Numeric)

    return Dimension(
        key=key,
        label=label,
        description=description,
        kind="integer",
        type="categorical",
        column=number,
        grouping=g.DatePart(date_of, part, names),
    )


def _added_on() -> ColumnElement:
    return cast(func.timezone("UTC", Book.created_at), Date)


def _decade() -> ColumnElement:
    return cast(func.floor(cast(Book.published_year, Numeric) / 10) * 10, Integer)


WEEKDAYS = ("Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun")
MONTHS = ("Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec")
_PAGE_OPTIONS: dict[str, Any] = {"style": "inclusive", "minimum_step": Decimal(10), "whole": True}

_DIMENSION_LIST: tuple[Dimension, ...] = (
    _multi(
        "author", "Author", "One group per author (co-authors each count the book)", Book.authors
    ),
    _multi("category", "Category", "One group per category", Book.categories),
    _multi("tag", "Tag", "One group per tag", Book.tags),
    _text("series", "Series", "Series name", Book.series_name),
    _text("publisher", "Publisher", "Publisher", Book.publisher),
    _text("language", "Language", "ISO 639-1 language code", Book.language),
    _text("location", "Location", "Physical shelf / location", Book.location, owner_only=True),
    _text(
        "shop",
        "Bought at",
        "Shop or seller the book was bought at",
        Book.bought_at,
        owner_only=True,
    ),
    _enum("binding", "Binding", "Hardcover, paperback, ...", Book.binding, Binding),
    _enum("rarity", "Rarity", "common ... legendary (natural order)", Book.rarity, Rarity),
    _enum("condition", "Condition", "mint ... poor (natural order)", Book.condition, Condition),
    _enum(
        "read_status",
        "Reading status",
        "unread, reading, read, abandoned",
        Book.read_status,
        ReadStatus,
    ),
    _bucketed(
        "rating",
        "Rating",
        "Personal rating in 0.5 steps",
        Book.rating,
        style="floor",
        step=Decimal("0.5"),
    ),
    _bucketed(
        "pages",
        "Pages",
        "Page count, auto-sized buckets (see bucket_overrides)",
        Book.page_count,
        **_PAGE_OPTIONS,
    ),
    _bucketed(
        "price",
        "Price",
        "Purchase price, auto-sized buckets (see bucket_overrides)",
        Book.buy_price,
        owner_only=True,
    ),
    _series("published_year", "Published year", "Year of publication", lambda: Book.published_year),
    _series(
        "published_decade",
        "Published decade",
        "Decade of publication",
        _decade,
        step=10,
        suffix="s",
    ),
    _when("added_at", "Added", "When the book was added to the library (UTC)", _added_on),
    _when("bought_at", "Bought", "Purchase date", lambda: Book.buy_date, owner_only=True),
    _when("started_at", "Started", "Date reading started", lambda: Book.started_date),
    _when("finished_at", "Finished", "Date reading finished", lambda: Book.read_date),
    _part(
        "added_weekday",
        "Added on weekday",
        "Weekday a book was added (Mon=1)",
        _added_on,
        "isodow",
        WEEKDAYS,
    ),
    _part(
        "added_month",
        "Added in month",
        "Month of the year a book was added (Jan=1)",
        _added_on,
        "month",
        MONTHS,
    ),
    _part(
        "finished_month",
        "Finished in month",
        "Month of the year a book was finished",
        lambda: Book.read_date,
        "month",
        MONTHS,
    ),
    _part(
        "finished_weekday",
        "Finished on weekday",
        "Weekday a book was finished (Mon=1)",
        lambda: Book.read_date,
        "isodow",
        WEEKDAYS,
    ),
    _flag("signed", "Signed", "Is the copy signed", lambda: Book.is_signed),
    _flag("first_edition", "First edition", "Is it a first edition", lambda: Book.is_first_edition),
    _flag("has_cover", "Has cover", "Has a cover image", lambda: Book.cover_image_id.is_not(None)),
    _flag(
        "has_file",
        "Has digital copy",
        "Has an attached file",
        book_filters.has_file_clause,
        owner_only=True,
    ),
    _flag(
        "on_loan",
        "On loan",
        "Lent to someone now",
        lambda: Book.lent_to.is_not(None),
        owner_only=True,
    ),
    _flag(
        "has_barcode", "Has barcode", "Has an ISBN/EAN barcode", lambda: Book.barcode.is_not(None)
    ),
)


def _search(op: str, value: Any) -> ColumnElement:
    return book_search.search_condition(value)


def _extra(
    key: str, label: str, description: str, kind: str, column: Source, **extra: Any
) -> Field:
    return Field(key=key, label=label, description=description, kind=kind, column=column, **extra)


_FIELD_LIST: tuple[Field, ...] = (
    _extra(
        "q",
        "Search",
        "Full-text + typo-tolerant search (same as /books?q=)",
        "text",
        lambda: Book.title,
        ops=frozenset({"contains"}),
        predicate=_search,
    ),
    _extra("id", "Book id", "Book UUID", "uuid", lambda: cast(Book.id, Text)),
    _extra("title", "Title", "Book title", "text", lambda: Book.title),
    _extra("subtitle", "Subtitle", "Book subtitle", "text", _text_col(Book.subtitle)),
    _extra("summary", "Summary", "Blurb / summary", "text", _text_col(Book.summary)),
    _extra("barcode", "Barcode", "ISBN-13 / EAN", "text", lambda: Book.barcode),
    _extra("isbn10", "ISBN-10", "ISBN-10", "text", lambda: Book.isbn10),
    _extra("edition", "Edition", "Edition text", "text", _text_col(Book.edition)),
    _extra(
        "series_index",
        "Series index",
        "Position in the series",
        "number",
        lambda: Book.series_index,
    ),
    _extra("live_price", "Live price", "Latest market price", "number", lambda: Book.live_price),
    _extra(
        "metadata_source",
        "Metadata source",
        "Provider the data came from",
        "text",
        _text_col(Book.metadata_source),
    ),
    _extra(
        "lent_to",
        "Lent to",
        "Who borrowed the book",
        "text",
        _text_col(Book.lent_to),
        owner_only=True,
    ),
)


def _index[T: (Measure, Dimension, Field)](items: tuple[T, ...]) -> dict[str, T]:
    registry = {item.key: item for item in items}
    assert len(registry) == len(items), "duplicate catalog key"
    return registry


MEASURES: dict[str, Measure] = _index(_MEASURE_LIST)
DIMENSIONS: dict[str, Dimension] = _index(_DIMENSION_LIST)
FIELDS: dict[str, Field] = {**_index(_FIELD_LIST), **DIMENSIONS}
TEMPORAL_DIMENSIONS: tuple[str, ...] = tuple(k for k, d in DIMENSIONS.items() if d.is_temporal)
