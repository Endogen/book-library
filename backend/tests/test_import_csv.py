"""CSV import: Goodreads export and generic spreadsheets, same result shape as /import."""

import csv
import io
import json
from typing import Any

import httpx
import pytest

from tests.helpers import ean13
from tests.transfer_support import API

GOODREADS_HEADER = (
    "Book Id,Title,Author,Author l-f,Additional Authors,ISBN,ISBN13,My Rating,Average Rating,"
    "Publisher,Binding,Number of Pages,Year Published,Original Publication Year,Date Read,"
    "Date Added,Bookshelves,Bookshelves with positions,Exclusive Shelf,My Review,Spoiler,"
    "Private Notes,Read Count,Owned Copies"
)
GOODREADS_ROWS = [
    '5907,"The Hobbit (The Lord of the Rings, #0)",J.R.R. Tolkien,"Tolkien, J.R.R.",,'
    '"=""054792822X""","=""9780547928227""",5,4.28,Mariner Books,Paperback,300,2012,1937,'
    '2020/03/14,2019/12/01,"fantasy, classics, favorites, read","fantasy (#12)",read,'
    '"Loved it.<br/>Read twice.",,Private thoughts,1,1',
    '234225,Dune,Frank Herbert,"Herbert, Frank",,"=""""","=""""",0,4.25,Ace,Mass Market '
    'Paperback,,,1965,,2021/01/05,"to-read, sci-fi","to-read (#1)",to-read,,,,0,0',
    '1,Neuromancer,William Gibson,"Gibson, William","Someone Else, Another","=""""",'
    '"=""9780000000000""",0,3.9,Ace,Kindle Edition,271,1984,1984,,2022/02/02,'
    '"currently-reading","",currently-reading,,,,0,0',
    '2,,Nobody,"Nobody",,"=""""","=""""",3,3,,,,,,,2022/03/03,,,read,,,,0,0',
    '3,Die Verwandlung,Franz Kafka,"Kafka, Franz",,"=""""","=""""",4,4.1,Reclam,Hardcover,70,'
    '1915,1915,2018/05/06,2018/04/01,classics,"",read,"Short and dark.",,,1,1',
]
GOODREADS = "\n".join([GOODREADS_HEADER, *GOODREADS_ROWS]) + "\n"


async def import_csv(http: httpx.AsyncClient, content: str | bytes, **form: Any) -> httpx.Response:
    data = content.encode() if isinstance(content, str) else content
    fields = {k: str(v).lower() if isinstance(v, bool) else v for k, v in form.items()}
    return await http.post(
        f"{API}/import/csv", files={"file": ("books.csv", data, "text/csv")}, data=fields
    )


async def csv_ok(http: httpx.AsyncClient, content: str | bytes, **form: Any) -> dict[str, Any]:
    response = await import_csv(http, content, **form)
    assert response.status_code == 200, response.text
    return response.json()


async def library(http: httpx.AsyncClient) -> dict[str, dict[str, Any]]:
    items = (await http.get(f"{API}/books", params={"limit": 200})).json()["items"]
    full = [(await http.get(f"{API}/books/{item['id']}")).json() for item in items]
    return {book["title"]: book for book in full}


async def test_csv_import_requires_login(anonymous: httpx.AsyncClient) -> None:
    assert (await import_csv(anonymous, GOODREADS)).status_code == 401


async def test_template_is_a_public_csv_download(anonymous: httpx.AsyncClient) -> None:
    response = await anonymous.get(f"{API}/import/csv/template")
    assert response.status_code == 200
    assert response.headers["content-type"].startswith("text/csv")
    assert 'filename="codex-import-template.csv"' in response.headers["content-disposition"]
    rows = list(csv.DictReader(io.StringIO(response.text)))
    assert len(rows) == 1 and rows[0]["title"]
    assert {"title", "authors", "isbn", "publisher", "year", "pages", "rating", "tags"} <= set(
        rows[0]
    )


async def test_the_template_imports_as_is(auth: httpx.AsyncClient) -> None:
    template = (await auth.get(f"{API}/import/csv/template")).text
    result = await csv_ok(auth, template)
    assert (result["imported"], result["errors"]) == (1, [])


async def test_goodreads_export_is_mapped(auth: httpx.AsyncClient) -> None:
    result = await csv_ok(auth, GOODREADS)
    assert (result["imported"], result["skipped"], result["updated"]) == (4, 0, 0)
    books = await library(auth)

    hobbit = books["The Hobbit"]
    assert hobbit["barcode"] == "9780547928227" and hobbit["isbn10"] == "054792822X"
    assert hobbit["authors"] == ["J.R.R. Tolkien"]
    assert (hobbit["series_name"], hobbit["series_index"]) == ("The Lord of the Rings", 0)
    assert hobbit["rating"] == 5 and hobbit["read_status"] == "read"
    assert hobbit["read_date"] == "2020-03-14" and hobbit["binding"] == "paperback"
    assert (hobbit["publisher"], hobbit["page_count"]) == ("Mariner Books", 300)
    assert hobbit["published_date"] == "2012"
    assert hobbit["tags"] == ["fantasy", "classics", "favorites"]  # shelf 'read' became the status
    assert "Loved it.\nRead twice." in hobbit["notes"] and "Private thoughts" in hobbit["notes"]
    assert hobbit["created_at"].startswith("2019-12-01")

    dune = books["Dune"]
    assert dune["rating"] is None  # Goodreads 0 means unrated
    assert dune["read_status"] == "unread" and dune["tags"] == ["sci-fi"]
    assert dune["barcode"] is None and dune["published_date"] == "1965"  # original year fallback
    assert dune["binding"] == "paperback"

    neuromancer = books["Neuromancer"]
    assert neuromancer["read_status"] == "reading"
    assert neuromancer["authors"] == ["William Gibson", "Someone Else", "Another"]
    assert neuromancer["isbn10"] is None and neuromancer["barcode"] is None
    assert neuromancer["binding"] == "ebook"
    assert books["Die Verwandlung"]["binding"] == "hardcover"


async def test_goodreads_problems_are_reported_with_line_numbers(auth: httpx.AsyncClient) -> None:
    result = await csv_ok(auth, GOODREADS)
    (error,) = result["errors"]
    assert error["line"] == 5 and "title" in error["message"].lower()
    (warning,) = result["warnings"]
    assert warning["line"] == 4 and "9780000000000" in warning["message"]


async def test_goodreads_import_is_idempotent_and_dry_run_is_free(auth: httpx.AsyncClient) -> None:
    preview = await csv_ok(auth, GOODREADS, dry_run=True)
    assert preview["dry_run"] is True and preview["imported"] == 4
    assert {i["title"] for i in preview["items_preview"]} == {
        "The Hobbit", "Dune", "Neuromancer", "Die Verwandlung",
    }  # fmt: skip
    assert (await auth.get(f"{API}/books")).json()["total"] == 0
    await csv_ok(auth, GOODREADS)
    again = await csv_ok(auth, GOODREADS)
    assert (again["imported"], again["skipped"], again["updated"]) == (0, 4, 0)
    assert (await auth.get(f"{API}/books")).json()["total"] == 4


async def test_csv_update_fills_gaps_of_matching_books(auth: httpx.AsyncClient) -> None:
    existing = await auth.post(
        f"{API}/books",
        json={"title": "Die Verwandlung", "authors": ["Franz Kafka"], "publisher": "Local Press"},
    )
    result = await csv_ok(auth, GOODREADS, strategy="update")
    assert (result["imported"], result["updated"]) == (3, 1)
    merged = (await auth.get(f"{API}/books/{existing.json()['id']}")).json()
    assert merged["publisher"] == "Local Press"  # existing value stays (import is not newer)
    assert merged["page_count"] == 70 and merged["rating"] == 4


def to_csv(rows: list[list[str]], delimiter: str = ",") -> str:
    buffer = io.StringIO()
    csv.writer(buffer, delimiter=delimiter, lineterminator="\n").writerows(rows)
    return buffer.getvalue()


async def test_generic_csv_with_semicolons_and_localised_headers(auth: httpx.AsyncClient) -> None:
    code = ean13("978384210001")
    header = "Titel;Autor;ISBN;Verlag;Jahr;Seiten;Bewertung;Schlagworte;Status;Gelesen am;Notizen"
    rows = [
        header.split(";"),
        [
            "Der Prozess",
            "Franz Kafka",
            code,
            "Reclam",
            "1925",
            "288",
            "4,5",
            "klassiker, roman",
            "gelesen",
            "14.03.2020",
            "Zeile 1\nZeile 2",
        ],
        ["Ohne Isbn", "A. Autor", " ", "", "", "", "", "", "unread", "", ""],
    ]
    result = await csv_ok(auth, to_csv(rows, ";"))
    assert (result["imported"], result["errors"]) == (2, [])
    books = await library(auth)
    process = books["Der Prozess"]
    assert process["barcode"] == code and process["publisher"] == "Reclam"
    assert process["published_date"] == "1925" and process["page_count"] == 288
    assert process["rating"] == 4.5 and process["tags"] == ["klassiker", "roman"]
    assert process["read_status"] == "read" and process["read_date"] == "2020-03-14"
    assert process["notes"] == "Zeile 1\nZeile 2"
    assert books["Ohne Isbn"]["barcode"] is None


async def test_generic_csv_header_aliases_and_multi_author_separators(
    auth: httpx.AsyncClient,
) -> None:
    content = (
        "Book Title,Authors,ISBN-13,Page Count,Genre,Date Started,Finished\n"
        "Good Omens,Terry Pratchett; Neil Gaiman,"
        f"{ean13('978057508980')},400,Fantasy | Humour,2021-01-02,2021-02-03\n"
    )
    await csv_ok(auth, content)
    book = (await library(auth))["Good Omens"]
    assert book["authors"] == ["Terry Pratchett", "Neil Gaiman"]
    assert book["categories"] == ["Fantasy", "Humour"]
    assert (book["started_date"], book["read_date"]) == ("2021-01-02", "2021-02-03")


async def test_generic_csv_size_columns_take_millimetres_or_a_unit(
    auth: httpx.AsyncClient,
) -> None:
    content = (
        "title,height,width,thickness,dimensions\n"
        "Plain mm,198,129,30,\n"
        'With units,"19,8 cm",5.1 in,12 mm,\n'
        '"One cell","","","","24 x 16 x 3.2 cm"\n'
        "Cell loses to columns,210,,,24 x 16 x 3.2 cm\n"
        "Nothing,,,,\n"
    )
    result = await csv_ok(auth, content)
    assert (result["imported"], result["errors"]) == (5, [])
    books = await library(auth)
    plain = {"height_mm": 198.0, "width_mm": 129.0, "thickness_mm": 30.0}
    assert books["Plain mm"]["dimensions"] == plain
    units = {"height_mm": 198.0, "width_mm": 129.5, "thickness_mm": 12.0}
    assert books["With units"]["dimensions"] == units
    cell = {"height_mm": 240.0, "width_mm": 160.0, "thickness_mm": 32.0}
    assert books["One cell"]["dimensions"] == cell
    mixed = books["Cell loses to columns"]["dimensions"]
    assert (mixed["height_mm"], mixed["width_mm"]) == (210.0, 160.0)
    assert books["Nothing"]["dimensions"] is None


async def test_unreadable_sizes_are_warned_about_and_the_book_is_still_imported(
    auth: httpx.AsyncClient,
) -> None:
    content = "title,height,dimensions\nTall tale,tall,24 x 16\nHuge,5000,\n"
    result = await csv_ok(auth, content)
    assert (result["imported"], result["errors"]) == (2, [])
    messages = " ".join(w["message"] for w in result["warnings"])
    assert "height" in messages and "dimensions" in messages
    assert all(book["dimensions"] is None for book in (await library(auth)).values())


async def test_explicit_mapping_overrides_header_guessing(auth: httpx.AsyncClient) -> None:
    content = "Name of work,By,Code\nMoby Dick,Herman Melville,9780142437247\n"
    mapping = {"Name of work": "title", "By": "authors", "Code": "isbn"}
    result = await csv_ok(auth, content, mapping=json.dumps(mapping))
    assert result["imported"] == 1
    book = (await library(auth))["Moby Dick"]
    assert book["authors"] == ["Herman Melville"] and book["barcode"] == "9780142437247"


async def test_isbn10_only_and_unknown_status_values(auth: httpx.AsyncClient) -> None:
    content = "title,isbn,status,rating\nA Book,0306406152,sort of read,9\n"
    result = await csv_ok(auth, content)
    assert result["imported"] == 1 and result["errors"] == []
    messages = " ".join(w["message"] for w in result["warnings"])
    assert "status" in messages and "rating" in messages
    book = (await library(auth))["A Book"]
    assert book["barcode"] == "9780306406157" and book["isbn10"] == "0306406152"
    assert book["read_status"] == "unread" and book["rating"] is None


@pytest.mark.parametrize(
    "content",
    ["", "title\n", "foo,bar\n1,2\n", "\n\n"],
    ids=["empty", "header-only", "no-title-column", "blank"],
)
async def test_unusable_csv_files(auth: httpx.AsyncClient, content: str) -> None:
    response = await import_csv(auth, content)
    if content.startswith("title"):  # a header and no rows is fine, just empty
        assert response.status_code == 200 and response.json()["imported"] == 0
    else:
        assert response.status_code == 422
        assert response.json()["error"]["code"] == "invalid_csv"


async def test_bad_mapping_is_a_validation_error(auth: httpx.AsyncClient) -> None:
    for mapping in ("not json", json.dumps({"a": "nonexistent_field"}), json.dumps([1])):
        response = await import_csv(auth, "title\nx\n", mapping=mapping)
        assert response.status_code == 422, mapping


async def test_bom_and_windows_1252_encoded_files(auth: httpx.AsyncClient) -> None:
    utf8_bom = "﻿title,authors\nCafé Society,Zoë Müller\n".encode()
    await csv_ok(auth, utf8_bom)
    legacy = "title,authors\nÄsthetik,Jürgen Größe\n".encode("cp1252")
    await csv_ok(auth, legacy)
    books = await library(auth)
    assert books["Café Society"]["authors"] == ["Zoë Müller"]
    assert books["Ästhetik"]["authors"] == ["Jürgen Größe"]


async def test_source_can_be_forced(auth: httpx.AsyncClient) -> None:
    response = await import_csv(auth, GOODREADS, source="generic")
    assert response.status_code == 200  # still parses: generic knows the common headers
    assert (await import_csv(auth, GOODREADS, source="nonsense")).status_code == 422


async def test_generic_csv_collector_columns_and_forgiving_cells(auth: httpx.AsyncClient) -> None:
    header = "title,price,condition,purchase date,shop,location,format,publication date,series"
    header += ",series number,language,pages,date started,rating"
    rows = [
        header.split(","),
        [
            "Rare One",
            "€ 1.234,50",
            "Like New",
            "03.04.2019",
            "Bookshop",
            "Shelf 2",
            "Spiral",
            "May 17, 2001",
            "Saga",
            "2.5",
            "DE",
            "1,024",
            "2020/01/02",
            "4.25",
        ],
        [
            "Odd Cells",
            "USD 9.99",
            "shabby",
            "someday",
            "",
            "",
            "Audible Audio",
            "circa 1850",
            "",
            "x",
            "",
            "many",
            "",
            "-1",
        ],
        [
            "Quarter",
            "12",
            "poor",
            "2020-05-06 10:11:12",
            "",
            "",
            "e-book",
            "1999-03",
            "",
            "",
            "",
            "",
            "",
            "",
        ],
    ]
    result = await csv_ok(auth, to_csv(rows))
    assert (result["imported"], result["errors"]) == (3, [])
    books = await library(auth)
    rare = books["Rare One"]
    assert (rare["buy_price"], rare["buy_currency"], rare["condition"]) == (
        1234.5,
        "EUR",
        "near_mint",
    )
    assert rare["buy_date"] == "2019-04-03" and rare["bought_at"] == "Bookshop"
    assert rare["location"] == "Shelf 2" and rare["binding"] == "other"
    assert rare["published_date"] == "2001-05-17" and rare["series_index"] == 2.5
    assert (rare["language"], rare["page_count"], rare["rating"]) == ("de", 1024, 4.3)
    assert rare["started_date"] == "2020-01-02"
    odd = books["Odd Cells"]
    assert odd["buy_price"] == 9.99 and odd["buy_currency"] == "USD"
    assert odd["binding"] == "audiobook" and odd["published_date"] == "1850"
    assert odd["condition"] is None and odd["page_count"] is None and odd["rating"] is None
    assert len(result["warnings"]) >= 5
    assert books["Quarter"]["buy_date"] == "2020-05-06" and books["Quarter"]["binding"] == "ebook"
    assert books["Quarter"]["published_date"] == "1999-03"


async def test_a_bad_price_drops_only_the_price_and_series_numbers_take_the_first_number(
    auth: httpx.AsyncClient,
) -> None:
    rows = [
        ["title", "price", "series", "series number"],
        ["Grouped", "$1,234", "Saga", "Vol. 3"],
        ["Negative", "-3.00", "Saga", "1 of 3"],
        ["Too precise", "12.345", "", ""],
    ]
    result = await csv_ok(auth, to_csv(rows))
    assert (result["imported"], result["errors"]) == (3, [])
    warned = {w["line"]: w["message"] for w in result["warnings"]}
    assert "-3.00" in warned[3] and "12.345" in warned[4]
    books = await library(auth)
    assert books["Grouped"]["buy_price"] == 1234 and books["Grouped"]["series_index"] == 3
    assert books["Negative"]["buy_price"] is None and books["Negative"]["series_index"] == 1
    assert books["Too precise"]["buy_price"] is None


async def test_a_cell_above_the_csv_field_limit_is_reported_not_a_server_error(
    auth: httpx.AsyncClient,
) -> None:
    huge = "x" * 200_000  # the csv module refuses fields above 128 KiB
    content = f'title,notes\nFirst,fine\nSecond,"{huge}"\nThird,never read\n'
    result = await csv_ok(auth, content)
    assert result["imported"] == 1
    assert [e["line"] for e in result["errors"]] == [3]
    assert "rest was ignored" in result["errors"][0]["message"]
    assert set(await library(auth)) == {"First"}


@pytest.mark.parametrize(
    ("cell", "expected"),
    [
        ("312", 312),
        ("312.0", 312),  # Excel / pandas write whole numbers as floats
        ("312,00", 312),
        ("1,024", 1024),
        ("1.024", 1024),
        ("1 024", 1024),
        ("12.345.678", 12345678),
        ("312.5", None),
        ("many", None),
        ("-3", None),
    ],
)
def test_whole_number_cells(cell: str, expected: int | None) -> None:
    from booklib.exporting.sources.fields import parse_int

    assert parse_int(cell, "page count")[0] == expected
