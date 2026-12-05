"""Human-written OpenAPI documentation, merged into the generated schema.

Why an overlay and not decorator arguments: the routes belong to many modules, and reading the
whole API's wording in one place keeps it consistent (same verbs, same level of detail) and makes
the gaps testable. An explicit ``summary=`` on a route always wins: the overlay only replaces the
name FastAPI invents from the function (``Get Book``) and fills missing descriptions.

``tests/mcp/test_agent_docs.py`` fails when a route ends up without a real summary, a
description or a tag, so a new route must be documented here or on the route itself.
"""

import re
from typing import Any

PREFIX = "/api/v1"

TAGS: list[dict[str, str]] = [
    {"name": "health", "description": "Liveness and database check (public)."},
    {"name": "auth", "description": "Owner login with a session cookie; first-run password setup."},
    {"name": "tokens", "description": "API tokens for agents and MCP (`Authorization: Bearer`)."},
    {"name": "settings", "description": "Application settings (currency, locale, UI defaults)."},
    {
        "name": "books",
        "description": "The collection: CRUD, covers, digital copies, price history.",
    },
    {
        "name": "book records",
        "description": "A book's reading log, loans (owner only) and quotes.",
    },
    {"name": "images", "description": "Covers and other images, served with long-lived caching."},
    {"name": "files", "description": "Digital copies (epub, pdf, txt ...) of books."},
    {"name": "facets", "description": "Distinct tags, categories, authors, languages, publishers."},
    {"name": "providers", "description": "Metadata / price providers and their configuration."},
    {"name": "lookup", "description": "Barcode and title lookups, adding from candidates, prices."},
    {
        "name": "analytics",
        "description": "Semantic query layer, drill-down, insights, data quality.",
    },
    {"name": "dashboards", "description": "Saved analytics dashboards and their widgets."},
    {"name": "transfer", "description": "Export and import (`.codex` archives, CSV)."},
    {
        "name": "wishlist",
        "description": "Books the owner wants but does not own yet (owner only).",
    },
]

# "METHOD path (without /api/v1)": (summary, description; "" keeps the route's own docstring)
OPERATIONS: dict[str, tuple[str, str]] = {
    "GET /health": (
        "Check service health",
        "Public liveness probe: `200 {status: ok}` when the database answers, `503` otherwise.",
    ),
    "POST /auth/login": (
        "Log in as the owner",
        "Exchange the owner password for a session cookie (`HttpOnly`, `SameSite=Lax`). Failed "
        "attempts are throttled per client IP (`429` with `Retry-After`).",
    ),
    "POST /auth/logout": (
        "Log out",
        "Clears the session cookie and, when called with a valid session, ends EVERY session "
        "issued so far (log out everywhere). Safe to call when logged out.",
    ),
    "GET /auth/me": (
        "Get the current login state",
        "`authenticated` is true for a valid session cookie or API token; `setup_required` is "
        "true until a first password exists.",
    ),
    "POST /auth/setup": (
        "Set the first owner password",
        "First-run only: sets the password when none exists yet and signs in. `403 "
        "setup_forbidden` unless the client is on the server's own machine (or "
        "`BOOKLIB_ALLOW_REMOTE_SETUP=true`); `409` once a password exists.",
    ),
    "POST /auth/change-password": (
        "Change the owner password",
        "Needs the current password. Signs out every other session.",
    ),
    "GET /tokens": (
        "List API tokens",
        "Live (not revoked) tokens with name, creation and last-use time. Never the secret. "
        "Needs a browser session: an API token gets `403 session_required`.",
    ),
    "POST /tokens": (
        "Create an API token",
        "Returns the plaintext token ONCE; only a hash is stored. Use it as "
        "`Authorization: Bearer <token>` for the REST API and the MCP server at `/mcp`. Needs a "
        "browser session: an API token gets `403 session_required`.",
    ),
    "DELETE /tokens/{token_id}": (
        "Revoke an API token",
        "The token stops working immediately and cannot be restored. Needs a browser session.",
    ),
    "GET /settings": ("Get application settings", ""),
    "PUT /settings": ("Update application settings", ""),
    "GET /books": ("List and search books", ""),
    "POST /books": (
        "Create a book",
        "Only `title` is required. A `barcode` already in the collection is refused with `409 "
        "barcode_exists` and the existing book's id in `details.book_id`.",
    ),
    "GET /books/ids": ("List every matching book id", ""),
    "POST /books/bulk/tags": ("Add or remove tags on many books", ""),
    "POST /books/bulk/delete": ("Delete many books", ""),
    "GET /books/by-barcode/{barcode}": ("Find a book by barcode", ""),
    "GET /books/{book_id}": ("Get one book", "The full record of one book, `404` when unknown."),
    "PATCH /books/{book_id}": (
        "Update a book",
        "Partial update: send only the fields to change; `null` clears a nullable field.",
    ),
    "DELETE /books/{book_id}": (
        "Delete a book",
        "Deletes the book with its digital copies and price history. Cannot be undone.",
    ),
    "POST /books/{book_id}/cover": (
        "Upload a cover image",
        "Multipart upload of a JPEG/PNG/WebP/GIF; replaces the current cover.",
    ),
    "POST /books/{book_id}/cover-from-url": ("Set the cover from a URL", ""),
    "GET /books/{book_id}/files": (
        "List digital copies of a book",
        "Metadata of every attached file. Owner only (`401` for visitors).",
    ),
    "POST /books/{book_id}/files": ("Attach a digital copy", ""),
    "POST /images": ("Upload an image", ""),
    "GET /images/{image_id}": ("Serve an image", ""),
    "GET /files/{file_id}": ("Download a digital copy", "Owner only (`401` for visitors)."),
    "DELETE /files/{file_id}": ("Delete a digital copy", "Removes the file; the book stays."),
    "GET /files/{file_id}/text": (
        "Read the text of a digital copy",
        "Owner only (`401` for visitors).",
    ),
    "GET /facets": ("List facet values with counts", ""),
    "GET /providers": ("List metadata providers", ""),
    "PUT /providers/{key}": (
        "Configure a provider",
        "Enable or disable a provider and store its credentials (`config`). Secret values are "
        "write-only: they are never returned by `GET /providers`.",
    ),
    "POST /providers/{key}/test": ("Test a provider connection", ""),
    "GET /lookup/barcode/{code}": ("Look up a barcode at the providers", ""),
    "GET /lookup/text": ("Look up a book by title and author", ""),
    "POST /lookup/candidate/import": ("Create a book from a lookup candidate", ""),
    "POST /books/{book_id}/live/refresh": ("Refresh the live price of a book", ""),
    "GET /analytics/catalog": ("Describe the analytics query language", ""),
    "POST /analytics/query": ("Run an analytics query", ""),
    "POST /analytics/books": ("List the books behind a filter", ""),
    "GET /analytics/insights": ("Get generated insights", ""),
    "GET /analytics/health": ("Get the data-quality report", ""),
    "GET /analytics/goals": ("Get yearly goals and progress", ""),
    "PUT /analytics/goals": ("Set yearly goals", ""),
    "GET /dashboards": ("List dashboards", ""),
    "POST /dashboards": ("Create a dashboard", ""),
    "PUT /dashboards/order": ("Reorder dashboards", ""),
    "POST /dashboards/restore-defaults": ("Restore the built-in dashboards", ""),
    "GET /dashboards/{dashboard_id}": (
        "Get one dashboard",
        "A dashboard with its widgets and their analytics queries.",
    ),
    "PUT /dashboards/{dashboard_id}": ("Replace a dashboard", ""),
    "DELETE /dashboards/{dashboard_id}": (
        "Delete a dashboard",
        "Built-in dashboards can be re-created with `POST /dashboards/restore-defaults`.",
    ),
    "POST /export": ("Export the collection or a selection", ""),
    "GET /export": ("Export the collection (GET form)", ""),
    "POST /import": ("Import a .codex archive", ""),
    "POST /import/csv": ("Import books from CSV", ""),
    "GET /import/csv/template": ("Download the CSV import template", ""),
    "GET /wishlist": ("List the wishlist", ""),
    "POST /wishlist": ("Add a book to the wishlist", ""),
    "GET /wishlist/matches": ("Find owned or wished copies of a book", ""),
    "GET /wishlist/{item_id}": ("Get one wishlist item", "One wished book, `404` when unknown."),
    "PATCH /wishlist/{item_id}": (
        "Update a wishlist item",
        "Change any subset of fields (priority, target price, notes, metadata); `null` clears "
        "a field, `title` and `priority` cannot be cleared.",
    ),
    "DELETE /wishlist/{item_id}": (
        "Remove a book from the wishlist",
        "Deletes the item only; its cover image stays until the orphan-image cleanup.",
    ),
    "POST /wishlist/{item_id}/acquire": ("Mark a wished book as bought", ""),
    "POST /wishlist/{item_id}/live/refresh": ("Refresh the live price of a wished book", ""),
    "POST /books/{book_id}/readings": ("Log a read of a book", ""),
    "PATCH /books/{book_id}/readings/{reading_id}": (
        "Edit a read",
        "Change any subset of dates, outcome and note; the book's reading fields follow its "
        "latest read. Same `409` / `422` rules as logging one.",
    ),
    "DELETE /books/{book_id}/readings/{reading_id}": (
        "Delete a read",
        "Removes one read from the log; the book's reading fields then follow the new latest read.",
    ),
    "POST /books/{book_id}/loans": ("Lend a book", ""),
    "PATCH /books/{book_id}/loans/{loan_id}": ("Edit a loan or mark it returned", ""),
    "DELETE /books/{book_id}/loans/{loan_id}": (
        "Delete a loan",
        "Removes a loan from the book's history (a mistake); `lent_to` follows the open loan.",
    ),
    "POST /books/{book_id}/quotes": (
        "Keep a quote from a book",
        "A passage with an optional page (free text: `42`, `xii`) and a private note.",
    ),
    "PATCH /books/{book_id}/quotes/{quote_id}": (
        "Edit a quote",
        "Change the text, page or note; the text cannot be cleared.",
    ),
    "DELETE /books/{book_id}/quotes/{quote_id}": (
        "Delete a quote",
        "Removes one kept quote from the book.",
    ),
    "GET /loans": ("List loans across the library", ""),
    "GET /quotes": ("Search kept quotes", ""),
}

LOOKUP_EXAMPLE = {
    "title": "Crime and Punishment",
    "authors": ["Fyodor Dostoyevsky"],
    "barcode": "9780140449136",
    "provider": "openlibrary",
}

# Request-body examples of the routes people copy from.
BODY_EXAMPLES: dict[str, dict[str, dict[str, Any]]] = {
    "POST /auth/login": {"owner": {"summary": "Log in", "value": {"password": "my password"}}},
    "POST /tokens": {
        "agent": {"summary": "A token for Claude", "value": {"name": "Claude Desktop"}}
    },
    "POST /books": {
        "minimal": {"summary": "Just a title", "value": {"title": "Dune"}},
        "full": {
            "summary": "A catalogued book",
            "value": {
                "title": "Dune",
                "authors": ["Frank Herbert"],
                "barcode": "9780441172719",
                "page_count": 612,
                "tags": ["scifi"],
                "read_status": "unread",
                "location": "Shelf 3",
            },
        },
    },
    "PATCH /books/{book_id}": {
        "status": {
            "summary": "Mark as read and rate",
            "value": {"read_status": "read", "read_date": "2026-11-30", "rating": 4.5},
        }
    },
    "POST /lookup/candidate/import": {
        "from_lookup": {
            "summary": "A candidate as returned by the lookup routes, plus your own fields",
            "value": {"candidate": LOOKUP_EXAMPLE, "extra": {"tags": ["to-read"]}},
        }
    },
    "POST /analytics/query": {
        "per_category": {
            "summary": "Books and average rating per category",
            "value": {"measures": ["books", "avg_rating"], "dimensions": ["category"]},
        },
        "pages_per_month": {
            "summary": "Pages read per month this year",
            "value": {
                "measures": ["pages_read"],
                "dimensions": ["finished_at"],
                "time_grain": "month",
                "date_range": "ytd",
            },
        },
    },
    "POST /analytics/books": {
        "unrated_read": {
            "summary": "Read books without a rating",
            "value": {
                "filter": {
                    "op": "and",
                    "children": [
                        {"field": "read_status", "op": "eq", "value": "read"},
                        {"field": "rating", "op": "is_null"},
                    ],
                },
                "limit": 25,
            },
        }
    },
    "PUT /analytics/goals": {
        "goals": {
            "summary": "Read 30 books and spend at most 400 this year",
            "value": {"reading_target": 30, "buying_budget": 400},
        }
    },
    "PUT /providers/{key}": {
        "enable": {
            "summary": "Enable ISBNdb with its key",
            "value": {"enabled": True, "config": {"api_key": "<your key>"}},
        }
    },
    "POST /books/bulk/tags": {
        "add": {
            "summary": "Tag two books 'to-lend'",
            "value": {
                "ids": [
                    "3f2b8c1e-5d4a-4b7e-9c11-0a1b2c3d4e5f",
                    "7a9d0c2b-1e3f-4a5b-8c6d-9e0f1a2b3c4d",
                ],
                "add": ["to-lend"],
            },
        }
    },
    "POST /export": {
        "selection": {
            "summary": "Two books, with covers but without digital copies",
            "value": {
                "ids": ["3f2b8c1e-5d4a-4b7e-9c11-0a1b2c3d4e5f"],
                "include_files": False,
                "include_images": True,
            },
        }
    },
}

PARAMETER_EXAMPLES: dict[str, dict[str, Any]] = {
    "GET /lookup/barcode/{code}": {"code": "9780140449136"},
    "GET /books/by-barcode/{barcode}": {"barcode": "9780140449136"},
    "GET /lookup/text": {"title": "Crime and Punishment", "author": "Dostoevsky"},
}


def function_title(method: str, path: str, operation: dict[str, Any]) -> str:
    """The summary FastAPI invents when a route has none (derived from the function name)."""
    slug = re.sub(r"\W", "_", path)
    name = operation["operationId"].removesuffix(f"_{method.lower()}").removesuffix(slug)
    return name.replace("_", " ").title()


def _document(key: str, method: str, path: str, operation: dict[str, Any]) -> None:
    summary, description = OPERATIONS.get(key, ("", ""))
    if summary and operation.get("summary") == function_title(method, path, operation):
        operation["summary"] = summary
    if description and len(operation.get("description", "").strip()) < 25:
        operation["description"] = description
    body = operation.get("requestBody", {}).get("content", {}).get("application/json")
    if body is not None and key in BODY_EXAMPLES:
        body["examples"] = BODY_EXAMPLES[key]
    for parameter in operation.get("parameters", []):
        example = PARAMETER_EXAMPLES.get(key, {}).get(parameter["name"])
        if example is not None:
            parameter["example"] = example


def apply(spec: dict[str, Any]) -> dict[str, Any]:
    """Merge the overlay into a generated OpenAPI document (in place) and return it."""
    for path, operations in spec.get("paths", {}).items():
        if not path.startswith(PREFIX):
            continue
        short = path.removeprefix(PREFIX)
        for method, operation in operations.items():
            _document(f"{method.upper()} {short}", method, path, operation)
    spec["tags"] = TAGS
    return spec
