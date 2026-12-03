"""``docs/openapi.json``: the committed API contract the frontend generates its zod schemas from."""

import sys
from pathlib import Path

SCRIPTS = Path(__file__).resolve().parents[2] / "scripts"
sys.path.insert(0, str(SCRIPTS))

from export_openapi import DEFAULT_OUT, render  # noqa: E402  (script lives outside the package)


def test_committed_openapi_document_matches_the_app() -> None:
    committed = DEFAULT_OUT.read_bytes().replace(b"\r\n", b"\n")
    assert committed == render(), (
        "docs/openapi.json is stale: run `npm run api:generate` in frontend/ and commit the result"
    )


def test_export_is_deterministic() -> None:
    assert render() == render()
