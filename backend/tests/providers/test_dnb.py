"""DNB (German National Library) SRU provider. Fixtures are real captured MARC21-xml answers
(verified live 2026-12-02), plus two hand-made hostile/empty responses."""

from decimal import Decimal

import httpx

from booklib.models.enums import Binding
from booklib.providers import dnb
from booklib.providers.marc import parse_sru_records
from tests.providers.support import FakeWeb

SRU = "https://services.dnb.de/sru/dnb"
BARCODE = "/api/v1/lookup/barcode/"
CODE = "9783446234130"


async def lookup(http: httpx.AsyncClient, code: str = CODE) -> dict:
    response = await http.get(f"{BARCODE}{code}", params={"provider": "dnb"})
    assert response.status_code == 200, response.text
    return response.json()["results"][0]


async def test_barcode_lookup_parses_marc21(client: httpx.AsyncClient, web: FakeWeb) -> None:
    route = web.on(SRU, file="dnb_9783446234130.xml")
    result = await lookup(client)
    assert result["ok"] is True
    candidate = result["candidate"]
    assert candidate["provider"] == "dnb"
    assert candidate["title"] == "Was es bedeutet, gesund zu sein"
    assert candidate["subtitle"] == "Philosophie der Medizin"
    assert candidate["authors"] == ["Klaus Michael Meyer-Abich"]  # 'Last, First' inverted
    assert candidate["publisher"] == "Hanser"
    assert candidate["published_date"] == "2010"
    assert candidate["page_count"] == 639
    assert candidate["language"] == "de"  # 'ger' -> ISO 639-1
    assert candidate["barcode"] == CODE
    assert candidate["binding"] == "hardcover"  # 020$c 'Pp.'
    assert candidate["list_price"] == "29.90"
    assert candidate["currency"] == "EUR"
    assert candidate["provider_url"] == "https://d-nb.info/1001786963"
    assert {"Gesundheit", "Krankheit", "Leib-Seele-Problem"} <= set(candidate["categories"])
    params = route.calls[0].url.params
    assert params["query"] == f"num={CODE}"
    assert params["operation"] == "searchRetrieve"
    assert params["recordSchema"] == "MARC21-xml"
    assert params["version"] == "1.1"


async def test_no_records_is_a_clean_miss(client: httpx.AsyncClient, web: FakeWeb) -> None:
    web.on(SRU, file="dnb_no_records.xml")
    assert (await lookup(client))["candidate"] is None


async def test_xml_with_entity_declarations_is_refused(
    client: httpx.AsyncClient, web: FakeWeb
) -> None:
    web.on(SRU, file="dnb_entity_bomb.xml")
    result = await lookup(client)
    assert result["ok"] is False
    assert "unexpected" in result["error"].lower()


async def test_malformed_xml_is_an_error_not_a_crash(
    client: httpx.AsyncClient, web: FakeWeb
) -> None:
    web.on(SRU, text="<searchRetrieveResponse><oops")
    result = await lookup(client)
    assert result["ok"] is False
    assert result["candidate"] is None


async def test_text_search_builds_cql_and_cleans_real_records(
    client: httpx.AsyncClient, web: FakeWeb
) -> None:
    route = web.on(SRU, file="dnb_search_tolkien.xml")
    response = await client.get(
        "/api/v1/lookup/text",
        params={"title": "Der Herr der Ringe", "author": "Tolkien", "provider": "dnb"},
    )
    candidates = response.json()["results"][0]["candidates"]
    assert route.calls[0].url.params["query"] == 'tit="Der Herr der Ringe" and per="Tolkien"'
    assert len(candidates) == 3
    appendix = next(c for c in candidates if "Anhänge" in c["title"])
    assert appendix["title"] == "Der Herr der Ringe - Anhänge und Register"  # \x98 \x9c stripped
    assert appendix["authors"] == ["J. R. R. Tolkien"]  # translators are not authors
    assert appendix["publisher"] == "Klett-Cotta"
    assert appendix["page_count"] == 208
    assert appendix["language"] == "de"
    assert appendix["binding"] in {"paperback", "ebook"}
    assert all(c["barcode"] for c in candidates)
    ebook = next(c for c in candidates if c["barcode"] == "9783608126044")
    assert ebook["binding"] == "ebook"  # 'Online-Ressource'


TWO_EDITIONS = """<r xmlns:m="http://www.loc.gov/MARC21/slim"><m:record>
<m:datafield tag="020" ind1=" " ind2=" "><m:subfield code="a">9783608938289</m:subfield>
<m:subfield code="c">Gb. : EUR 30.00</m:subfield></m:datafield>
<m:datafield tag="020" ind1=" " ind2=" "><m:subfield code="a">9783608987164</m:subfield>
<m:subfield code="c">kart. : EUR 15.00</m:subfield></m:datafield>
<m:datafield tag="245" ind1="1" ind2="0"><m:subfield code="a">Der Herr der Ringe</m:subfield>
</m:datafield>
<m:datafield tag="300" ind1=" " ind2=" "><m:subfield code="a">1.216 S.</m:subfield></m:datafield>
</m:record></r>"""


def test_the_scanned_edition_wins_over_the_first_isbn_of_the_record() -> None:
    (record,) = parse_sru_records(TWO_EDITIONS)
    paperback = dnb._candidate("dnb", record, "9783608987164")
    assert paperback is not None
    assert (paperback.barcode, paperback.binding, paperback.list_price) == (
        "9783608987164", Binding.paperback, Decimal("15.00"),
    )  # fmt: skip
    assert paperback.page_count == 1216
    hardcover = dnb._candidate("dnb", record)  # a text search has no scanned code: the first
    assert hardcover is not None
    assert (hardcover.barcode, hardcover.binding) == ("9783608938289", Binding.hardcover)
