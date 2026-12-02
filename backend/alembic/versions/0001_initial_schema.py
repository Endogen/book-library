"""Initial schema: books, images, files, price history, settings, tokens.

Revision ID: 0001
Revises:
"""

from collections.abc import Sequence

from alembic import op

revision: str = "0001"
down_revision: str | None = None
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

ENUMS = {
    "binding": ("hardcover", "paperback", "ebook", "audiobook", "other"),
    "rarity": ("common", "uncommon", "rare", "very_rare", "legendary"),
    "condition": ("mint", "near_mint", "very_good", "good", "fair", "poor"),
    "read_status": ("unread", "reading", "read", "abandoned"),
    "availability": ("in_stock", "out_of_stock", "unknown", "preorder", "used_only"),
    "file_kind": ("epub", "pdf", "txt", "md", "html", "cbz", "other"),
}

SEARCH_VECTOR = """
    setweight(to_tsvector('simple', coalesce(title, '')), 'A')
    || setweight(to_tsvector('simple', coalesce(subtitle, '')), 'B')
    || setweight(to_tsvector('simple', booklib_array_join(authors)), 'A')
    || setweight(to_tsvector('simple', booklib_array_join(tags)), 'B')
    || setweight(to_tsvector('simple', booklib_array_join(categories)), 'B')
    || setweight(to_tsvector('simple', coalesce(summary, '')), 'C')
"""

BOOKS = f"""
CREATE TABLE books (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    title text NOT NULL,
    subtitle text,
    authors text[] NOT NULL DEFAULT '{{}}',
    barcode text UNIQUE CHECK (barcode ~ '^[0-9]{{8,14}}$'),
    isbn10 text,
    publisher text,
    published_date text CHECK (published_date ~ '^[0-9]{{4}}(-[0-9]{{2}}(-[0-9]{{2}})?)?$'),
    published_year integer GENERATED ALWAYS AS (
        CASE WHEN published_date ~ '^[0-9]{{4}}' THEN substr(published_date, 1, 4)::int END
    ) STORED,
    language text,
    page_count integer CHECK (page_count >= 0),
    summary text,
    series_name text,
    series_index numeric,
    edition text,
    binding binding,
    rarity rarity,
    rating numeric(2,1) CHECK (rating BETWEEN 0 AND 5),
    cover_image_id uuid REFERENCES images(id) ON DELETE SET NULL,
    spine_image_id uuid REFERENCES images(id) ON DELETE SET NULL,
    spine_color text CHECK (spine_color ~ '^#[0-9a-fA-F]{{6}}$'),
    dimensions jsonb,
    tags text[] NOT NULL DEFAULT '{{}}',
    categories text[] NOT NULL DEFAULT '{{}}',
    condition condition,
    buy_price numeric(12,2) CHECK (buy_price >= 0),
    buy_currency text,
    buy_date date,
    bought_at text,
    is_signed boolean NOT NULL DEFAULT false,
    is_first_edition boolean NOT NULL DEFAULT false,
    read_status read_status NOT NULL DEFAULT 'unread',
    started_date date,
    read_date date,
    location text,
    lent_to text,
    notes text,
    live_price numeric(12,2),
    live_currency text,
    live_availability availability,
    live_source text,
    live_url text,
    live_checked_at timestamptz,
    metadata_source text,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    search_vector tsvector GENERATED ALWAYS AS ({SEARCH_VECTOR}) STORED
)
"""

INDEXES = (
    "CREATE INDEX ix_books_search_vector ON books USING gin (search_vector)",
    "CREATE INDEX ix_books_trigrams ON books USING gin "
    "(booklib_trigrams(lower(title) || ' ' || booklib_array_join(authors)))",
    "CREATE INDEX ix_books_authors ON books USING gin (authors)",
    "CREATE INDEX ix_books_tags ON books USING gin (tags)",
    "CREATE INDEX ix_books_categories ON books USING gin (categories)",
    "CREATE INDEX ix_books_created_at ON books (created_at)",
    "CREATE INDEX ix_books_read_status ON books (read_status)",
    "CREATE INDEX ix_books_published_year ON books (published_year)",
    "CREATE INDEX ix_books_cover_image_id ON books (cover_image_id)",
    "CREATE INDEX ix_book_files_book_id ON book_files (book_id)",
    "CREATE INDEX ix_price_history_book_checked ON price_history (book_id, checked_at DESC)",
    "CREATE UNIQUE INDEX uq_provider_settings_single_default "
    "ON provider_settings (is_default) WHERE is_default",
)

TABLES = (
    """
    CREATE TABLE images (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        sha256 text NOT NULL UNIQUE,
        mime text NOT NULL,
        width integer NOT NULL,
        height integer NOT NULL,
        data bytea NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now()
    )
    """,
    BOOKS,
    """
    CREATE TABLE book_files (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        book_id uuid NOT NULL REFERENCES books(id) ON DELETE CASCADE,
        kind file_kind NOT NULL,
        filename text NOT NULL,
        mime text NOT NULL,
        size_bytes bigint NOT NULL,
        sha256 text NOT NULL,
        data bytea NOT NULL,
        text_content text,
        created_at timestamptz NOT NULL DEFAULT now()
    )
    """,
    # EXTERNAL = uncompressed out-of-line storage so substr() on bytea reads only
    # the requested slice (HTTP Range support).
    "ALTER TABLE book_files ALTER COLUMN data SET STORAGE EXTERNAL",
    """
    CREATE TABLE price_history (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        book_id uuid NOT NULL REFERENCES books(id) ON DELETE CASCADE,
        price numeric(12,2),
        currency text,
        availability availability NOT NULL DEFAULT 'unknown',
        source text NOT NULL,
        checked_at timestamptz NOT NULL DEFAULT now()
    )
    """,
    """
    CREATE TABLE provider_settings (
        key text PRIMARY KEY,
        enabled boolean NOT NULL DEFAULT true,
        is_default boolean NOT NULL DEFAULT false,
        priority integer NOT NULL DEFAULT 100,
        config jsonb NOT NULL DEFAULT '{}'
    )
    """,
    "CREATE TABLE app_settings (key text PRIMARY KEY, value jsonb NOT NULL)",
    """
    CREATE TABLE api_tokens (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        name text NOT NULL,
        token_hash text NOT NULL UNIQUE,
        created_at timestamptz NOT NULL DEFAULT now(),
        last_used_at timestamptz,
        revoked_at timestamptz
    )
    """,
)


# array_to_string is only STABLE; generated columns and expression indexes need IMMUTABLE.
# The trigram helpers re-implement the part of pg_trgm we need (typo-tolerant search) in plain
# SQL because the contrib extension is not shipped with the embedded `pgserver` wheel on Windows
# that dev/test use; behaviour is therefore identical in every environment.
FUNCTIONS = (
    """
    CREATE FUNCTION booklib_array_join(text[]) RETURNS text LANGUAGE sql
    IMMUTABLE PARALLEL SAFE AS $$ SELECT array_to_string($1, ' ') $$
    """,
    """
    CREATE FUNCTION booklib_trigrams(text) RETURNS text[] LANGUAGE sql
    IMMUTABLE PARALLEL SAFE AS $$
        SELECT coalesce(array_agg(DISTINCT substr('  ' || word || ' ', i, 3)), '{}')
        FROM unnest(regexp_split_to_array(lower($1), '[^[:alnum:]]+')) AS word,
             LATERAL generate_series(1, length(word) + 1) AS i
        WHERE word <> ''
    $$
    """,
    """
    CREATE FUNCTION booklib_trigram_containment(query text[], doc text[]) RETURNS real
    LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
        SELECT CASE WHEN cardinality(query) = 0 THEN 0::real ELSE
            (SELECT count(*) FROM unnest(query) AS t WHERE t = ANY (doc))::real
            / cardinality(query) END
    $$
    """,
)


def upgrade() -> None:
    for statement in FUNCTIONS:
        op.execute(statement)
    for name, labels in ENUMS.items():
        values = ", ".join(f"'{label}'" for label in labels)
        op.execute(f"CREATE TYPE {name} AS ENUM ({values})")
    for statement in (*TABLES, *INDEXES):
        op.execute(statement)


def downgrade() -> None:
    for table in (
        "api_tokens",
        "app_settings",
        "provider_settings",
        "price_history",
        "book_files",
        "books",
        "images",
    ):
        op.execute(f"DROP TABLE IF EXISTS {table}")
    for name in ENUMS:
        op.execute(f"DROP TYPE IF EXISTS {name}")
    op.execute("DROP FUNCTION IF EXISTS booklib_trigram_containment(text[], text[])")
    op.execute("DROP FUNCTION IF EXISTS booklib_trigrams(text)")
    op.execute("DROP FUNCTION IF EXISTS booklib_array_join(text[])")
