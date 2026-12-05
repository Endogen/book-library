# Codex MCP server

Codex exposes your library to AI agents through the [Model Context Protocol](https://modelcontextprotocol.io).
An agent can search the collection, catalogue books from ISBNs, tag and tidy them, keep the owner's
wishlist, and answer questions with the analytics engine, using the same services as the web app
(no second code path).

- **HTTP**: `http://<host>:8000/mcp` (streamable HTTP, stateless; also reachable as `/mcp` through the web app's proxy)
- **stdio**: `python -m booklib.mcp_stdio` (a local process started by the client)
- **Map for agents**: `GET /llms.txt` (tools, REST routes, auth, query language), REST docs at `/api/docs`

## 1. Create an API token

1. Open the Codex web app, **Settings -> API & MCP**.
2. Create a token (give it the name of the client, e.g. "Claude Desktop"). It starts with `cdx_` and is shown **once**.
3. Send it as `Authorization: Bearer cdx_...`. Revoke it in the same place; a revoked token stops working immediately. Tokens are managed with a browser session only: an API token cannot list, create or revoke tokens (`403 session_required`).

The same page shows ready-made connection snippets. Without the web app you can create one over REST:

```bash
curl -c jar -X POST localhost:8000/api/v1/auth/login -H 'content-type: application/json' -d '{"password":"..."}'
curl -b jar -X POST localhost:8000/api/v1/tokens -H 'content-type: application/json' -d '{"name":"my agent"}'
```

## 2. Connect a client

### Claude Code

```bash
claude mcp add --transport http codex http://localhost:8000/mcp \
  --header "Authorization: Bearer cdx_YOUR_TOKEN"
```

### Claude Desktop

Claude Desktop starts local servers itself, so use stdio (no token needed: whoever can start the
process already owns the database). `claude_desktop_config.json`:

```json
{
  "mcpServers": {
    "codex": {
      "command": "uv",
      "args": ["run", "--directory", "C:/path/to/book-library/backend", "python", "-m", "booklib.mcp_stdio"],
      "env": { "BOOKLIB_DATABASE_URL": "postgresql://codex:change-me@127.0.0.1:5432/codex" }
    }
  }
}
```

For a Codex server on another machine, add it as a remote connector with the URL
`https://your-host/mcp` and the header `Authorization: Bearer cdx_...`. Plans or builds that only
accept stdio can bridge with `npx mcp-remote https://your-host/mcp --header "Authorization: Bearer cdx_..."`.

### Cursor

`~/.cursor/mcp.json` (or the project's `.cursor/mcp.json`):

```json
{
  "mcpServers": {
    "codex": {
      "url": "http://localhost:8000/mcp",
      "headers": { "Authorization": "Bearer cdx_YOUR_TOKEN" }
    }
  }
}
```

### Any other client

Point it at `http://<host>:8000/mcp` (streamable HTTP) with the bearer header. Raw JSON-RPC works
without a handshake because the server is stateless:

```bash
curl -s http://localhost:8000/mcp \
  -H 'Authorization: Bearer cdx_YOUR_TOKEN' \
  -H 'Content-Type: application/json' -H 'Accept: application/json, text/event-stream' \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"collection_overview","arguments":{}}}'
```

Python (official SDK):

```python
import httpx
from mcp import Client
from mcp.client.streamable_http import streamable_http_client

http = httpx.AsyncClient(headers={"Authorization": "Bearer cdx_YOUR_TOKEN"})
async with Client(streamable_http_client("http://localhost:8000/mcp", http_client=http)) as client:
    result = await client.call_tool("search_books", {"query": "Pratchett", "read_status": "unread"})
    print(result.structured_content["items"])
```

## 3. Authentication and guards

| Situation | Result |
| --- | --- |
| No token, `BOOKLIB_MCP_REQUIRE_TOKEN=true` (default) | HTTP 401, JSON-RPC error -32001: "create an API token in Settings -> API & MCP" |
| Unknown or revoked token | HTTP 401, -32001 "token was not accepted"; never downgraded to anonymous |
| No token, `BOOKLIB_MCP_REQUIRE_TOKEN=false` | free read-only tools work (search, overview, analytics, facets ...) |
| Anonymous call of a tool that writes, deletes, exports, spends provider quota or reads the wishlist | JSON-RPC error -32001 naming the tool |
| No token, `BOOKLIB_MCP_REQUIRE_TOKEN=false`, tool reads private data | the anonymous caller is a **visitor**: see the table below |
| More than `BOOKLIB_MCP_RATE_LIMIT_PER_MIN` messages per token and minute (default 600, 0 = unlimited) | JSON-RPC error -32002 with `retry_after_s` |
| 20 rejected tokens per minute from one IP | HTTP 429 with `Retry-After` |
| Request body larger than `BOOKLIB_MCP_MAX_REQUEST_KB` (default 2048) | HTTP 413 |

Every tool call is logged on the `booklib.mcp` logger as `mcp.tool name=... token=<token id> duration_ms=... ok=...`.
The token itself, arguments and book content are never logged.

### Anonymous callers are visitors

With `BOOKLIB_MCP_REQUIRE_TOKEN=false` an anonymous caller sees the collection like a visitor of the website: the owner's private data is withheld. A token holder (and the stdio user) is the owner and sees everything.

| Tool / resource | Anonymous caller |
| --- | --- |
| `search_books`, `get_book`, `codex://book/{id}` | `buy_price`, `buy_date`, `bought_at`, `notes`, `lent_to`, `location` are absent, no files, `has_file` is false. `condition`, `buy_currency`, live prices and price history stay |
| `search_books` with `has_file`, `price_min`, `price_max`, `sort=price`, or a `filter` on an owner-only field | tool error `owner_only` (the message names the fields) |
| `analytics_query` using `spent`, `avg_price`, `value_delta`, `value_delta_pct`, `files`, `books_with_files`, the dimensions `location`, `shop`, `price`, `bought_at`, `has_file`, the field `lent_to`, or `date_field=bought_at` | tool error `owner_only` |
| `analytics_catalog` | lists only what the caller may use |
| `collection_overview` | without `money_spent`, `value_change`, `books_with_digital_copies` |
| `get_insights`, `get_data_quality_report`, `get_goals` | without spend / value-since-purchase / digital-copy insights, without the purchase-price check, without the buying goals |
| `codex://collection/summary`, `codex://catalog/analytics` | always the public view (static resources cannot tell who asks) |
| every wishlist tool (`list_wishlist` included) | JSON-RPC error -32001: the wishlist is owner-only as a whole, like `GET /api/v1/wishlist` (401) |

A message that arrives without an HTTP request is treated as anonymous (it fails closed); only the stdio entry point declares its caller local.

The REST lookups (`GET /api/v1/lookup/barcode/*`, `GET /api/v1/lookup/text`) are owner-only as well
(cookie or bearer token), because they spend provider quota. Provider list and status stay public.

| Variable | Default | Meaning |
| --- | --- | --- |
| `BOOKLIB_MCP_REQUIRE_TOKEN` | `true` | `false` lets anonymous clients use free read-only tools |
| `BOOKLIB_MCP_RATE_LIMIT_PER_MIN` | `600` | per-token message budget per minute |
| `BOOKLIB_MCP_MAX_REQUEST_KB` | `2048` | largest accepted request body |
| `BOOKLIB_PUBLIC_URL` | unset | origin used in export links (default: the request's own origin) |
| `BOOKLIB_EXPORT_LINK_TTL_S` | `600` | lifetime of `export_collection` download links |
| `BOOKLIB_MCP_TOKEN` | unset | stdio only: checked at start, so a typo fails loudly |

## 4. Tools

Replies start with a one-line summary followed by compact JSON (also available as `structuredContent`).
Fields that are empty are omitted (for example `next_offset` is absent on the last page).
Errors are plain sentences saying what was wrong and which tool to call next.
**Needs token** means the tool is refused for anonymous callers even in open mode.
32 tools:

| Tool | What it does | Access |
| --- | --- | --- |
| `collection_overview` | Totals, reading split, top authors/categories/tags, quality score; call it first | read |
| `search_books` | Filter and free-text search with pagination; `filter` accepts analytics filter trees | read |
| `get_book` | Full record by `book_id` or `barcode` (optionally files, price history) | read |
| `list_facets` | Tags, categories, authors, languages, publishers with counts (exact spellings) | read |
| `analytics_query` | Aggregates: counts, sums, averages, time series, comparisons; errors list valid keys and examples | read |
| `analytics_catalog` | Every measure, dimension, filter field and operator | read |
| `get_insights` | Ranked plain-language observations, each with a drill-down filter | read |
| `get_data_quality_report` | Missing/inconsistent data with counts, examples and listing filters | read |
| `find_duplicates` | Same title+author, near-identical barcodes, author spelling variants | read |
| `get_goals` | Yearly reading/buying goals with progress and projection | read |
| `list_providers` | Metadata providers, enabled/default/missing configuration (never secrets) | read |
| `lookup_barcode` | What the providers say about a barcode, without adding (`provider="all"` compares) | read, needs token |
| `lookup_text` | Ranked candidates by title/author when there is no barcode | read, needs token |
| `export_collection` | Signed 10-minute download link for a `.codex` archive, **single use** and bound to the token that asked for it (revoking the token kills it); optionally inline base64 up to 1 MiB | read, needs token |
| `add_book_by_barcode` | Lookup + create in one call; never guesses: duplicate / ambiguous / not_found come back with next steps | write |
| `batch_add_books_by_barcode` | Up to 50 codes, one result each, partial failure never stops the rest | write |
| `add_book_from_candidate` | Create from a candidate returned by a lookup (cover downloaded) | write |
| `add_book` | Create from fields you know (only `title` required; optional `cover_url`; physical size as `height_mm`, `width_mm`, `thickness_mm`) | write |
| `update_book` | Partial update; `clear_fields` empties fields (also single sizes such as `thickness_mm`; the other two sizes are kept) | write, destructive |
| `delete_book` | Deletes only with `confirm=true`; otherwise previews what would go | write, destructive |
| `add_tags` / `remove_tags` | Bulk tag edits on one or many books, per-book results; case-insensitive, one transaction, the same service as `POST /api/v1/books/bulk/tags` | write |
| `set_categories` | Replace the category list of one or many books | write, destructive |
| `set_reading_status` | unread/reading/read/abandoned: opens and closes reads in the book's reading log; `unread` keeps finished reads | write |
| `add_reading` | Log one read (a past one, one given up, or one going on now); the book's status follows its latest read | write, needs token |
| `lend_book` / `return_book` | Lend a book (borrower, `lent_on` today by default, optional `due_on`) / mark it back; `already_lent` while it is out | write, needs token |
| `list_loans` | Who has which book: open first, overdue first | read, needs token |
| `add_quote` / `search_quotes` | Keep a passage (with page) / find quotes, every word of `q` in the text; notes only for the owner | write, needs token / read |
| `rate_book` | Personal rating 0-5, `null` removes | write |
| `refresh_live_price` | Ask price providers for a book's current price | write |
| `import_books_from_csv_text` | Goodreads/generic CSV; `dry_run=true` by default | write, destructive |
| `list_wishlist` | Books the owner wants but does not own, most wanted first; `owned_book_id` marks items owned meanwhile | read, needs token |
| `add_to_wishlist` | Wish for a book (only `title` required; metadata, `priority` high/medium/low, `target_price`/`target_currency`, `list_price`, `notes`, `cover_url`); an owned barcode is refused (`already_owned`, book id), a wished one too (`already_wished`, item id) | write, needs token |
| `update_wishlist_item` | Partial update of a wish; `clear_fields` empties fields (not `title`/`priority`) | write, destructive, needs token |
| `remove_from_wishlist` | Removes a wish only with `confirm=true`; otherwise previews | write, destructive, needs token |
| `mark_wishlist_item_bought` | Bought it: the wish becomes a book (details, cover, live quote as first price point) plus `buy_price`/`buy_currency`/`buy_date`/`bought_at`, and leaves the wishlist; returns `book_id`. A barcode the collection got meanwhile is refused (`barcode_exists`, the wish is kept) | write, needs token |

Cataloguing policy (`add_book_by_barcode`, batch): the barcode is checked against the collection before
any provider is asked; a book is created only when exactly one provider answered or several agree on the
title. Anything else returns the candidates (`ambiguous`), `not_found`, `invalid` or `error` together with
`how_to_continue`, so an agent never invents a book.

## 5. Resources and prompts

| Resource | Content |
| --- | --- |
| `codex://collection/summary` | the same document as `collection_overview` |
| `codex://book/{id}` | one book, every field |
| `codex://catalog/analytics` | measures, dimensions, filter fields for `analytics_query` |
| `codex://providers` | enabled providers, default, missing configuration |

| Prompt | Workflow |
| --- | --- |
| `catalogue_new_books` (`source`) | collect ISBNs, batch-add, resolve ambiguous / missing ones, report |
| `reading_recommendations` (`count`, `mood`) | recommend unread books from the collection with evidence |
| `collection_audit` | walk through the data-quality report and fix problems with consent |
| `valuation_report` (`currency`) | cost vs live value, drivers, caveats |
| `draft_review` (`book`) | draft the owner's review from their own rating, reads, notes and quotes; asks when there is too little, keeps private details out, saves with `update_book` only after a yes |
| `fill_missing_summaries` (`count`) | books with no summary, filled from the providers (or the assistant's knowledge when it is sure of the exact book), shown as a batch and saved only after a yes |

## 6. Example transcripts

Real output of the server (Open Library lookup, trimmed).

**Catalogue a book**

```text
> add_book_by_barcode {"barcode": "9780140449136", "tags": ["classic"], "read_status": "unread"}
Added 'Crime and punishment' by Фёдор Достоевский
{"barcode":"9780140449136","status":"added","book_id":"b7c4c550-...","title":"Crime and punishment"}

> add_book_by_barcode {"barcode": "9780140449136"}
Already in the collection as 'Crime and punishment'; nothing added
{"status":"duplicate","book_id":"b7c4c550-...","how_to_continue":"Use get_book / update_book with this book_id if the record needs changes."}
```

**Ask a question**

```text
> analytics_query {"measures": ["books","pages"], "dimensions": ["category"], "limit": 3}
3 rows (truncated: raise limit or filter); totals: books=1, pages=671
{"columns":[...],"rows":[{"category":"Fiction","books":1,"pages":671},...],"totals":{"books":1,"pages":671}}

> analytics_query {"measures": ["bookz"]}
Error executing tool analytics_query: Invalid analytics query (measures.0: unknown measure 'bookz'; did you mean 'books'? valid measures: ...).
Example 1 - books per category with average rating:
  {"measures": ["books", "avg_rating"], "dimensions": ["category"]} ...
```

**Delete safely**

```text
> delete_book {"book_id": "b7c4c550-..."}
NOT deleted yet: this would permanently delete 'Crime and punishment' by Фёдор Достоевский and 0 digital file(s). Call again with confirm=true to proceed.

> delete_book {"book_id": "b7c4c550-...", "confirm": true}
Deleted 'Crime and punishment' by Фёдор Достоевский
```

**A session an agent can run on its own** (tested in `backend/tests/mcp/test_agent_simulation.py`)

1. `collection_overview` -> 0 books.
2. `batch_add_books_by_barcode {"barcodes": [3 ISBNs + 1 typo], "read_status": "unread"}` -> `{"added": 3, "invalid": 1}`.
3. `add_tags {"book_ids": [...], "tags": ["to-read"]}` -> `changed: 3`.
4. `analytics_query {"measures": ["books","pages"], "dimensions": ["read_status"], "book_filters": {"tag": ["to-read"]}}`.
5. `list_facets {"kinds": ["authors"]}` for the exact author spelling, then `search_books {"author": "...", "read_status": "unread"}`.

## 7. Running it

- **HTTP** is part of the normal backend (`cd backend && uv run booklib`, or docker compose); nothing extra to start.
  Behind a reverse proxy forward `/mcp` and `/llms.txt` unbuffered and set `BOOKLIB_PUBLIC_URL`.
  `create_app` assembles all of it: the REST routes (including `GET /api/v1/export/download`, the
  route behind `export_collection` links), `/llms.txt` with the documented OpenAPI schema, and the
  MCP server at `/mcp`. The REST and MCP packages never import each other.
- **stdio** needs only `BOOKLIB_DATABASE_URL`; run the backend (or `alembic upgrade head`) once so the schema exists.
  stdout is reserved for the protocol, logs go to stderr.
- The HTTP transport is stateless (every request stands alone), so it works with several workers and
  load balancers; the rate limiter keeps one window per worker, and so does the record of used export links
  (with several workers a link could be used once per worker).

## 8. Troubleshooting

| Symptom | Likely cause |
| --- | --- |
| 401 "needs an API token" | the `Authorization` header is missing or a proxy dropped it (`/mcp` and `/mcp/` both work) |
| 401 "token was not accepted" | typo, or the token was revoked: create a new one |
| `-32001` on `add_book` in open mode | anonymous access is read-only: send the token |
| `-32001` on `list_wishlist` in open mode | the wishlist is owner-only: send the token |
| `ambiguous` result | providers returned different titles: show the candidates to the user, then `add_book_from_candidate` |
| `error` result with every provider failing | upstream outage or missing keys: `list_providers`, retry later, or `add_book` manually |
| Export link says expired, already used or revoked | a link lives `BOOKLIB_EXPORT_LINK_TTL_S` seconds, works once and dies with its token: call `export_collection` again |
