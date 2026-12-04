"""Deutsche Nationalbibliothek (DNB) via SRU, MARC21-xml. Keyless, strongest for German books.

Barcode: ``num=<isbn>``. Text: CQL ``tit="..." and per="..."``. No cover and no description are
offered by the catalogue. The list price printed in field 020 $c is surfaced as ``list_price``.
"""

import re

from booklib.models.enums import Binding
from booklib.providers.abstract import HttpProvider
from booklib.providers.base import Capability, ProviderConfig
from booklib.providers.dimensions import parse_dimensions
from booklib.providers.marc import MarcRecord, parse_sru_records
from booklib.providers.normalise import barcode_of, binding_of, make_candidate
from booklib.schemas.candidate import BookCandidate

URL = "https://services.dnb.de/sru/dnb"
_PRICE = re.compile(r"\b(EUR|CHF|USD|GBP)\s*(\d+[.,]\d{2})")
_PAGES = re.compile(r"(\d{1,3}(?:\.\d{3})+|\d+)\s*(?:S\.|Seiten|p\.)")  # "1.216 S."
_SUBJECT_FIELDS = ("650", "689", "653")


def _authors(record: MarcRecord) -> list[str]:
    authors = record.subfields("100", "a") + record.coded_names("700", "aut")
    return authors or record.coded_names("700", "edt")


def _imprint(record: MarcRecord, code: str) -> str | None:
    """Publisher / date from 264 (publication, ind2=1) or the older 260."""
    return record.first("264", code, "1") or record.first("264", code) or record.first("260", code)


def _pages(record: MarcRecord) -> int | None:
    found = _PAGES.findall(record.first("300", "a") or "")
    return int(found[-1].replace(".", "")) if found else None


def _language(record: MarcRecord) -> str | None:
    return record.first("041", "a") or (record.control("008") or "")[35:38] or None


def _binding(record: MarcRecord, terms: str) -> Binding | None:
    for text in (terms, record.first("300", "a"), record.first("338", "a")):
        found = binding_of(text)
        if found not in (None, Binding.other):
            return found
    return None


def _price(terms: str) -> tuple[str, str] | tuple[None, None]:
    match = _PRICE.search(terms)
    return (match[2], match[1]) if match else (None, None)


def _subjects(record: MarcRecord) -> list[str]:
    return [s for tag in _SUBJECT_FIELDS for s in record.subfields(tag, "a")]


def _identifiers(record: MarcRecord) -> list[str]:
    return record.subfields("020", "a")


def _edition(record: MarcRecord, code: str | None) -> tuple[str | None, str]:
    """ISBN and terms of availability (020 $c: binding, price) of the edition: the scanned one,
    else the first. A record often lists hardcover and paperback, each in its own 020 field."""
    editions = [
        (found, field.get("c", "")) for field in record.fields("020")
        if (found := barcode_of(field.get("a")))
    ]  # fmt: skip
    chosen = next((e for e in editions if e[0] == code), editions[0] if editions else None)
    return chosen or (code, " ".join(record.subfields("020", "c")))


def _candidate(provider: str, record: MarcRecord, code: str | None = None) -> BookCandidate | None:
    own_code, terms = _edition(record, code)
    price, currency = _price(terms)
    idn = record.control("001")
    return make_candidate(
        provider,
        title=record.first("245", "a"),
        subtitle=record.first("245", "b"),
        authors=_authors(record),
        barcode=own_code,
        publisher=_imprint(record, "b"),
        published_date=_imprint(record, "c"),
        page_count=_pages(record),
        language=_language(record),
        categories=_subjects(record),
        binding=_binding(record, terms),
        dimensions=parse_dimensions(record.first("300", "c")),
        list_price=price,
        currency=currency,
        provider_url=f"https://d-nb.info/{idn}" if idn else None,
    )


def _best_match(records: list[MarcRecord], code: str) -> MarcRecord | None:
    for record in records:
        if code in {barcode_of(i) for i in _identifiers(record)}:
            return record
    return records[0] if records else None


class DnbProvider(HttpProvider):
    key = "dnb"
    name = "Deutsche Nationalbibliothek"
    default_priority = 40
    capabilities = frozenset({Capability.metadata, Capability.search_by_text})
    min_interval_s = 0.5

    async def _search(self, query: str, config: ProviderConfig, limit: int) -> list[MarcRecord]:
        params = {
            "version": "1.1",
            "operation": "searchRetrieve",
            "query": query,
            "recordSchema": "MARC21-xml",
            "maximumRecords": limit,
        }
        text = await self.get_text(URL, config, params=params)
        return parse_sru_records(text or "")

    async def lookup_barcode(self, code: str, config: ProviderConfig) -> BookCandidate | None:
        record = _best_match(await self._search(f"num={code}", config, 5), code)
        return _candidate(self.key, record, code) if record else None

    async def search_text(
        self, title: str, author: str | None, config: ProviderConfig
    ) -> list[BookCandidate]:
        query = f'tit="{_plain(title)}"'
        if author:
            query += f' and per="{_plain(author)}"'
        records = await self._search(query, config, 10)
        return [c for r in records if (c := _candidate(self.key, r))]


def _plain(text: str) -> str:
    return text.replace('"', " ").strip()
