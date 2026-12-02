"""An agent session end to end, using only what the server advertises.

Task given to the agent: "Catalogue these three ISBNs, tag them 'to-read', tell me how the
collection looks, then find the unread Tolkien books." The test behaves like a client that only
reads tool results (ids, exact author spellings) and never peeks into the database.
"""

from fastapi import FastAPI

from tests.mcp.support import call, connect, payload
from tests.providers.support import ISBN, FakeWeb

OL = "https://openlibrary.org/api/books"
FELLOWSHIP = "9780261103573"
HEALTH = "9783446234130"
FILES = {
    ISBN: "openlibrary_data_9780140449136.json",
    FELLOWSHIP: "openlibrary_data_9780261103573.json",
    HEALTH: "openlibrary_data_9783446234130.json",
}


async def test_catalogue_three_books_tag_them_get_stats_and_find_unread_by_author(
    app: FastAPI, token: str, web: FakeWeb
) -> None:
    for code, file in FILES.items():
        web.on(OL, query={"bibkeys": f"ISBN:{code}"}, file=file)

    async with connect(app, token) as client:
        # 1. discover: the server describes itself and what it can do
        tools = {t.name for t in (await client.list_tools()).tools}
        assert {"batch_add_books_by_barcode", "add_tags", "analytics_query"} <= tools
        assert payload(await call(client, "collection_overview"))["total_books"] == 0

        # 2. catalogue all three in one call (one of them is a typo and must not stop the rest)
        batch = payload(
            await call(
                client,
                "batch_add_books_by_barcode",
                barcodes=[ISBN, FELLOWSHIP, "1234567890", HEALTH],
                read_status="unread",
            )
        )
        assert batch["counts"] == {"added": 3, "invalid": 1}
        added = [r for r in batch["results"] if r["status"] == "added"]
        ids = [r["book_id"] for r in added]
        assert len(ids) == 3

        # 3. tag them
        tagged = payload(await call(client, "add_tags", book_ids=ids, tags=["to-read"]))
        assert tagged["changed"] == 3

        # 4. ask for stats: how many books and pages, by reading status
        stats = payload(
            await call(
                client,
                "analytics_query",
                measures=["books", "pages"],
                dimensions=["read_status"],
                book_filters={"tag": ["to-read"]},
            )
        )
        assert stats["totals"]["books"] == 3
        assert [(r["read_status"], r["books"]) for r in stats["rows"]] == [("unread", 3)]

        # 5. one book gets read; then find the unread ones by Tolkien (spelling from facets)
        facets = payload(await call(client, "list_facets", kinds=["authors"]))
        tolkien = next(name for name in facets["authors"] if "Tolkien" in name)
        fellowship = next(r for r in added if r["barcode"] == FELLOWSHIP)
        before = payload(await call(client, "search_books", author=tolkien, read_status="unread"))
        assert [b["id"] for b in before["items"]] == [fellowship["book_id"]]
        await call(client, "set_reading_status", book_id=fellowship["book_id"], status="read")
        after = payload(await call(client, "search_books", author=tolkien, read_status="unread"))
        assert after["total"] == 0

        # 6. clean up: preview, then delete with confirmation
        victim = ids[0]
        preview = payload(await call(client, "delete_book", book_id=victim))
        assert preview["deleted"] is False
        done = payload(await call(client, "delete_book", book_id=victim, confirm=True))
        assert done["deleted"] is True
        assert payload(await call(client, "collection_overview"))["total_books"] == 2
