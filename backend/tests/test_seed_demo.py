"""The demo seed script produces a complete, valid library through the real service layer."""

import io
import sys
import zipfile
from pathlib import Path

import httpx
import pytest

SCRIPTS = Path(__file__).resolve().parents[2] / "scripts"
sys.path.insert(0, str(SCRIPTS))

from seed_demo import seed  # noqa: E402  (script lives outside the package)

API = "/api/v1"


@pytest.fixture
async def seeded(pg_url: str) -> int:
    return await seed(pg_url)


async def test_seed_creates_varied_library_with_covers(
    seeded: int, anonymous: httpx.AsyncClient
) -> None:
    assert seeded >= 55
    page = (await anonymous.get(f"{API}/books", params={"limit": 200})).json()
    assert page["total"] == seeded
    items = page["items"]
    assert all(i["cover_image_id"] and i["spine_color"] for i in items)
    assert all(len(i["barcode"]) == 13 for i in items)
    assert len({i["barcode"] for i in items}) == len(items)
    assert {"common", "uncommon", "rare"} <= {i["rarity"] for i in items}
    assert {"read", "unread", "reading"} <= {i["read_status"] for i in items}
    assert {"hardcover", "paperback"} <= {i["binding"] for i in items}
    assert len({i["spine_color"] for i in items}) > 8
    with_dimensions = [i for i in items if i["dimensions"]]
    assert len(with_dimensions) > 40
    first = await anonymous.get(f"{API}/images/{items[0]['cover_image_id']}")
    assert first.headers["content-type"] == "image/jpeg"


async def test_seed_gives_most_physical_books_believable_sizes_and_leaves_a_few_unmeasured(
    seeded: int, anonymous: httpx.AsyncClient
) -> None:
    items = (await anonymous.get(f"{API}/books", params={"limit": 200})).json()["items"]
    physical = [i for i in items if i["binding"] in ("paperback", "hardcover")]
    unmeasured = [i for i in physical if not i["dimensions"]]
    assert 6 <= len(unmeasured) <= 10  # the shelf's estimate path stays exercised
    assert all(not i["dimensions"] for i in items if i["binding"] in ("ebook", "audiobook"))

    def heights(binding: str) -> list[float]:
        return sorted(
            i["dimensions"]["height_mm"] for i in physical
            if i["binding"] == binding and i["dimensions"]
        )  # fmt: skip

    paperbacks, hardcovers = heights("paperback"), heights("hardcover")
    assert 170 <= paperbacks[len(paperbacks) // 2] <= 205
    assert 215 <= hardcovers[len(hardcovers) // 2] <= 250
    assert paperbacks[0] < 160  # a pocket book
    assert hardcovers[-1] >= 270  # an oversized volume
    spines = [i["dimensions"]["thickness_mm"] for i in physical if i["dimensions"]]
    assert max(spines) > 60 and min(spines) < 15  # tomes and slim volumes
    for item in physical:
        dims = item["dimensions"]
        if dims:
            assert dims["width_mm"] < dims["height_mm"] * 0.8  # books are taller than wide


async def test_seed_attaches_five_valid_digital_copies(
    seeded: int, anonymous: httpx.AsyncClient
) -> None:
    page = (await anonymous.get(f"{API}/books", params={"has_file": True})).json()
    assert page["total"] == 5
    kinds = []
    for item in page["items"]:
        for meta in (await anonymous.get(f"{API}/books/{item['id']}/files")).json():
            kinds.append(meta["kind"])
            body = (await anonymous.get(f"{API}/files/{meta['id']}")).content
            assert len(body) == meta["size_bytes"]
            if meta["kind"] == "epub":
                names = zipfile.ZipFile(io.BytesIO(body)).namelist()
                assert names[0] == "mimetype"
                assert sum(n.endswith(".xhtml") and "chapter" in n for n in names) == 3
            if meta["kind"] == "pdf":
                assert body.startswith(b"%PDF-") and body.rstrip().endswith(b"%%EOF")
    assert sorted(kinds) == ["epub", "epub", "md", "pdf", "txt"]


async def test_seed_includes_price_history_and_spread_added_dates(
    seeded: int, anonymous: httpx.AsyncClient
) -> None:
    ids = [
        i["id"]
        for i in (await anonymous.get(f"{API}/books", params={"limit": 200})).json()["items"]
    ]
    with_history = 0
    for book_id in ids:
        detail = (await anonymous.get(f"{API}/books/{book_id}")).json()
        with_history += bool(detail["price_history"])
        if detail["price_history"]:
            assert detail["live_price"] is not None
    assert with_history >= 10
    added = (await anonymous.get(f"{API}/books", params={"sort": "added", "limit": 1})).json()
    newest = (await anonymous.get(f"{API}/books", params={"sort": "-added", "limit": 1})).json()
    first = (await anonymous.get(f"{API}/books/{added['items'][0]['id']}")).json()["created_at"]
    last = (await anonymous.get(f"{API}/books/{newest['items'][0]['id']}")).json()["created_at"]
    assert first[:7] != last[:7]  # added dates span several months for timeline charts


async def test_seed_is_idempotent_unless_forced(pg_url: str, seeded: int) -> None:
    assert await seed(pg_url) == 0
