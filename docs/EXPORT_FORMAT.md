# The `.codex` library archive (format version 1)

One file holds a whole collection (with the owner's wishlist) or a selection of books, including covers and
digital copies. It is a
plain ZIP container, so it can be inspected with any unzip tool and diffs cleanly (`books.jsonl` is
byte-identical for identical data). Source of truth in code: `backend/src/booklib/exporting/format.py`.

- Produced by `POST /api/v1/export`, `GET /api/v1/export?ids=a,b`, `python -m booklib.transfer export`.
- Consumed by `POST /api/v1/import`, `python -m booklib.transfer import`.
- Download name: `codex-export-<YYYY-MM-DD>.codex`, media type `application/zip`.
- **Whole-collection and selection exports have the identical layout.** The only differences: `scope` in the
  manifest, and `wishlist.jsonl` and the three settings documents exist only in a whole-collection export
  (a selection's `counts.wishlist` is 0).

## Layout

```
manifest.json            always, written last (it lists the hash of everything before it)
books.jsonl              always; one book per line, UTF-8, "\n" terminated
wishlist.jsonl           whole-collection export only (also when empty); one wished book per line, like books.jsonl
images/<sha256>.<ext>    one entry per distinct cover/spine image of a book or cover of a wish (jpg, png, webp, gif)
files/<book_id>/<name>   one entry per digital copy
provider_settings.json   whole-collection export only; never contains secrets
settings.json            whole-collection export only; public UI settings
dashboards.json          whole-collection export only, and only when the dashboards table exists
```

Entry order is deterministic: `books.jsonl`, `wishlist.jsonl`, `files/*` (book order), `images/*` (sorted by hash),
settings documents, `manifest.json`. All entries carry the fixed timestamp 1980-01-01 so the whole archive is
reproducible apart from `exported_at`.

Compression: `books.jsonl`, `wishlist.jsonl` and the JSON documents are deflated; images and `pdf`, `epub`, `cbz` copies are
stored (already compressed); every other digital copy is deflated.

## `manifest.json`

| Field | Type | Notes |
|---|---|---|
| `format` | string | Always `"codex-library"`. Anything else is rejected. |
| `version` | integer | **Major** version, currently `1`. A string `"1.3"` is read as major 1. Unknown major -> HTTP 422 `unsupported_format_version`. Additive changes never bump it: readers ignore unknown archive entries, unknown manifest fields and unknown record fields, so the wishlist (`wishlist.jsonl`, `counts.wishlist`) was added within version 1. An older reader imports such an archive without its wishlist; a newer reader imports an older archive with no wishlist. |
| `exported_at` | string | ISO 8601 UTC timestamp, second precision. |
| `generator` | string | e.g. `codex-backend/0.1.0`. Informational. |
| `scope` | `"all"` \| `"selection"` | |
| `counts` | object | `{books, images, files, wishlist}` as written (`images` counts book and wish images together). `wishlist` is absent in archives written before the wishlist existed and reads as 0. |
| `include_files` | bool | `false`: no `files/*` entries and every book has `files: []`. |
| `include_images` | bool | `false`: no `images/*` entries and `cover_image`/`spine_image` are null (books and wishes). |
| `entries` | object | `{ "<entry name>": {"sha256": "<hex>", "size": <bytes>} }` for every entry except `manifest.json` itself. The ZIP directory additionally carries a CRC-32 per entry. |

## `books.jsonl` record

One JSON object per line. Readers ignore unknown fields (forward compatibility); writers emit all fields below
(null when empty). Types follow ARCHITECTURE.md section 3; validation is the same as the book editor's
(`BookCreate`) and strict about JSON types (`"12"` is not a page count).

| Field | Type | Notes |
|---|---|---|
| `id` | uuid | Preserved on import unless it collides with a different book. |
| `title` | string | Required, 1-500 chars. |
| `subtitle`, `publisher`, `edition`, `series_name`, `location`, `lent_to`, `bought_at`, `buy_currency`... | string \| null | `buy_currency`, `live_currency`: ISO 4217 upper case. |
| `authors`, `tags`, `categories` | string[] | Trimmed, de-duplicated, order kept. |
| `barcode` | string \| null | EAN-13; ISBN-10/UPC are normalised on import. |
| `isbn10` | string \| null | |
| `published_date` | string \| null | `YYYY`, `YYYY-MM` or `YYYY-MM-DD`. |
| `language` | string \| null | ISO 639-1, lower case. |
| `page_count` | int \| null | 0-100000. |
| `summary`, `notes`, `review` | string \| null | |
| `current_page` | int \| null | 0-100000; only while `read_status` is `reading`. |
| `series_index` | number \| null | |
| `binding` | enum \| null | `hardcover paperback ebook audiobook other` |
| `rarity` | enum \| null | `common uncommon rare very_rare legendary` |
| `rating` | number \| null | 0-5, one decimal. |
| `cover_image`, `spine_image` | string \| null | Reference `images/<sha256>` (no extension); the bytes are the entry `images/<sha256>.<ext>`. |
| `spine_color` | string \| null | `#rrggbb`. |
| `dimensions` | object \| null | `{height_mm, width_mm, thickness_mm}`: cover height, cover width and spine thickness in **millimetres**; each a number above 0 and at most 1000, or null when unknown (independent of each other). The whole field is null when nothing is known. Archives written before dimensions existed simply lack the key and import with `dimensions: null`; a value outside the range rejects that line. |
| `condition` | enum \| null | `mint near_mint very_good good fair poor` |
| `buy_price` | number \| null | |
| `buy_date`, `started_date`, `read_date` | date \| null | `YYYY-MM-DD` |
| `is_signed`, `is_first_edition` | bool | |
| `read_status` | enum | `unread reading read abandoned` |
| `live_price`, `live_currency`, `live_availability`, `live_source`, `live_url`, `live_checked_at` | | The live block (latest quote). `live_availability`: `in_stock out_of_stock unknown preorder used_only`. |
| `metadata_source` | string \| null | |
| `created_at`, `updated_at` | datetime | ISO 8601 with offset. Preserved on import. |
| `price_history` | object[] | **All** points, oldest first (see below). |
| `files` | object[] | Digital copies (see below). |
| `readings` | object[] | The reading log, in the book page's order (see below). `read_status`, `started_date`, `read_date` mirror the latest read. |
| `loans` | object[] | Every loan (see below); `lent_to` names the open one. |
| `quotes` | object[] | Kept passages, oldest first (see below). |

`price_history[]`: `{id, price, currency, availability, source, checked_at}`.

`readings[]`: `{id, started_on, finished_on, outcome, note, created_at, updated_at}`, `outcome` one of `reading read
abandoned` (at most one `reading`). `loans[]`: `{id, borrower, lent_on, due_on, returned_on, note, created_at, updated_at}`
(at most one with `returned_on` null). `quotes[]`: `{id, text, page, note, created_at, updated_at}`. Dates `YYYY-MM-DD`.
On import a new book gets them as they are; an existing book gets the entries whose `id` it does not have yet
(nothing local is overwritten), then its mirrored fields follow its log. A second open read or loan is left out with a
warning. Archives written before these fields existed lack `readings` / `loans`: the log is then built from
`read_status` / dates (one read; dates without a status count as `read` with a finish date, else `reading`) and
`lent_to` (one open loan, since unknown), like the migration did. CSV rows are imported the same way.

`files[]`: `{id, filename, kind, mime, size_bytes, sha256, path, created_at}` where `path` is the archive entry
(`files/<book_id>/<filename>`; when one book has two files with the same name the later gets
`<stem>-<first 8 hex of sha256><ext>`), `kind` is `epub pdf txt md html cbz other`, and `sha256` is the hash
of the entry's content. Text of TXT/MD copies is not stored again; it is re-derived on import.

### Example

`manifest.json`
```json
{
  "format": "codex-library",
  "version": 1,
  "exported_at": "2026-12-02T17:18:06Z",
  "generator": "codex-backend/0.1.0",
  "scope": "all",
  "counts": {"books": 1, "images": 1, "files": 1},
  "include_files": true,
  "include_images": true,
  "entries": {
    "books.jsonl": {"sha256": "5d0c...e1", "size": 1432},
    "files/6f1c2b0e-3d0a-4c58-9a57-0b4a3f1f2f11/dune.epub": {"sha256": "9b7a...42", "size": 48211},
    "images/3a9f...c0.jpg": {"sha256": "3a9f...c0", "size": 20871}
  }
}
```

One line of `books.jsonl` (wrapped here for reading; in the file it is a single line)
```json
{"title":"Dune","subtitle":null,"authors":["Frank Herbert"],"barcode":"9780441172719","isbn10":"0441172717",
 "publisher":"Ace","published_date":"1965","language":"en","page_count":612,"summary":null,"series_name":null,
 "series_index":null,"edition":null,"binding":"paperback","rarity":"uncommon","rating":4.0,
 "spine_color":"#8a6d3b","dimensions":null,"tags":["scifi"],"categories":["Fiction"],"condition":null,
 "buy_price":20.0,"buy_currency":"EUR","buy_date":null,"bought_at":null,"is_signed":false,
 "is_first_edition":true,"read_status":"reading","started_date":null,"read_date":null,"location":null,
 "lent_to":null,"notes":null,"metadata_source":null,"id":"6f1c2b0e-3d0a-4c58-9a57-0b4a3f1f2f11",
 "cover_image":"images/3a9f...c0","spine_image":null,"live_price":18.99,"live_currency":"EUR",
 "live_availability":"used_only","live_source":"abebooks","live_url":"https://example.org/dune",
 "live_checked_at":"2026-11-30T09:00:00Z","created_at":"2026-01-05T12:00:00Z","updated_at":"2026-11-30T09:00:00Z",
 "price_history":[{"id":"0b1e...","price":20.0,"currency":"EUR","availability":"in_stock","source":"abebooks",
 "checked_at":"2026-11-02T09:00:00Z"}],
 "files":[{"id":"7c2d...","filename":"dune.epub","kind":"epub","mime":"application/epub+zip","size_bytes":48211,
 "sha256":"9b7a...42","path":"files/6f1c2b0e-3d0a-4c58-9a57-0b4a3f1f2f11/dune.epub","created_at":"2026-01-05T12:05:00Z"}]}
```

Ordering: books by `(created_at, id)`, price points by `(checked_at, id)`, files by `(filename, sha256, id)`.

## `wishlist.jsonl` record (whole-collection export)

Books the owner wants but does not own yet (a separate table, never part of the collection), one JSON object
per line, every stored field. Same conventions as `books.jsonl`: readers ignore unknown fields, writers emit all
fields below (null when empty), validation is the wishlist editor's (`WishCreate` without `cover_url`) and strict
about JSON types. Ordering: `(created_at, id)`.

| Field | Type | Notes |
|---|---|---|
| `id` | uuid | Preserved on import unless it collides with a different wish. |
| `title` | string | Required, 1-500 chars. |
| `subtitle`, `publisher`, `series_name`, `metadata_source` | string \| null | |
| `authors`, `categories` | string[] | Trimmed, de-duplicated, order kept. |
| `barcode` | string \| null | EAN-13 (ISBN-10/UPC normalised on import); unique on the wishlist. |
| `isbn10` | string \| null | |
| `published_date` | string \| null | `YYYY`, `YYYY-MM` or `YYYY-MM-DD`. |
| `language` | string \| null | ISO 639-1, lower case. |
| `page_count` | int \| null | 0-100000. |
| `summary`, `notes` | string \| null | `notes`: why it is wanted (private, like everything on the wishlist). |
| `series_index` | number \| null | |
| `binding` | enum \| null | `hardcover paperback ebook audiobook other` |
| `cover_image` | string \| null | Reference `images/<sha256>`, exactly like a book's cover. |
| `priority` | enum | `high medium low` (absent reads as `medium`). |
| `target_price`, `list_price` | number \| null | The most the owner would pay; the publisher / shop list price. |
| `target_currency`, `list_currency` | string \| null | ISO 4217, upper case. |
| `live_price`, `live_currency`, `live_availability`, `live_source`, `live_url`, `live_checked_at` | | The latest live quote (a wish keeps no price history). |
| `created_at`, `updated_at` | datetime | ISO 8601 with offset. Preserved on import. |

```json
{"title":"Children of Dune","subtitle":null,"authors":["Frank Herbert"],"barcode":"9780441172719",
 "isbn10":"0441172717","publisher":"Ace","published_date":null,"language":null,"page_count":444,"summary":null,
 "series_name":"Dune","series_index":3.0,"categories":["Fiction"],"binding":"hardcover","metadata_source":null,
 "priority":"high","notes":"the first edition","target_price":30.0,"target_currency":"EUR","list_price":45.5,
 "list_currency":"EUR","id":"0c7f...","cover_image":"images/5be1...","live_price":28.5,"live_currency":"EUR",
 "live_availability":"in_stock","live_source":"abebooks","live_url":"https://example.org/children",
 "live_checked_at":"2026-12-04T10:00:00Z","created_at":"2026-11-01T08:00:00Z","updated_at":"2026-12-04T10:00:00Z"}
```

## Settings documents (whole-collection export)

- `provider_settings.json`: `[{key, enabled, is_default, priority, config}]`. `config` contains only fields the
  provider declares as non-secret (API keys, tokens, partner tags marked `secret` are never written; configs of
  unregistered providers are dropped).
- `settings.json`: `{ "ui.columns": [...], "ui.default_view": "...", "currency": "...", "locale": "..." }`
  (only keys that are set; never the password hash or session secret).
- `dashboards.json`: every column of every row of the `dashboards` table as JSON objects (written only if the table exists).

They are restored only with `include_settings=true` (CLI `--include-settings`): strategy `skip` inserts
what is missing, `update` overwrites provider flags/priority/non-secret config (existing secrets stay), public
settings, and dashboards whose `updated_at` is older.

## Import semantics

**Validation.** The archive is checked before any record is read: valid ZIP; no encrypted, duplicate or unsafe
entry names (absolute, `..`, `.`, empty segments, backslashes, drive letters, NUL: zip-slip) ; each entry within
`BOOKLIB_MAX_UPLOAD_MB`; total expanded size within 8x that; at most 200 000 entries; no entry above 1 MiB that
is compressed more than 200:1 (zip bomb); `manifest.json` valid and `version` supported; `books.jsonl` hash equals the
manifest. Failures are HTTP 422 with code `invalid_archive`, `unsupported_format_version` or
`archive_integrity_error` (upload above the limit: 413 `payload_too_large`). `wishlist.jsonl`, when present, is
checked against the manifest the same way. Nothing is written. With
`include_settings`, `provider_settings.json`, `settings.json` and `dashboards.json` are parsed in this same step, before the
first book: one that is not valid JSON or is too large fails the whole import with 422 `invalid_archive`. A valid
document of the wrong shape (or a row the settings screen would refuse) is ignored, not an error. A `dashboards.json` row is
checked like `POST /dashboards` checks its body (known widget types and catalog keys, no unknown keys, valid grid) and
skipped when it fails, so a restored dashboard can never break `GET /dashboards`; each skipped row is listed in `errors`
(line 0, "dashboards.json: dashboard N ('name') not restored: ..."), so `--strict` notices it.

**Records.** `books.jsonl` is streamed line by line (lines over 4 MiB are rejected). A bad line (invalid JSON,
wrong type, out-of-range value, unknown enum...) is reported as `errors: [{line, message}]` and skipped; the rest
continues. A missing/corrupt/hash-mismatching image or digital copy imports the book without that asset and adds
`warnings: [{line, message}]`.

**Matching** (first hit wins): preserved `id` (unless that id belongs to a book with a *different barcode*: then the
record is imported with a fresh id and reported as a conflict); else `barcode`; else exact normalised
`title` + first author (case, accents and whitespace ignored). Images are deduplicated by sha256, digital copies
per book by sha256, price points by `(checked_at, source, price, currency, availability)`. Ids of price points
and files are preserved unless another row already uses them.

**Strategies**
- `skip` (default): existing books are untouched; differences are listed in `conflicts`.
- `update`: for an existing book, empty incoming values never overwrite (null, blank, `[]`, `false`, `unread`);
  a field that is empty locally is filled; when both have a different value the record with the newer
  `updated_at` wins; the live block is taken as a unit by `live_checked_at`; missing price points and files are
  added; `updated_at` becomes the newer of both. A barcode already owned by another book is not moved (conflict).

**Wishlist.** `wishlist.jsonl` is restored after all books of the same archive, with the books' rules: matching by
preserved `id` (unless it belongs to a wish with a different barcode: new id, conflict), else `barcode`, else
normalised `title` + first author, among the wishes; strategies `skip` (differences listed in `conflicts`) and
`update` (the merge rules above; `priority` has no empty value; the cover and the live block like a book's).
A wish whose barcode is **owned** (in the library before the import, or one of the archive's books) is not restored:
it counts as skipped and adds a warning, not an error. Bad lines are `errors`. Wish messages in `errors` and
`warnings` start with `wishlist.jsonl: ` and their `line` is the line of `wishlist.jsonl`. Dry runs take the same
decisions and report them (counts, warnings), but wishes are not listed in `items_preview`. CSV imports and
archives without `wishlist.jsonl` leave the wishlist alone.

**Idempotent.** Importing the same file twice changes nothing the second time (`imported: 0, updated: 0`).
Each book (row, price points, files) is written in one savepoint; the transaction is committed per batch
of 50 books (large files count extra). A crash loses at most the open batch and a re-run completes the job.
`dry_run=true` takes exactly the same decisions, writes nothing and returns `items_preview` (first 500 records).

## Result shape (`POST /import`, `POST /import/csv`)

```json
{"imported": 0, "skipped": 0, "updated": 0,
 "conflicts": [{"title": "...", "reason": "...", "existing_id": "uuid|null"}],
 "errors":    [{"line": 12, "message": "rating: Input should be less than or equal to 5"}],
 "warnings":  [{"line": 3, "message": "cover image images/ab.. not imported: it is missing from the archive"}],
 "dry_run": false, "items_preview": null, "settings_imported": null,
 "wishlist": {"imported": 0, "updated": 0, "skipped": 0}}
```
`items_preview` (dry runs): `[{line, title, authors, barcode, action: "import"|"update"|"skip"}]`.
`settings_imported`: `{provider_settings, settings, dashboards}` counts when `include_settings` was set.
`wishlist`: `{imported, updated, skipped}` when the archive carries `wishlist.jsonl`, else null (CSV, selections,
older archives). The book counts above never include wishes.

## CSV import (other sources)

`POST /import/csv` (multipart `file`, `dry_run`, `strategy`, `source=auto|goodreads|generic`, optional `mapping`
JSON `{"csv header": "book field"}`), template at `GET /import/csv/template`. Same pipeline, dedupe and result as
above; line numbers are CSV line numbers. Delimiter (`,` `;` tab) and encoding (UTF-8/BOM, else Windows-1252) are
detected. Generic headers are matched case/`_`/`-` insensitively against aliases (English and some German):
`title, authors (split on ; | & or newline), isbn/isbn13/ean/barcode, publisher, year/published (also month-name dates),
pages (`312`, `1,024` and `312.0` all read as whole numbers), rating (0 = unrated, decimal comma ok), tags/shelves, categories/genre, status/shelf (read, reading,
unread, to-read, abandoned, dnf...), date started, date read, notes, language, series, series number (the first number: `Vol. 3` is 3, `1 of 3` is 1), binding/format,
price (+ currency symbol; `1,234.50` and `1.234,50` are grouped thousands, `12,50` a decimal comma; a negative price or
one with more than two decimals is dropped with a warning), purchase date, shop, condition, location, summary, date added`, plus the physical size as
`height`, `width`, `thickness` (alias `depth`, `spine`; a bare number is millimetres, or write the unit: `19,8 cm`,
`5.1 in`) and/or one `dimensions`/`size` cell such as `24 x 16 x 3.2 cm` (height x width x thickness, the unit is
required; the separate columns win). Unknown status/dates/ISBNs
are dropped with a warning. **Goodreads** (detected by `Book Id` + `Exclusive Shelf` + `My Rating`): ISBNs written as
`="978..."` are unwrapped; `Exclusive Shelf` -> `read_status` (a custom exclusive shelf becomes a tag);
`Bookshelves` -> tags (minus `read`, `currently-reading`, `to-read`); `My Rating` 0 -> unrated; `Additional Authors`
(comma separated) are appended to authors; `Year Published` falls back to `Original Publication Year`;
`Title (Series, #3)` is split into title + series; `Date Added` -> `created_at`; `My Review` (HTML) and `Private
Notes` -> notes.

Adding a source: add an `Adapter` to `exporting/sources/adapters.py` (fixed column names, optional `prepare` row
clean-up, optional `finish` tweak) and list it in `ADAPTERS`.

## Command line

```
uv run python -m booklib.transfer export out.codex [--ids ID ...] [--no-files] [--no-images]
uv run python -m booklib.transfer import in.codex [--dry-run] [--strategy skip|update] [--include-settings] [--strict]
uv run python -m booklib.transfer import-csv books.csv [--dry-run] [--strategy ...] [--source auto|goodreads|generic] [--mapping JSON]
```
Uses `BOOKLIB_DATABASE_URL`. Prints the manifest (export) or the result (import) as JSON. Exit code 0 ok, 1 with
`--strict` when records were rejected, 2 on failure. The export is written atomically (`.part` then rename), so
`cron` can run it safely: `0 3 * * * cd /app/backend && uv run python -m booklib.transfer export /backups/codex-$(date +\%F).codex`.
