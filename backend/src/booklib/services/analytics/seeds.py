"""The built-in dashboards, as plain data (validated like any user dashboard)."""

from typing import Any

Layout = tuple[int, int, int, int]  # x, y, w, h on the 12-column grid
Spec = dict[str, Any]


def _query(measures: list[str], dimensions: list[str] | None = None, **extra: Any) -> Spec:
    return {"measures": measures, "dimensions": dimensions or [], **extra}


def _where(field: str, op: str, value: Any = None) -> Spec:
    return {"op": "and", "children": [{"field": field, "op": op, "value": value}]}


def _widget(kind: str, wid: str, title: str, at: Layout, query: Spec | None, **extra: Any) -> Spec:
    x, y, w, h = at
    widget: Spec = {"id": wid, "type": kind, "title": title, "layout": dict(x=x, y=y, w=w, h=h)}
    if query is not None:
        widget["query"] = query
    return {**widget, **extra}


def _kpi(wid: str, title: str, at: Layout, measure: str, **extra: Any) -> Spec:
    viz = {"sparkline": extra.pop("spark")} if "spark" in extra else {}
    return _widget("kpi", wid, title, at, _query([measure], **extra), viz=viz)


def _spark(dimension: str, grain: str = "month") -> Spec:
    return {"dimension": dimension, "time_grain": grain}


def _top(dimension: str, measure: str, limit: int, **extra: Any) -> Spec:
    return _query(
        [measure], [dimension], sort=[{"by": measure, "dir": "desc"}], limit=limit, **extra
    )


def _insights(wid: str, at: Layout, limit: int, kinds: list[str] | None = None) -> Spec:
    viz: Spec = {"limit": limit, **({"kinds": kinds} if kinds else {})}
    return _widget("insight", wid, "Insights", at, None, viz=viz)


def _year(measure: str, dimension: str, **extra: Any) -> Spec:
    """Monthly series of the last 12 months, compared with the year before."""
    return _query(
        [measure],
        [dimension],
        date_range="last_12m",
        compare="previous_year",
        time_grain="month",
        **extra,
    )


def _dashboard(slug: str, name: str, icon: str, widgets: list[Spec], default: bool = False) -> Spec:
    return {"slug": slug, "name": name, "icon": icon, "is_default": default, "widgets": widgets}


def overview() -> Spec:
    return _dashboard(
        "overview",
        "Overview",
        "layout-dashboard",
        default=True,
        widgets=[
            _kpi(
                "total-books",
                "Books in the library",
                (0, 0, 3, 3),
                "books",
                spark=_spark("added_at"),
            ),
            _kpi(
                "added-30d",
                "Added in the last 30 days",
                (3, 0, 3, 3),
                "books",
                date_range="last_30d",
                compare="previous_period",
                spark=_spark("added_at", "week"),
            ),
            _kpi("value", "Collection value", (6, 0, 3, 3), "live_value"),
            _kpi("avg-rating", "Average rating", (9, 0, 3, 3), "avg_rating"),
            _widget(
                "area",
                "books-per-month",
                "Books added per month",
                (0, 3, 8, 6),
                _year("books", "added_at", date_field="added_at"),
            ),
            _widget(
                "donut",
                "status",
                "Reading status",
                (8, 3, 4, 6),
                _query(["books"], ["read_status"]),
            ),
            _widget(
                "bar",
                "top-categories",
                "Top categories",
                (0, 9, 4, 6),
                _top("category", "books", 8),
            ),
            _widget(
                "bar",
                "top-authors",
                "Most-collected authors",
                (4, 9, 4, 6),
                _top("author", "books", 8),
            ),
            _widget("pie", "languages", "Languages", (8, 9, 4, 6), _top("language", "books", 6)),
            _widget(
                "histogram", "pages", "Page counts", (0, 15, 6, 6), _query(["books"], ["pages"])
            ),
            _widget(
                "column",
                "decades",
                "Books by publication decade",
                (6, 15, 6, 6),
                _query(["books"], ["published_decade"]),
            ),
            _insights("insights", (0, 21, 12, 8), 6),
        ],
    )


def reading() -> Spec:
    finished = {"date_field": "finished_at", "date_range": "last_12m"}
    return _dashboard(
        "reading",
        "Reading",
        "book-open",
        widgets=[
            _kpi(
                "books-read",
                "Books read (12 months)",
                (0, 0, 3, 3),
                "books_read",
                compare="previous_period",
                spark=_spark("finished_at"),
                **finished,
            ),
            _kpi(
                "pages-read",
                "Pages read (12 months)",
                (3, 0, 3, 3),
                "pages_read",
                compare="previous_period",
                spark=_spark("finished_at"),
                **finished,
            ),
            _kpi("completion", "Completion rate", (6, 0, 3, 3), "completion_rate"),
            _kpi(
                "days-to-finish",
                "Days to finish a book",
                (9, 0, 3, 3),
                "avg_days_to_finish",
                compare="previous_period",
                **finished,
            ),
            _widget(
                "line",
                "finished-per-month",
                "Books finished per month",
                (0, 3, 8, 6),
                _year("books_read", "finished_at", date_field="finished_at"),
            ),
            _widget(
                "donut",
                "status",
                "Reading status",
                (8, 3, 4, 6),
                _query(["books"], ["read_status"]),
            ),
            _widget(
                "area",
                "pages-per-month",
                "Pages read per month",
                (0, 9, 6, 6),
                _query(["pages_read"], ["finished_at"], **finished, time_grain="month"),
            ),
            _widget(
                "heatmap",
                "finish-days",
                "When you finish books",
                (6, 9, 6, 6),
                _query(["books_read"], ["finished_weekday", "finished_month"]),
            ),
            _widget(
                "histogram",
                "ratings",
                "Rating distribution",
                (0, 15, 4, 6),
                _query(["books"], ["rating"]),
            ),
            _widget(
                "leaderboard",
                "most-read",
                "Most-read authors",
                (4, 15, 4, 6),
                _top("author", "books_read", 10),
            ),
            _widget(
                "bar",
                "backlog",
                "Unread backlog by category",
                (8, 15, 4, 6),
                _top("category", "unread_books", 8),
            ),
            _widget(
                "scatter",
                "length-vs-rating",
                "Categories: length vs rating",
                (0, 21, 8, 6),
                _query(
                    ["avg_pages", "avg_rating", "books"],
                    ["category"],
                    sort=[{"by": "books", "dir": "desc"}],
                    limit=15,
                ),
            ),
            _insights("insights", (8, 21, 4, 6), 4, ["reading", "streak", "rating"]),
        ],
    )


def collecting() -> Spec:
    bought = {"date_field": "bought_at"}
    return _dashboard(
        "collecting",
        "Collecting & Value",
        "gem",
        widgets=[
            _kpi(
                "spent",
                "Spent (12 months)",
                (0, 0, 3, 3),
                "spent",
                compare="previous_year",
                date_range="last_12m",
                spark=_spark("bought_at"),
                **bought,
            ),
            _kpi("value", "Collection value", (3, 0, 3, 3), "live_value"),
            _kpi("value-delta", "Value vs. purchase price", (6, 0, 3, 3), "value_delta_pct"),
            _kpi("avg-price", "Average price paid", (9, 0, 3, 3), "avg_price"),
            _widget(
                "area",
                "spend-per-month",
                "Spend per month",
                (0, 3, 8, 6),
                _year("spent", "bought_at", **bought),
            ),
            _widget("donut", "rarity", "Rarity", (8, 3, 4, 6), _query(["books"], ["rarity"])),
            _widget(
                "bar",
                "spend-by-shop",
                "Spend by shop",
                (0, 9, 4, 6),
                _top("shop", "spent", 8, filter=_where("shop", "not_null")),
            ),
            _widget(
                "column",
                "spend-by-binding",
                "Spend by binding",
                (4, 9, 4, 6),
                _query(["spent"], ["binding"]),
            ),
            _widget(
                "treemap",
                "value-by-category",
                "Value by category",
                (8, 9, 4, 6),
                _top("category", "live_value", 12),
            ),
            _widget(
                "histogram",
                "price",
                "Price distribution",
                (0, 15, 6, 6),
                _query(["books"], ["price"]),
            ),
            _widget(
                "leaderboard",
                "valuable-authors",
                "Most valuable authors",
                (6, 15, 6, 6),
                _query(
                    ["live_value", "books"],
                    ["author"],
                    sort=[{"by": "live_value", "dir": "desc"}],
                    limit=10,
                ),
            ),
            _kpi("signed", "Signed copies", (0, 21, 4, 3), "signed"),
            _kpi("first-editions", "First editions", (4, 21, 4, 3), "first_editions"),
            _kpi("rare", "Rare books", (8, 21, 4, 3), "rare_books"),
            _widget(
                "table",
                "by-condition",
                "By condition",
                (0, 24, 12, 6),
                _query(["books", "spent", "live_value", "value_delta"], ["condition"]),
            ),
        ],
    )


def authors() -> Spec:
    has_series = _where("series", "not_null")
    return _dashboard(
        "authors",
        "Authors & Series",
        "users",
        widgets=[
            _kpi("authors", "Authors", (0, 0, 3, 3), "authors_distinct"),
            _kpi("series", "Series", (3, 0, 3, 3), "series_distinct"),
            _kpi("publishers", "Publishers", (6, 0, 3, 3), "publishers_distinct"),
            _kpi("languages", "Languages", (9, 0, 3, 3), "languages_distinct"),
            _widget(
                "bar",
                "top-authors",
                "Most-collected authors",
                (0, 3, 6, 7),
                _top("author", "books", 15),
            ),
            _widget(
                "treemap",
                "pages-by-author",
                "Pages by author",
                (6, 3, 6, 7),
                _top("author", "pages", 20),
            ),
            _widget(
                "leaderboard",
                "biggest-series",
                "Biggest series",
                (0, 10, 4, 6),
                _top("series", "books", 10, filter=has_series),
            ),
            _widget(
                "table",
                "series-table",
                "Series at a glance",
                (4, 10, 8, 6),
                _query(
                    ["books", "avg_rating", "pages"],
                    ["series"],
                    filter=has_series,
                    sort=[{"by": "books", "dir": "desc"}],
                    limit=25,
                ),
            ),
            _widget(
                "bar",
                "publishers-top",
                "Top publishers",
                (0, 16, 4, 6),
                _top("publisher", "books", 10, filter=_where("publisher", "not_null")),
            ),
            _widget(
                "column",
                "decade-language",
                "Decades by language",
                (4, 16, 8, 6),
                _query(["books"], ["published_decade", "language"]),
                viz={"stacked": True},
            ),
            _widget(
                "scatter",
                "authors-rating",
                "Authors: books vs rating",
                (0, 22, 6, 6),
                _query(
                    ["books", "avg_rating", "pages"],
                    ["author"],
                    sort=[{"by": "books", "dir": "desc"}],
                    limit=25,
                ),
            ),
            _widget(
                "radar",
                "category-profile",
                "Category profile",
                (6, 22, 6, 6),
                _query(
                    ["books", "books_read"],
                    ["category"],
                    sort=[{"by": "books", "dir": "desc"}],
                    limit=8,
                ),
            ),
            _widget(
                "pivot",
                "author-category",
                "Authors by category",
                (0, 28, 12, 8),
                _query(["books"], ["author", "category"], limit=120),
            ),
        ],
    )


def health() -> Spec:
    def missing(wid: str, title: str, at: Layout, field: str, op: str, value: Any = None) -> Spec:
        return _kpi(wid, title, at, "books", filter=_where(field, op, value))

    return _dashboard(
        "health",
        "Library Health",
        "heart-pulse",
        widgets=[
            missing("no-cover", "Without a cover", (0, 0, 3, 3), "has_cover", "eq", False),
            missing("no-barcode", "Without a barcode", (3, 0, 3, 3), "has_barcode", "eq", False),
            missing("no-pages", "Without a page count", (6, 0, 3, 3), "pages", "is_null"),
            missing("no-category", "Without a category", (9, 0, 3, 3), "category", "is_null"),
            missing("no-summary", "Without a summary", (0, 3, 4, 3), "summary", "is_null"),
            missing("no-price", "Without a purchase price", (4, 3, 4, 3), "price", "is_null"),
            _kpi("files", "Digital copies", (8, 3, 4, 3), "files"),
            _widget(
                "donut",
                "cover-coverage",
                "Cover coverage",
                (0, 6, 4, 6),
                _query(["books"], ["has_cover"]),
            ),
            _widget(
                "donut",
                "barcode-coverage",
                "Barcode coverage",
                (4, 6, 4, 6),
                _query(["books"], ["has_barcode"]),
            ),
            _widget(
                "donut",
                "digital-coverage",
                "Digital copies",
                (8, 6, 4, 6),
                _query(["books"], ["has_file"]),
            ),
            _widget(
                "column",
                "cover-by-binding",
                "Cover coverage by binding",
                (0, 12, 6, 6),
                _query(["books"], ["binding", "has_cover"]),
                viz={"stacked": True},
            ),
            _widget(
                "bar",
                "no-pages-by-language",
                "Missing page counts by language",
                (6, 12, 6, 6),
                _top("language", "books", 8, filter=_where("pages", "is_null")),
            ),
            _insights("health-insights", (0, 18, 12, 6), 5, ["health"]),
            _widget(
                "text",
                "about",
                "About the health score",
                (0, 24, 12, 3),
                None,
                viz={
                    "markdown": "Open **Health** in the Analytics menu for the full "
                    "data-quality report: every check has a one-click list of "
                    "the books to fix."
                },
            ),
        ],
    )


def builtin_dashboards() -> list[Spec]:
    return [overview(), reading(), collecting(), authors(), health()]
