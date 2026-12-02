"""Start a persistent embedded PostgreSQL 16 (pgserver) in backend/.pgdata and print its URL.

    cd backend && uv run python ../scripts/dev_db.py [--detach]

Runs in the foreground until Ctrl-C (data persists in backend/.pgdata). With --detach the
server is left running after this script exits.
"""

import argparse
import time
from pathlib import Path

import pgserver

PGDATA = Path(__file__).resolve().parent.parent / "backend" / ".pgdata"


def start_database(detach: bool = False) -> tuple[object, str]:
    """Start (or attach to) the dev database. Returns (server handle, postgresql:// URL)."""
    PGDATA.parent.mkdir(parents=True, exist_ok=True)
    server = pgserver.get_server(PGDATA, cleanup_mode=None if detach else "stop")
    return server, server.get_uri()


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--detach", action="store_true", help="leave the server running on exit")
    args = parser.parse_args()
    _, url = start_database(detach=args.detach)
    print(f"Embedded PostgreSQL ready in {PGDATA}")
    print(f"BOOKLIB_DATABASE_URL={url}")
    if args.detach:
        return
    print("Press Ctrl-C to stop.")
    try:
        while True:
            time.sleep(3600)
    except KeyboardInterrupt:
        print("Stopping.")


if __name__ == "__main__":
    main()
