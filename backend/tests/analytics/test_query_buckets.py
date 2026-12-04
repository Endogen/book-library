"""Numeric bucketing: fixed steps, auto-sizing, overrides, edge values, gap-filled histograms."""

from typing import Any

import httpx
import pytest

from tests.analytics.support import D, by, query, small_library


@pytest.fixture
async def library(auth: httpx.AsyncClient) -> dict[str, dict[str, Any]]:
    return await small_library(auth)


def labels(result: dict[str, Any], dim: str) -> list[str]:
    return [row[dim] for row in result["rows"]]


async def test_rating_uses_half_point_steps_and_fills_empty_buckets(
    auth: httpx.AsyncClient, library: Any
) -> None:
    result = await query(auth, measures=["books"], dimensions=["rating"])
    # ratings: A1 4.0, A2 5.0, A4 3.0, A3 unrated
    assert labels(result, "rating") == ["3.0", "3.5", "4.0", "4.5", "5.0", "Unknown"]
    assert [r["books"] for r in result["rows"]] == [1, 0, 1, 0, 1, 1]


async def test_pages_are_auto_sized_from_the_data(auth: httpx.AsyncClient, library: Any) -> None:
    result = await query(auth, measures=["books"], dimensions=["pages"])
    # pages 100, 250, 300 -> span 200 -> nice step 50
    assert labels(result, "pages") == [
        f"100{D}149",
        f"150{D}199",
        f"200{D}249",
        f"250{D}299",
        f"300{D}349",
        "Unknown",
    ]
    assert [r["books"] for r in result["rows"]] == [1, 0, 0, 1, 1, 1]
    assert result["totals"]["books"] == 4


async def test_size_override(auth: httpx.AsyncClient, library: Any) -> None:
    result = await query(
        auth,
        measures=["books", "spent"],
        dimensions=["pages"],
        bucket_overrides={"pages": {"size": 100}},
    )
    assert by(result, "pages", "books") == {
        f"100{D}199": 1,
        f"200{D}299": 1,
        f"300{D}399": 1,
        "Unknown": 1,
    }
    assert by(result, "pages", "spent")[f"300{D}399"] == 30


async def test_edges_override_with_open_ends_and_edge_values(
    auth: httpx.AsyncClient, library: Any
) -> None:
    edges = {"pages": {"edges": [100, 250]}}
    result = await query(auth, measures=["books"], dimensions=["pages"], bucket_overrides=edges)
    # 100 sits exactly on the first edge -> [100, 250); 250 and 300 are >= the last edge
    assert by(result, "pages", "books") == {f"100{D}250": 1, "250+": 2, "Unknown": 1}
    low = await query(
        auth,
        measures=["books"],
        dimensions=["pages"],
        bucket_overrides={"pages": {"edges": [150, 280]}},
    )
    assert by(low, "pages", "books") == {
        "< 150": 1,
        f"150{D}280": 1,
        "280+": 1,
        "Unknown": 1,
    }


async def test_price_buckets_cover_the_range(auth: httpx.AsyncClient, library: Any) -> None:
    result = await query(
        auth,
        measures=["books"],
        dimensions=["price"],
        bucket_overrides={"price": {"size": 10}},
    )
    # prices 10, 20, 30 and one unpriced; width 10 -> [10,20) [20,30) [30,40)
    assert by(result, "price", "books") == {
        f"10{D}20": 1,
        f"20{D}30": 1,
        f"30{D}40": 1,
        "Unknown": 1,
    }


async def test_published_year_and_decade_fill_gaps(
    auth: httpx.AsyncClient, library: dict[str, dict[str, Any]]
) -> None:
    for title, date in {"A1": "1983-05", "A2": "1999", "A4": "1985-01-02"}.items():
        response = await auth.patch(
            f"/api/v1/books/{library[title]['id']}", json={"published_date": date}
        )
        assert response.status_code == 200
    decades = await query(auth, measures=["books"], dimensions=["published_decade"])
    assert by(decades, "published_decade", "books") == {"1980s": 2, "1990s": 1, "Unknown": 1}
    years = await query(auth, measures=["books"], dimensions=["published_year"])
    assert labels(years, "published_year")[0] == "1983"
    assert len(years["rows"]) == 17 + 1  # 1983..1999 inclusive, plus Unknown


async def test_an_ancient_outlier_does_not_zero_fill_two_thousand_years(
    auth: httpx.AsyncClient, library: dict[str, dict[str, Any]]
) -> None:
    for title, date in {"A1": "0180", "A2": "1999", "A4": "1985"}.items():
        response = await auth.patch(
            f"/api/v1/books/{library[title]['id']}", json={"published_date": date}
        )
        assert response.status_code == 200, response.text
    decades = await query(auth, measures=["books"], dimensions=["published_decade"])
    assert by(decades, "published_decade", "books") == {
        "180s": 1,
        "1980s": 1,
        "1990s": 1,
        "Unknown": 1,
    }  # only observed decades: the span is too wide to fill sensibly


async def test_decade_drill_values_are_whole_numbers_for_observed_and_filled_rows(
    auth: httpx.AsyncClient, library: dict[str, dict[str, Any]]
) -> None:
    for title, date in {"A1": "1983", "A2": "2005", "A4": "1985"}.items():
        response = await auth.patch(
            f"/api/v1/books/{library[title]['id']}", json={"published_date": date}
        )
        assert response.status_code == 200
    decades = await query(auth, measures=["books"], dimensions=["published_decade"])
    known = [
        d
        for r, d in zip(decades["rows"], decades["drill"], strict=True)
        if r["published_decade"] != "Unknown"
    ]
    assert [r["published_decade"] for r in decades["rows"]][:3] == ["1980s", "1990s", "2000s"]
    values = [d["children"][0]["value"] for d in known]
    assert values == [1980, 1990, 2000]  # 1990 is gap-filled, 1980 and 2000 were observed
    assert all(type(v) is int for v in values)
