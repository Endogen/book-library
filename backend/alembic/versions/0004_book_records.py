"""Reading log, loans, quotes and review per book.

Revision ID: 0004_book_records
Revises: 0003_wishlist

``books.read_status`` / ``started_date`` / ``read_date`` and ``books.lent_to`` stay: they mirror
the latest read and the open loan, so filters, analytics and imports keep working. Existing
books get their log from those fields: one read for a started or finished book, one open loan
for a lent book (since unknown).
"""

from collections.abc import Sequence

from alembic import op

revision: str = "0004_book_records"
down_revision: str | None = "0003_wishlist"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

OUTCOME = "CREATE TYPE reading_outcome AS ENUM ('reading', 'read', 'abandoned')"

READINGS = """
CREATE TABLE readings (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    book_id uuid NOT NULL REFERENCES books (id) ON DELETE CASCADE,
    started_on date,
    finished_on date,
    outcome reading_outcome NOT NULL,
    note text,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
)
"""

LOANS = """
CREATE TABLE loans (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    book_id uuid NOT NULL REFERENCES books (id) ON DELETE CASCADE,
    borrower text NOT NULL,
    lent_on date,
    due_on date,
    returned_on date,
    note text,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
)
"""

QUOTES = """
CREATE TABLE quotes (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    book_id uuid NOT NULL REFERENCES books (id) ON DELETE CASCADE,
    text text NOT NULL,
    page text,
    note text,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
)
"""

BACKFILL_READINGS = """
INSERT INTO readings (book_id, started_on, finished_on, outcome, created_at, updated_at)
SELECT id, started_date, CASE WHEN read_status = 'reading' THEN NULL ELSE read_date END,
       read_status::text::reading_outcome, updated_at, updated_at
FROM books WHERE read_status <> 'unread'
"""

BACKFILL_LOANS = """
INSERT INTO loans (book_id, borrower, created_at, updated_at)
SELECT id, lent_to, updated_at, updated_at FROM books WHERE coalesce(trim(lent_to), '') <> ''
"""


def upgrade() -> None:
    op.execute("ALTER TABLE books ADD COLUMN review text, ADD COLUMN current_page integer")
    op.execute(OUTCOME)
    op.execute(READINGS)
    op.execute(LOANS)
    op.execute(QUOTES)
    op.execute("CREATE INDEX ix_readings_book ON readings (book_id)")
    op.execute(
        "CREATE UNIQUE INDEX ux_readings_open ON readings (book_id) WHERE outcome = 'reading'"
    )
    op.execute("CREATE INDEX ix_loans_book ON loans (book_id)")
    op.execute("CREATE UNIQUE INDEX ux_loans_open ON loans (book_id) WHERE returned_on IS NULL")
    op.execute("CREATE INDEX ix_quotes_book ON quotes (book_id)")
    op.execute(BACKFILL_READINGS)
    op.execute(BACKFILL_LOANS)


def downgrade() -> None:
    op.execute("DROP TABLE IF EXISTS quotes")
    op.execute("DROP TABLE IF EXISTS loans")
    op.execute("DROP TABLE IF EXISTS readings")
    op.execute("DROP TYPE IF EXISTS reading_outcome")
    op.execute("ALTER TABLE books DROP COLUMN IF EXISTS review, DROP COLUMN IF EXISTS current_page")
