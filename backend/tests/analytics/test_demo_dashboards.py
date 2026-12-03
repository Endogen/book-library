"""Every built-in dashboard against the real 64-book demo library (``scripts/seed_demo.py``).

Run with ``-s`` to print each widget's headline numbers for eyeballing.
"""

import sys
from pathlib import Path
from typing import Any

import httpx
import pytest
from sqlalchemy.ext.asyncio import AsyncSession

SCRIPTS = Path(__file__).resolve().parents[3] / "scripts"
sys.path.insert(0, str(SCRIPTS))

from seed_demo import seed  # noqa: E402  (script lives outside the package)

from booklib.schemas.analytics import AnalyticsQuery  # noqa: E402
from booklib.services.analytics import dashboards as dashboard_service  # noqa: E402
from booklib.services.analytics import engine  # noqa: E402
from booklib.services.analytics.widget_check import widget_queries  # noqa: E402

API = "/api/v1"


@pytest.fixture
async def demo(pg_url: str, anonymous: httpx.AsyncClient) -> httpx.AsyncClient:
    assert await seed(pg_url) >= 55
    return anonymous


def summary(widget: Any, result: Any) -> str:
    totals = {k: v for k, v in result.totals.items() if v}
    first = result.rows[0] if result.rows else None
    return (
        f"  [{widget.type:>11}] {widget.title[:34]:<34} rows={len(result.rows):<3} "
        f"totals={totals} first={first}"
    )


async def test_every_builtin_widget_runs_on_the_demo_library_and_shows_something(
    demo: httpx.AsyncClient, session: AsyncSession
) -> None:
    dashboards = await dashboard_service.list_dashboards(session)
    assert [d.name for d in dashboards] == [
        "Overview",
        "Reading",
        "Collecting & Value",
        "Authors & Series",
        "Library Health",
    ]
    executed = 0
    for dashboard in dashboards:
        print(f"\n== {dashboard.name} ({len(dashboard.widgets)} widgets)")
        for item in dashboard.widgets:
            for query in widget_queries(item):
                result = await engine.run_query(session, AnalyticsQuery.model_validate(query))
                executed += 1
                print(summary(item, result))
                assert result.rows or item.type == "kpi" or dashboard.name == "Library Health", (
                    item.title
                )
    assert executed >= 60


async def test_demo_headline_numbers_are_coherent(
    demo: httpx.AsyncClient, auth: httpx.AsyncClient
) -> None:
    async def totals(http: httpx.AsyncClient, **body: Any) -> Any:
        response = await http.post(f"{API}/analytics/query", json=body)
        assert response.status_code == 200, response.text
        return response.json()

    overview = (await totals(demo, measures=["books", "books_read", "unread_books"]))["totals"]
    total = (await demo.get(f"{API}/books", params={"limit": 1})).json()["total"]
    assert overview["books"] == total
    assert overview["books_read"] + overview["unread_books"] <= total
    assert (await totals(auth, measures=["files"]))["totals"]["files"] == 5  # owner-only figure
    by_language = await totals(demo, measures=["books"], dimensions=["language"])
    assert sum(row["books"] for row in by_language["rows"]) == total
    health = (await demo.get(f"{API}/analytics/health")).json()
    assert 0 <= health["score"] <= 100
    insights = (await demo.get(f"{API}/analytics/insights", params={"limit": 20})).json()
    assert insights["total_books"] == total
    assert len(insights["items"]) >= 5
    for insight in insights["items"]:
        print(f"  insight {insight['priority']:>3} {insight['id']:<24} {insight['text']}")
    print(f"  health score {health['score']}:", {c["key"]: c["count"] for c in health["checks"]})
    first = insights["items"][0]["filter"]
    drilled = await demo.post(f"{API}/analytics/books", json={"filter": first})
    assert drilled.status_code == 200
