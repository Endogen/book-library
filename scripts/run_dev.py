"""One-command local backend: embedded Postgres -> migrations -> demo seed (if empty) -> uvicorn.

    cd backend && uv run python ../scripts/run_dev.py [--port 8000] [--no-seed]

Admin password defaults to ``codex-dev-password`` (override with BOOKLIB_ADMIN_PASSWORD).
"""

import argparse
import asyncio
import os
import subprocess
import sys
from pathlib import Path

import uvicorn
from dev_db import start_database
from seed_demo import seed

BACKEND = Path(__file__).resolve().parent.parent / "backend"
DEFAULT_PASSWORD = "codex-dev-password"


def migrate(database_url: str) -> None:
    env = {**os.environ, "BOOKLIB_DATABASE_URL": database_url}
    subprocess.run(
        [sys.executable, "-m", "alembic", "upgrade", "head"], cwd=BACKEND, env=env, check=True
    )


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--port", type=int, default=8000)
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--no-seed", action="store_true")
    args = parser.parse_args()

    _server, url = start_database()
    print(f"Database: {url}")
    migrate(url)
    if not args.no_seed:
        asyncio.run(seed(url))
    os.environ["BOOKLIB_DATABASE_URL"] = url
    os.environ.setdefault("BOOKLIB_ADMIN_PASSWORD", DEFAULT_PASSWORD)
    print(f"API on http://{args.host}:{args.port}/api/docs (admin password: "
          f"{os.environ['BOOKLIB_ADMIN_PASSWORD']})")  # fmt: skip
    uvicorn.run("booklib.main:create_app", factory=True, host=args.host, port=args.port)


if __name__ == "__main__":
    main()
