"""Wishlist: books the owner wants but does not own yet.

Revision ID: 0003_wishlist
Revises: 0002_dashboards_goals

A table of its own rather than a status on ``books``, so the collection, analytics, facets,
exports of the collection and the public view stay exactly what the owner has.
"""

from collections.abc import Sequence

from alembic import op

revision: str = "0003_wishlist"
down_revision: str | None = "0002_dashboards_goals"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

PRIORITY = "CREATE TYPE wish_priority AS ENUM ('high', 'medium', 'low')"

WISHLIST = """
CREATE TABLE wishlist_items (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    title text NOT NULL,
    subtitle text,
    authors text[] NOT NULL DEFAULT '{}'::text[],
    barcode text UNIQUE,
    isbn10 text,
    publisher text,
    published_date text,
    language text,
    page_count integer,
    summary text,
    series_name text,
    series_index numeric,
    categories text[] NOT NULL DEFAULT '{}'::text[],
    binding binding,
    cover_image_id uuid REFERENCES images (id) ON DELETE SET NULL,
    metadata_source text,
    priority wish_priority NOT NULL DEFAULT 'medium',
    notes text,
    target_price numeric(12, 2),
    target_currency text,
    list_price numeric(12, 2),
    list_currency text,
    live_price numeric(12, 2),
    live_currency text,
    live_availability availability,
    live_source text,
    live_url text,
    live_checked_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
)
"""


def upgrade() -> None:
    op.execute(PRIORITY)
    op.execute(WISHLIST)
    op.execute("CREATE INDEX ix_wishlist_items_order ON wishlist_items (priority, created_at)")


def downgrade() -> None:
    op.execute("DROP TABLE IF EXISTS wishlist_items")
    op.execute("DROP TYPE IF EXISTS wish_priority")
