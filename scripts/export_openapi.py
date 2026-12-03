"""Write the backend's OpenAPI document to ``docs/openapi.json`` without starting a server.

    cd backend && uv run python ../scripts/export_openapi.py            # rewrite docs/openapi.json
    cd backend && uv run python ../scripts/export_openapi.py --check    # exit 1 when it is stale

The frontend generates its zod schemas from this file (``npm run api:generate``), so it is the one
committed copy of the API contract. ``create_app`` builds the engine lazily and ``app.openapi()``
never runs the lifespan, so nothing connects to a database. Output is deterministic (sorted keys,
LF line endings) so ``--check`` and ``git diff`` only ever show real API changes.
"""

import argparse
import json
import sys
from pathlib import Path

from booklib.main import create_app

DEFAULT_OUT = Path(__file__).resolve().parent.parent / "docs" / "openapi.json"


def render() -> bytes:
    document = create_app().openapi()
    return (json.dumps(document, indent=2, sort_keys=True, ensure_ascii=False) + "\n").encode()


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--out", type=Path, default=DEFAULT_OUT)
    parser.add_argument("--check", action="store_true", help="fail instead of writing")
    args = parser.parse_args()
    wanted = render()
    current = args.out.read_bytes().replace(b"\r\n", b"\n") if args.out.exists() else None
    if args.check:
        if current == wanted:
            return 0
        print(f"{args.out} is stale: run `npm run api:export` in frontend/", file=sys.stderr)
        return 1
    if current != wanted:
        args.out.write_bytes(wanted)
    print(f"{args.out}: {'unchanged' if current == wanted else 'written'}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
