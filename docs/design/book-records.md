# Reading log, loans, quotes and review (design contract)

Four additions to a book, agreed 2026-12-05. This file is the contract between backend and frontend while they are
built; once both are in, its content moves into ARCHITECTURE.md (sections 3, 5, 10) and EXPORT_FORMAT.md.

## What the owner gets

- **Reading log**: every read of a book, not just one start and finish date. Re-reads, a read abandoned on page 120,
  "I read this in 2015 too". While reading, the current page gives a progress bar.
- **Lending with dates**: who has the book, since when, until when (optional), and who had it before. "Lent to Anna
  4 months ago", overdue loans, a collection filter "on loan".
- **Quotes**: passages from the book with a page, apart from the private notes.
- **Review**: what the owner thought of the book, public like the rating; `notes` stay private and practical.

## Data model (backend)

New enum `ReadingOutcome`: `reading` | `read` | `abandoned` (pg enum `reading_outcome`).

`books` gains:

| Column | Type | Notes |
|---|---|---|
| `review` | text null | Public (like `rating`). Not in the search vector (neither are `notes`). |
| `current_page` | int null, 0-100000 | Reading position of the open read. Cleared whenever no read is open. Public. |

New tables (all `ON DELETE CASCADE` from `books`, uuid ids, `created_at`/`updated_at`):

- `readings`: `book_id`, `started_on date null`, `finished_on date null`, `outcome reading_outcome`, `note text null`.
  At most one open read (`outcome = reading`) per book (partial unique index). An open read has no `finished_on`.
- `loans`: `book_id`, `borrower text` (1-200), `lent_on date null`, `due_on date null`, `returned_on date null`,
  `note text null`. At most one open loan (`returned_on is null`) per book (partial unique index).
- `quotes`: `book_id`, `text` (1-5000), `page text null` (<= 20 chars: "42", "xii", "42-43"), `note text null`.

Dates: `finished_on >= started_on`, `due_on >= lent_on`, `returned_on >= lent_on` when both are set, else 422
`invalid_dates`.

### The book's own fields mirror the log

`read_status`, `started_date`, `read_date` and `lent_to` stay on `books`, so filters, analytics, the CSV/Goodreads
import, MCP and the form keep working. They are kept in step by the service, never by hand:

- **reading order**: the open read last (it is the current one); the others by `coalesce(started_on, finished_on,
  created_at::date)` (an undated read sits where it was entered), then `created_at`. **Latest read** = the last.
- After any change to a book's readings: `read_status` = latest read's `outcome`, or `unread` when there is none;
  `started_date` / `read_date` = latest read's `started_on` / `finished_on` (both null while `unread`, as before);
  `current_page` cleared unless a read is open.
- `lent_to` = the open loan's `borrower`, else null.

Writing the old fields still works (the book form, `PATCH /books/{id}`, `set_reading_status`, imports, bulk edit) and
becomes a change to the log. With S = the resulting `read_status`:

- `unread`: the open read, if any, is deleted (it was started by mistake). Finished reads stay: a book can be back on
  the to-read pile with its history. This is the only way to have `unread` with readings.
- `reading`: an open read gets `started_on` if given; otherwise a new open read is created (`started_on` as given,
  may be null).
- `read` / `abandoned`: an open read is closed with that outcome (`finished_on`, `started_on` as given). Else, if the
  status does not change and a latest read exists, its dates are edited (the form's date fields). Else a new read
  is created with the given dates.
- `current_page` is stored only when S is `reading`.
- `lent_to`: a name with no open loan creates one (`lent_on` today); a different name with an open loan renames its
  borrower (a typo fix); null closes the open loan (`returned_on` today).

## API

Owner = cookie or token, as everywhere. Visitors: see "Privacy".

`GET /books/{id}` (`BookOut`) gains:

```
review: string | null
current_page: int | null
readings: Reading[]   // oldest first (the order above)
loans: Loan[]         // oldest first by lent_on (nulls first), then created_at; [] for visitors
quotes: Quote[]       // page order is not reliable, so oldest first by created_at
```

`BookSummary` (lists) gains `current_page: int | null`. `BookCreate` / `BookUpdate` gain `review`, `current_page`.

```
Reading { id, book_id, started_on: date|null, finished_on: date|null, outcome: "reading"|"read"|"abandoned",
          note: string|null, created_at, updated_at }
Loan    { id, book_id, borrower: string, lent_on: date|null, due_on: date|null, returned_on: date|null,
          note: string|null, created_at, updated_at }
Quote   { id, book_id, text: string, page: string|null, note: string|null, created_at, updated_at }
```

Routes (every write is owner-only: 401 for visitors; every body `extra="forbid"`):

| Route | Body | Answer |
|---|---|---|
| `POST /books/{id}/readings` | `{started_on?, finished_on?, outcome? = "read", note?}` | 201 `Reading`. 409 `reading_open` when `outcome=reading` and one is open; 422 `invalid_dates`, or `open_read_finished` when `outcome=reading` has `finished_on`. |
| `PATCH /books/{id}/readings/{rid}` | any subset | `Reading`. Same rules. |
| `DELETE /books/{id}/readings/{rid}` | | 204 |
| `POST /books/{id}/loans` | `{borrower, lent_on? = today, due_on?, note?}` | 201 `Loan`. 409 `already_lent` (details `{loan_id}`) when one is open. |
| `PATCH /books/{id}/loans/{lid}` | any subset, incl. `returned_on` (set = returned, null = open again; 409 `already_lent` if another is open) | `Loan` |
| `DELETE /books/{id}/loans/{lid}` | | 204 |
| `GET /loans?open=true\|false&limit&offset` | | owner-only. `{items: LoanWithBook[], total}`; open first, overdue (`due_on < today`) first among them, then `lent_on` oldest first; closed ones newest returned first. `LoanWithBook = Loan & {book: {id, title, authors, cover_image_id}}` |
| `POST /books/{id}/quotes` | `{text, page?, note?}` | 201 `Quote` |
| `PATCH /books/{id}/quotes/{qid}` | any subset (`text` not null) | `Quote` |
| `DELETE /books/{id}/quotes/{qid}` | | 204 |
| `GET /quotes?q&book_id&limit&offset` | | public (notes null for visitors). `{items: QuoteWithBook[], total}`, newest first; every word of `q` is in the text, case and accents ignored. |

Unknown book / reading / loan / quote: 404 (`book_not_found`, `reading_not_found`, `loan_not_found`,
`quote_not_found`); a child id of another book is 404 too.

`GET /books` gains the filter `on_loan=true|false` (owner-only: `403 owner_only` for visitors, like `has_file`).

The responses of the child routes are just the child; the client refetches the book (its mirrored fields changed).

## Privacy (ARCHITECTURE section 10)

| Field | Visitor |
|---|---|
| `review`, `current_page`, readings (dates, outcome), quotes (text, page) | shown |
| `Reading.note`, `Quote.note` | null |
| `loans`, `lent_to` | `[]` / null (as `lent_to` today); `GET /loans` 401; `on_loan` filter 403 |

## Export / import (`.codex`, additive within version 1)

`books.jsonl` records gain `review`, `current_page`, `readings[]`, `loans[]`, `quotes[]` (the shapes above without
`book_id`). Import: a new book gets its children as they are; an existing book gets the children whose id it does
not have (like price history: nothing local is overwritten), then its mirrored fields are re-derived. An archive
without `readings` (older writer) builds the log from `read_status` / dates through the rules above; without `loans`
from `lent_to`; dates without a status count as `read` (a finish date) or `reading` (a start date alone). CSV /
Goodreads rows are imported the same way.

## MCP

`book_fields`: `review`, `current_page`. New tools: `add_reading` (a past or current read), `lend_book`
(`borrower`, `lent_on?`, `due_on?`, `note?`), `return_book` (`returned_on?`), `list_loans` (`open?`), `add_quote`,
`search_quotes` (`q?`, `book_id?`). `get_book` shows the log, loans (owner) and quotes. `set_reading_status` keeps its
contract and goes through the rules above.

## Not in this round

Analytics over reading sessions (re-reads per year; the engine keeps reading the mirrored book fields, i.e. the latest
read), quotes in the global search, loan reminders, a quotes page.
