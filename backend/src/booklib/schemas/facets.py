from pydantic import BaseModel


class FacetCount(BaseModel):
    value: str
    count: int


class Facets(BaseModel):
    tags: list[FacetCount]
    categories: list[FacetCount]
    authors: list[FacetCount]
    languages: list[FacetCount]
    publishers: list[FacetCount]
