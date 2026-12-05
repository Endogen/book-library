"""Orphaned images: found by what references them, deleted only after a grace period."""

import asyncio
import uuid
from datetime import timedelta

import httpx
import pytest
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from booklib.cleanup_images import main
from booklib.services import image_cleanup
from tests.conftest import make_settings
from tests.helpers import create_book, jpeg_bytes, png_bytes
from tests.transfer_support import (
    API,
    export_all,
    import_ok,
    snapshot_library,
    snapshot_wishlist,
    wipe_library,
)

IMAGES = f"{API}/images"
LONG_AGO = timedelta(days=2)


async def upload(http: httpx.AsyncClient, data: bytes) -> str:
    response = await http.post(IMAGES, files={"file": ("c.png", data)})
    assert response.status_code == 201
    return response.json()["id"]


async def age_all(engine: AsyncEngine, by: timedelta = LONG_AGO) -> None:
    async with engine.begin() as conn:
        await conn.execute(
            text("UPDATE images SET created_at = now() - make_interval(secs => :s)"),
            {"s": by.total_seconds()},
        )


async def remaining(engine: AsyncEngine) -> set[str]:
    async with engine.connect() as conn:
        return {str(i) for i in await conn.scalars(text("SELECT id FROM images"))}


async def sweep(
    session: AsyncSession, grace: timedelta = timedelta(minutes=30)
) -> image_cleanup.CleanupResult:
    return await image_cleanup.delete_orphans(session, grace)


async def test_unreferenced_old_images_go_and_referenced_ones_stay(
    auth: httpx.AsyncClient, engine: AsyncEngine, session: AsyncSession
) -> None:
    cover = await upload(auth, png_bytes((1, 2, 3)))
    spine = await upload(auth, png_bytes((4, 5, 6)))
    orphan = await upload(auth, png_bytes((7, 8, 9)))
    await create_book(auth, cover_image_id=cover, spine_image_id=spine)
    await age_all(engine)

    result = await sweep(session)

    assert result.images == 1 and result.bytes > 0
    assert await remaining(engine) == {cover, spine}
    assert (await auth.get(f"{IMAGES}/{orphan}")).status_code == 404
    assert (await auth.get(f"{IMAGES}/{cover}")).status_code == 200


async def test_replacing_a_cover_or_deleting_a_book_orphans_the_old_image(
    auth: httpx.AsyncClient, engine: AsyncEngine, session: AsyncSession
) -> None:
    first, second = await upload(auth, png_bytes((1, 1, 1))), await upload(auth, png_bytes())
    kept = await create_book(auth, title="Keeps", cover_image_id=first)
    doomed = await create_book(
        auth, title="Doomed", cover_image_id=await upload(auth, jpeg_bytes())
    )
    assert (
        await auth.patch(f"{API}/books/{kept['id']}", json={"cover_image_id": second})
    ).is_success
    assert (await auth.delete(f"{API}/books/{doomed['id']}")).is_success
    await age_all(engine)

    assert (await sweep(session)).images == 2  # the replaced cover and the deleted book's cover
    assert await remaining(engine) == {second}


async def test_images_inside_the_grace_period_are_kept(
    auth: httpx.AsyncClient, engine: AsyncEngine, session: AsyncSession
) -> None:
    fresh = await upload(auth, png_bytes())  # uploaded, not attached yet
    assert (await sweep(session)).images == 0
    assert await remaining(engine) == {fresh}
    await age_all(engine, timedelta(minutes=10))
    assert (await sweep(session)).images == 0  # 10 minutes old, grace 30
    await age_all(engine, timedelta(minutes=31))
    assert (await sweep(session)).images == 1


async def test_uploading_known_bytes_again_restarts_the_grace_period(
    auth: httpx.AsyncClient, engine: AsyncEngine, session: AsyncSession
) -> None:
    """An old orphan that is re-uploaded (deduplicated by sha256) is about to be attached."""
    data = png_bytes((9, 9, 9))
    image = await upload(auth, data)
    await age_all(engine)
    assert await upload(auth, data) == image
    assert (await sweep(session)).images == 0
    book = await create_book(auth, cover_image_id=image)
    assert book["cover_image_id"] == image


async def test_dry_run_counts_without_deleting(
    auth: httpx.AsyncClient, engine: AsyncEngine, session: AsyncSession
) -> None:
    await upload(auth, png_bytes())
    await age_all(engine)
    counted = await image_cleanup.count_orphans(session, timedelta(minutes=30))
    assert counted.images == 1 and counted.bytes > 0
    assert len(await remaining(engine)) == 1


async def test_a_row_being_referenced_by_an_open_transaction_is_skipped(
    auth: httpx.AsyncClient, engine: AsyncEngine, session: AsyncSession
) -> None:
    image = await upload(auth, png_bytes())
    await age_all(engine)
    async with engine.connect() as writer:
        tx = await writer.begin()
        await writer.execute(
            text("INSERT INTO books (title, cover_image_id) VALUES ('Mid-save', :i)"),
            {"i": uuid.UUID(image)},
        )
        assert (await sweep(session)).images == 0  # not deleted, so the new reference survives
        await tx.commit()
    assert await remaining(engine) == {image}


async def test_every_foreign_key_to_images_is_known_to_the_sweep(engine: AsyncEngine) -> None:
    """A new table referencing images must be reflected in the models, or its images would go."""
    async with engine.connect() as conn:
        rows = await conn.execute(
            text(
                "SELECT cl.relname, a.attname FROM pg_constraint c "
                "JOIN pg_class cl ON cl.oid = c.conrelid "
                "JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = ANY (c.conkey) "
                "WHERE c.contype = 'f' AND c.confrelid = 'images'::regclass"
            )
        )
        in_db = {(table, column) for table, column in rows}
    known = {(c.table.name, c.name) for c in image_cleanup.referencing_columns()}
    assert (
        in_db
        == known
        == {
            ("books", "cover_image_id"),
            ("books", "spine_image_id"),
            ("wishlist_items", "cover_image_id"),
        }
    )


async def test_cleanup_keeps_exported_and_imported_covers(
    auth: httpx.AsyncClient, engine: AsyncEngine, session: AsyncSession
) -> None:
    await create_book(auth, title="Covered", cover_image_id=await upload(auth, png_bytes()))
    wish_cover = await upload(auth, png_bytes((9, 9, 9)))
    wished = await auth.post(
        f"{API}/wishlist", json={"title": "Wanted", "cover_image_id": wish_cover}
    )
    assert wished.status_code == 201, wished.text
    await upload(auth, jpeg_bytes())  # an orphan that must not travel or survive
    await age_all(engine)
    assert (await sweep(session)).images == 1  # the wish's cover is referenced too
    before = (await snapshot_library(auth), await snapshot_wishlist(auth))
    content = await export_all(auth)

    await wipe_library(engine)
    await import_ok(auth, content)
    assert (await snapshot_library(auth), await snapshot_wishlist(auth)) == before
    await age_all(engine)
    assert (await sweep(session)).images == 0  # the imported covers are referenced


async def test_cli_reports_and_deletes(
    auth: httpx.AsyncClient,
    engine: AsyncEngine,
    pg_url: str,
    capsys: pytest.CaptureFixture[str],
) -> None:
    keep = await upload(auth, png_bytes((1, 2, 3)))
    await create_book(auth, cover_image_id=keep)
    await upload(auth, jpeg_bytes())
    await age_all(engine)
    settings = make_settings(pg_url)

    assert await asyncio.to_thread(main, ["--dry-run"], settings=settings) == 0
    assert capsys.readouterr().out.startswith("orphans=1 ")
    assert len(await remaining(engine)) == 2

    assert await asyncio.to_thread(main, ["--grace-minutes", "5"], settings=settings) == 0
    assert capsys.readouterr().out.startswith("deleted=1 ")
    assert await remaining(engine) == {keep}


async def test_cli_rejects_a_negative_grace(pg_url: str) -> None:
    with pytest.raises(SystemExit) as stop:
        main(["--grace-minutes", "-1"], settings=make_settings(pg_url))
    assert stop.value.code == 2
