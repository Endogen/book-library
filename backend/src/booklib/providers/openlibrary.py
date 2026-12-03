"""Open Library (keyless). Default provider.

Barcode: ``/api/books?jscmd=data`` (title, authors, publisher, pages, subjects, cover) enriched
best-effort with the edition record (language, binding) and its work (description).
Text: ``/search.json`` (work level, so no barcode is guessed for those candidates).
"""

import re
from typing import Any

from booklib.providers.abstract import HttpProvider
from booklib.providers.base import Capability, ProviderConfig
from booklib.providers.dimensions import parse_dimensions
from booklib.providers.http import ProviderError
from booklib.providers.normalise import make_candidate
from booklib.schemas.candidate import BookCandidate

BASE = "https://openlibrary.org"
_FOOTER = re.compile(r"\n\s*-{3,}\s*(?:\n|$)")  # descriptions end with '---' + link lists
_SEARCH_FIELDS = "key,title,subtitle,author_name,cover_i,language,publisher,number_of_pages_median"


def _names(items: Any) -> list[str]:
    return [i["name"] for i in items or [] if isinstance(i, dict) and i.get("name")]


def _description(work: dict[str, Any]) -> str | None:
    value = work.get("description")
    text = value.get("value") if isinstance(value, dict) else value
    if not isinstance(text, str):
        return None
    return _FOOTER.split(text.replace("\r\n", "\n"), maxsplit=1)[0].strip() or None


def _first(values: Any) -> Any:
    return values[0] if isinstance(values, list) and values else None


def _language_of(edition: dict[str, Any]) -> str | None:
    language = _first(edition.get("languages"))
    return language.get("key") if isinstance(language, dict) else None


def _subject_names(entry: dict[str, Any]) -> list[str]:
    return _names(entry.get("subjects"))


class OpenLibraryProvider(HttpProvider):
    key = "openlibrary"
    name = "Open Library"
    default_priority = 10
    capabilities = frozenset({Capability.metadata, Capability.cover, Capability.search_by_text})
    min_interval_s = 0.2

    async def lookup_barcode(self, code: str, config: ProviderConfig) -> BookCandidate | None:
        data = await self.get_json(
            f"{BASE}/api/books",
            config,
            params={"bibkeys": f"ISBN:{code}", "format": "json", "jscmd": "data"},
        )
        entry = (data or {}).get(f"ISBN:{code}")
        if not entry:
            return None
        edition = await self._best_effort(entry.get("key"), config)
        work_key = (_first(edition.get("works")) or {}).get("key")
        work = await self._best_effort(work_key, config)
        return self._candidate(code, entry, edition, work)

    async def _best_effort(self, path: str | None, config: ProviderConfig) -> dict[str, Any]:
        """Enrichment must never lose the basic record."""
        if not path:
            return {}
        try:
            data = await self.get_json(f"{BASE}{path}.json", config, allow_404=True)
        except ProviderError:
            return {}
        return data if isinstance(data, dict) else {}

    def _candidate(
        self, code: str, entry: dict[str, Any], edition: dict[str, Any], work: dict[str, Any]
    ) -> BookCandidate | None:
        cover = entry.get("cover") or {}
        identifiers = entry.get("identifiers") or {}
        url = entry.get("url")
        return make_candidate(
            self.key,
            title=entry.get("title"),
            subtitle=entry.get("subtitle"),
            authors=_names(entry.get("authors")),
            barcode=code,
            isbn10=_first(identifiers.get("isbn_10")),
            publisher=_first(_names(entry.get("publishers"))),
            published_date=entry.get("publish_date"),
            page_count=entry.get("number_of_pages") or entry.get("pagination"),
            language=_language_of(edition),
            summary=_description(work),
            categories=_subject_names(entry),
            binding=edition.get("physical_format"),
            dimensions=parse_dimensions(edition.get("physical_dimensions")),
            cover_url=cover.get("large") or cover.get("medium"),
            provider_url=url.replace("http://", "https://", 1) if url else None,
        )

    async def search_text(
        self, title: str, author: str | None, config: ProviderConfig
    ) -> list[BookCandidate]:
        params = {"title": title, "limit": 10, "fields": _SEARCH_FIELDS}
        if author:
            params["author"] = author
        data = await self.get_json(f"{BASE}/search.json", config, params=params)
        docs = (data or {}).get("docs") or []
        return [c for doc in docs if (c := self._search_candidate(doc))]

    def _search_candidate(self, doc: dict[str, Any]) -> BookCandidate | None:
        cover_id = doc.get("cover_i")
        return make_candidate(
            self.key,
            title=doc.get("title"),
            subtitle=doc.get("subtitle"),
            authors=doc.get("author_name"),
            publisher=_first(doc.get("publisher")),
            # no published_date: first_publish_year is the WORK's year, not this edition's
            page_count=doc.get("number_of_pages_median"),
            language=_first(doc.get("language")),
            cover_url=f"https://covers.openlibrary.org/b/id/{cover_id}-L.jpg" if cover_id else None,
            provider_url=f"{BASE}{doc['key']}" if doc.get("key") else None,
        )
