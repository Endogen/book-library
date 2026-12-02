"""Analytics: dashboards table and query-performance indexes.

Revision ID: 0002_dashboards_goals
Revises: 0001

Goals live in ``app_settings`` (key ``analytics.goals``) and need no table.
"""

from collections.abc import Sequence

from alembic import op

revision: str = "0002_dashboards_goals"
down_revision: str | None = "0001"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

DASHBOARDS = """
CREATE TABLE dashboards (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    slug text UNIQUE,
    name text NOT NULL,
    icon text,
    is_default boolean NOT NULL DEFAULT false,
    definition jsonb NOT NULL DEFAULT '{}',
    position integer NOT NULL DEFAULT 0,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
)
"""

INDEXES = (
    "CREATE UNIQUE INDEX uq_dashboards_single_default ON dashboards (is_default) WHERE is_default",
    "CREATE INDEX ix_dashboards_position ON dashboards (position)",
    # analytics: data-version probe, date dimensions, grouping/filter columns
    "CREATE INDEX ix_books_updated_at ON books (updated_at)",
    "CREATE INDEX ix_books_buy_date ON books (buy_date)",
    "CREATE INDEX ix_books_read_date ON books (read_date)",
    "CREATE INDEX ix_books_started_date ON books (started_date)",
    "CREATE INDEX ix_books_series_name ON books (series_name)",
    "CREATE INDEX ix_books_language ON books (language)",
)


def upgrade() -> None:
    op.execute(DASHBOARDS)
    for statement in INDEXES:
        op.execute(statement)


def downgrade() -> None:
    for statement in INDEXES[2:]:
        name = statement.split()[2]
        op.execute(f"DROP INDEX IF EXISTS {name}")
    op.execute("DROP TABLE IF EXISTS dashboards")
