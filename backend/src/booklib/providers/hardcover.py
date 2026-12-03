"""Hardcover (GraphQL, bearer token): metadata plus community rating and summary.

Barcode: ``editions`` filtered by ISBN-13/10 with the parent ``book`` for description, rating and
genre tags. Text: the ``search`` query (Typesense hits). Schema per the public docs.
"""

import json
from typing import Any

from booklib.providers.abstract import HttpProvider
from booklib.providers.base import Capability, ConfigField, ProviderConfig
from booklib.providers.http import ProviderError
from booklib.providers.normalise import make_candidate
from booklib.schemas.candidate import BookCandidate

URL = "https://api.hardcover.app/v1/graphql"
SITE = "https://hardcover.app/books"

EDITION_QUERY = """
query LookupEdition($isbn: String!) {
  editions(
    where: {_or: [{isbn_13: {_eq: $isbn}}, {isbn_10: {_eq: $isbn}}]}
    order_by: {users_count: desc}
    limit: 1
  ) {
    title subtitle pages release_date isbn_10 isbn_13 edition_format
    language { code2 }
    publisher { name }
    image { url }
    book {
      slug title description rating ratings_count release_year cached_tags cached_contributors
      contributions(where: {contributor_role: {slug: {_eq: "author"}}}) { author { name } }
      image { url }
    }
  }
}
"""
SEARCH_QUERY = """
query SearchBooks($query: String!) {
  search(query: $query, query_type: "Book", per_page: 10, page: 1) { results }
}
"""


def _names(book: dict[str, Any]) -> list[str]:
    direct = [c["author"]["name"] for c in book.get("contributions") or [] if _has_name(c)]
    cached = [
        c["author"]["name"]
        for c in book.get("cached_contributors") or []
        if _has_name(c) and not c.get("contribution")
    ]
    return direct or cached


def _has_name(contribution: Any) -> bool:
    author = contribution.get("author") if isinstance(contribution, dict) else None
    return isinstance(author, dict) and bool(author.get("name"))


def _genres(book: dict[str, Any]) -> list[str]:
    tags = (book.get("cached_tags") or {}).get("Genre") or []
    return [t["tag"] for t in tags if isinstance(t, dict) and t.get("tag")]


def _image(*holders: dict[str, Any] | None) -> str | None:
    return next(
        (h["image"]["url"] for h in holders if h and (h.get("image") or {}).get("url")), None
    )


def _candidate(provider: str, edition: dict[str, Any]) -> BookCandidate | None:
    book = edition.get("book") or {}
    slug = book.get("slug")
    return make_candidate(
        provider,
        title=edition.get("title") or book.get("title"),
        subtitle=edition.get("subtitle") or book.get("subtitle"),
        authors=_names(book),
        barcode=edition.get("isbn_13"),
        isbn10=edition.get("isbn_10"),
        publisher=(edition.get("publisher") or {}).get("name"),
        published_date=edition.get("release_date") or book.get("release_year"),
        page_count=edition.get("pages"),
        language=(edition.get("language") or {}).get("code2"),
        summary=book.get("description"),
        categories=_genres(book),
        binding=edition.get("edition_format"),
        cover_url=_image(edition, book),
        provider_url=f"{SITE}/{slug}" if slug else None,
        community_rating=book.get("rating"),
        community_ratings_count=book.get("ratings_count"),
    )


def _hit_candidate(provider: str, doc: dict[str, Any]) -> BookCandidate | None:
    slug = doc.get("slug")
    return make_candidate(
        provider,
        title=doc.get("title"),
        subtitle=doc.get("subtitle"),
        authors=doc.get("author_names"),
        published_date=doc.get("release_year"),
        page_count=doc.get("pages"),
        summary=doc.get("description"),
        categories=doc.get("genres"),
        cover_url=_image(doc),
        provider_url=f"{SITE}/{slug}" if slug else None,
        community_rating=doc.get("rating"),
        community_ratings_count=doc.get("ratings_count"),
    )


def _bearer(token: str) -> str:
    token = token.strip()
    return token if token.lower().startswith("bearer ") else f"Bearer {token}"


def _graphql_error(data: dict[str, Any]) -> ProviderError | None:
    errors = data.get("errors")
    if not errors:
        return None
    first = errors[0] if isinstance(errors, list) and errors else errors
    message = first.get("message") if isinstance(first, dict) else str(first)
    return ProviderError(f"Hardcover rejected the request: {str(message)[:200]}")


class HardcoverProvider(HttpProvider):
    key = "hardcover"
    name = "Hardcover"
    default_priority = 30
    capabilities = frozenset({Capability.metadata, Capability.cover, Capability.search_by_text})
    config_schema = (ConfigField("api_token", "API token", secret=True, required=True),)
    min_interval_s = 1.0  # Hardcover allows 60 requests per minute

    async def _query(
        self, query: str, variables: dict[str, Any], config: ProviderConfig
    ) -> dict[str, Any]:
        data = await self.post_json(
            URL,
            config,
            json_body={"query": query, "variables": variables},
            headers={
                "authorization": _bearer(str(config["api_token"])),
                "content-type": "application/json",
            },
        )
        if not isinstance(data, dict):
            raise ProviderError("The provider answered with an unexpected document")
        if error := _graphql_error(data):
            raise error
        return data.get("data") or {}

    async def lookup_barcode(self, code: str, config: ProviderConfig) -> BookCandidate | None:
        data = await self._query(EDITION_QUERY, {"isbn": code}, config)
        editions = data.get("editions") or []
        return _candidate(self.key, editions[0]) if editions else None

    async def search_text(
        self, title: str, author: str | None, config: ProviderConfig
    ) -> list[BookCandidate]:
        query = f"{title} {author}" if author else title
        data = await self._query(SEARCH_QUERY, {"query": query}, config)
        results = (data.get("search") or {}).get("results") or {}
        if isinstance(results, str):
            results = json.loads(results)
        docs = [hit.get("document") or {} for hit in results.get("hits") or []]
        return [c for d in docs if (c := _hit_candidate(self.key, d))]
