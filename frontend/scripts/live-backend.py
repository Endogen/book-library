"""A REAL Codex backend for the live e2e suite: its own embedded Postgres, migrations, optional demo seed, uvicorn.

    cd backend && uv run python ../frontend/scripts/live-backend.py --port 8830 --pgdata ../frontend/.live-e2e/pg-a
    cd backend && uv run python ../frontend/scripts/live-backend.py --port 8831 --pgdata ../frontend/.live-e2e/pg-b --no-seed

Each instance owns a data directory, so two of them can run side by side (export from one, import into the other).
Admin password: BOOKLIB_ADMIN_PASSWORD, default ``codex-dev-password``.
"""

import argparse
import asyncio
import os
import subprocess
import sys
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(REPO / "scripts"))

import dev_db  # noqa: E402
import uvicorn  # noqa: E402

BACKEND = REPO / "backend"
DEFAULT_PASSWORD = "codex-dev-password"


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--port", type=int, required=True)
    parser.add_argument("--pgdata", type=Path, required=True)
    parser.add_argument("--no-seed", action="store_true")
    args = parser.parse_args()

    dev_db.PGDATA = args.pgdata.resolve()
    _server, url = dev_db.start_database()
    subprocess.run(
        [sys.executable, "-m", "alembic", "upgrade", "head"],
        cwd=BACKEND,
        env={**os.environ, "BOOKLIB_DATABASE_URL": url},
        check=True,
    )
    if not args.no_seed:
        from seed_demo import seed

        asyncio.run(seed(url))
    os.environ["BOOKLIB_DATABASE_URL"] = url
    os.environ.setdefault("BOOKLIB_ADMIN_PASSWORD", DEFAULT_PASSWORD)
    print(f"Live e2e API on http://127.0.0.1:{args.port}/api/v1/health", flush=True)
    uvicorn.run("booklib.main:create_app", factory=True, host="127.0.0.1", port=args.port)


if __name__ == "__main__":
    main()
