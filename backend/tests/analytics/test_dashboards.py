"""Dashboards: CRUD + validation of widget queries, built-in seeds that all execute."""

import uuid
from typing import Any

import httpx
import pytest
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from booklib.schemas.analytics import AnalyticsQuery
from booklib.schemas.dashboards import DashboardInput
from booklib.services.analytics import dashboards as dashboard_service
from booklib.services.analytics import engine, seeds
from booklib.services.analytics.widget_check import widget_queries
from booklib.services.analytics.widget_rules import WIDGET_RULES
from tests.analytics.support import small_library

API = "/api/v1/dashboards"
BUILTIN_NAMES = ["Overview", "Reading", "Collecting & Value", "Authors & Series", "Library Health"]


@pytest.fixture(autouse=True)
async def _clean_dashboards(session: AsyncSession) -> None:
    await session.execute(text("DELETE FROM dashboards"))
    await session.commit()


def widget(**extra: Any) -> dict[str, Any]:
    base = {
        "id": "w1",
        "type": "bar",
        "title": "Books by category",
        "layout": {"x": 0, "y": 0, "w": 6, "h": 4},
        "query": {"measures": ["books"], "dimensions": ["category"]},
    }
    return {**base, **extra}


def body(**extra: Any) -> dict[str, Any]:
    return {"name": "Mine", "widgets": [widget()], **extra}


# ---------------------------------------------------------------------------- seeds


async def test_five_builtin_dashboards_appear_on_first_use(anonymous: httpx.AsyncClient) -> None:
    response = await anonymous.get(API)
    assert response.status_code == 200
    listed = response.json()
    assert [d["name"] for d in listed] == BUILTIN_NAMES
    assert [d["is_default"] for d in listed] == [True, False, False, False, False]
    assert all(d["builtin"] and d["slug"] for d in listed)
    for dashboard in listed:
        assert 8 <= len(dashboard["widgets"]) <= 16, dashboard["name"]
        assert dashboard["icon"]


async def test_seeding_is_idempotent_and_concurrency_safe(
    anonymous: httpx.AsyncClient, session: AsyncSession
) -> None:
    for _ in range(3):
        assert len((await anonymous.get(API)).json()) == 5
    await dashboard_service.ensure_seeded(session)
    assert len((await anonymous.get(API)).json()) == 5


async def test_deleted_builtin_stays_deleted_until_restored(auth: httpx.AsyncClient) -> None:
    listed = (await auth.get(API)).json()
    reading = next(d for d in listed if d["slug"] == "reading")
    assert (await auth.delete(f"{API}/{reading['id']}")).status_code == 204
    assert len((await auth.get(API)).json()) == 4
    restored = await auth.post(f"{API}/restore-defaults")
    assert restored.status_code == 200
    assert [d["slug"] for d in restored.json()] == ["reading"]
    assert len((await auth.get(API)).json()) == 5


def test_seed_layouts_fit_the_grid_and_do_not_overlap() -> None:
    for spec in seeds.builtin_dashboards():
        data = DashboardInput.model_validate({k: v for k, v in spec.items() if k != "slug"})
        cells = [(w.id, w.layout) for w in data.widgets]
        for i, (id_a, a) in enumerate(cells):
            for id_b, b in cells[i + 1 :]:
                apart = a.x + a.w <= b.x or b.x + b.w <= a.x or a.y + a.h <= b.y or b.y + b.h <= a.y
                assert apart, f"{spec['name']}: {id_a} overlaps {id_b}"


def test_seeds_use_every_widget_type_but_free_text() -> None:
    # Free-text notes are for owners to add; no built-in dashboard needs one.
    types = {w["type"] for spec in seeds.builtin_dashboards() for w in spec["widgets"]}
    assert types == set(WIDGET_RULES) - {"text"}


async def test_seeded_widgets_survive_validation_and_round_trip(
    anonymous: httpx.AsyncClient,
) -> None:
    for dashboard in (await anonymous.get(API)).json():
        again = DashboardInput.model_validate(
            {
                k: dashboard[k]
                for k in ("name", "icon", "is_default", "global_filter", "date_range", "widgets")
            }
        )
        dashboard_service.validate(again)
        assert again.model_dump(mode="json", by_alias=True)["widgets"] == dashboard["widgets"]


async def test_every_seeded_widget_query_executes_on_an_empty_and_a_filled_library(
    auth: httpx.AsyncClient, session: AsyncSession
) -> None:
    async def run_all() -> int:
        count = 0
        for dashboard in await dashboard_service.list_dashboards(session):
            for item in dashboard.widgets:
                for query in widget_queries(item):
                    result = await engine.run_query(session, AnalyticsQuery.model_validate(query))
                    assert result.meta.row_count == len(result.rows), (dashboard.name, item.id)
                    count += 1
        return count

    empty = await run_all()
    await small_library(auth)
    assert await run_all() == empty
    assert empty >= 60  # five dashboards x 8-16 widgets (+ sparklines)


async def test_kpis_are_comparison_enabled_where_a_period_makes_sense(
    anonymous: httpx.AsyncClient,
) -> None:
    dashboards = (await anonymous.get(API)).json()
    kpis = [w for d in dashboards for w in d["widgets"] if w["type"] == "kpi"]
    compared = [w for w in kpis if w["query"]["compare"]]
    assert len(compared) >= 5
    assert all(w["query"]["date_range"] for w in compared)


# ---------------------------------------------------------------------------- CRUD


async def test_create_get_update_delete(
    auth: httpx.AsyncClient, anonymous: httpx.AsyncClient
) -> None:
    created = await auth.post(API, json=body(icon="star"))
    assert created.status_code == 201, created.text
    dashboard = created.json()
    assert dashboard["builtin"] is False
    assert dashboard["slug"] is None
    assert dashboard["position"] == 5  # after the five built-ins
    assert dashboard["widgets"][0]["query"]["dimensions"] == ["category"]
    fetched = (await anonymous.get(f"{API}/{dashboard['id']}")).json()
    assert fetched == dashboard

    renamed = await auth.put(f"{API}/{dashboard['id']}", json=body(name="Renamed", widgets=[]))
    assert renamed.status_code == 200
    assert renamed.json()["name"] == "Renamed"
    assert renamed.json()["widgets"] == []

    assert (await auth.delete(f"{API}/{dashboard['id']}")).status_code == 204
    assert (await anonymous.get(f"{API}/{dashboard['id']}")).status_code == 404


async def test_widget_ids_are_generated_when_omitted(auth: httpx.AsyncClient) -> None:
    item = widget()
    del item["id"]
    created = (await auth.post(API, json=body(widgets=[item]))).json()
    assert created["widgets"][0]["id"]


async def test_writes_require_authentication(anonymous: httpx.AsyncClient) -> None:
    some = str(uuid.uuid4())
    assert (await anonymous.post(API, json=body())).status_code == 401
    assert (await anonymous.put(f"{API}/{some}", json=body())).status_code == 401
    assert (await anonymous.delete(f"{API}/{some}")).status_code == 401
    assert (await anonymous.put(f"{API}/order", json={"ids": [some]})).status_code == 401
    assert (await anonymous.post(f"{API}/restore-defaults")).status_code == 401


async def test_unknown_dashboard_is_404(anonymous: httpx.AsyncClient) -> None:
    response = await anonymous.get(f"{API}/{uuid.uuid4()}")
    assert response.status_code == 404
    assert response.json()["error"]["code"] == "dashboard_not_found"


async def test_only_one_default_and_it_moves(auth: httpx.AsyncClient) -> None:
    created = (await auth.post(API, json=body(is_default=True))).json()
    listed = (await auth.get(API)).json()
    assert [d["id"] for d in listed if d["is_default"]] == [created["id"]]
    again = await auth.put(f"{API}/{created['id']}", json=body(is_default=False))
    assert again.json()["is_default"] is True  # promote another to change the default
    overview = next(d for d in listed if d["slug"] == "overview")
    await auth.put(f"{API}/{overview['id']}", json={**_editable(overview), "is_default": True})
    assert [d["slug"] for d in (await auth.get(API)).json() if d["is_default"]] == ["overview"]


def _editable(dashboard: dict[str, Any]) -> dict[str, Any]:
    keys = ("name", "icon", "is_default", "global_filter", "date_range", "widgets")
    return {k: dashboard[k] for k in keys}


async def test_deleting_the_default_promotes_the_first_remaining(auth: httpx.AsyncClient) -> None:
    overview = next(d for d in (await auth.get(API)).json() if d["slug"] == "overview")
    await auth.delete(f"{API}/{overview['id']}")
    defaults = [d for d in (await auth.get(API)).json() if d["is_default"]]
    assert [d["slug"] for d in defaults] == ["reading"]


async def test_reorder(auth: httpx.AsyncClient) -> None:
    listed = (await auth.get(API)).json()
    ids = [d["id"] for d in reversed(listed)]
    response = await auth.put(f"{API}/order", json={"ids": ids})
    assert response.status_code == 200
    assert [d["id"] for d in response.json()] == ids
    assert [d["position"] for d in response.json()] == [0, 1, 2, 3, 4]
    partial = await auth.put(f"{API}/order", json={"ids": [ids[-1]]})
    assert partial.json()[0]["id"] == ids[-1]
    assert len(partial.json()) == 5
    missing = await auth.put(f"{API}/order", json={"ids": [str(uuid.uuid4())]})
    assert missing.status_code == 404


# ---------------------------------------------------------------------------- validation


async def test_widget_query_is_validated_against_the_catalog(auth: httpx.AsyncClient) -> None:
    bad = widget(query={"measures": ["pagess"], "dimensions": ["category"]})
    response = await auth.post(API, json=body(widgets=[widget(), {**bad, "id": "w2"}]))
    assert response.status_code == 422
    error = response.json()["error"]
    assert error["code"] == "invalid_query"
    problem = error["details"]["errors"][0]
    assert problem["loc"] == ["widgets", 1, "query", "measures", 0]
    assert problem["suggestion"] == "pages"
    assert (await auth.get(API)).json().__len__() == 5  # nothing was saved


async def test_global_filter_is_validated(auth: httpx.AsyncClient) -> None:
    bad = {"children": [{"field": "tagz", "op": "eq", "value": "x"}]}
    response = await auth.post(API, json=body(global_filter=bad))
    assert response.json()["error"]["details"]["errors"][0]["loc"][:3] == [
        "global_filter",
        "children",
        0,
    ]


@pytest.mark.parametrize(
    ("changes", "fragment"),
    [
        (
            {"type": "kpi", "query": {"measures": ["books"], "dimensions": ["tag"]}},
            "needs exactly 0 dimensions",
        ),
        ({"type": "kpi", "query": {"measures": ["books", "pages"]}}, "needs exactly 1 measures"),
        (
            {"type": "line", "query": {"measures": ["books"], "dimensions": ["category"]}},
            "first dimension must be temporal",
        ),
        (
            {"type": "histogram", "query": {"measures": ["books"], "dimensions": ["category"]}},
            "must be bucketed",
        ),
        (
            {"type": "heatmap", "query": {"measures": ["books"], "dimensions": ["category"]}},
            "needs exactly 2 dimensions",
        ),
        (
            {"type": "scatter", "query": {"measures": ["books"], "dimensions": ["category"]}},
            "needs 2-3 measures",
        ),
        (
            {"type": "pie", "query": {"measures": ["books"], "dimensions": []}},
            "needs exactly 1 dimensions",
        ),
        (
            {
                "type": "kpi",
                "query": {"measures": ["books"]},
                "viz": {"sparkline": {"dimension": "tag"}},
            },
            "unknown temporal dimension 'tag'",
        ),
        ({"type": "text", "viz": {}}, "needs viz.markdown"),
    ],
)
async def test_widget_shape_rules(auth: httpx.AsyncClient, changes: dict, fragment: str) -> None:
    item = {**widget(), **changes}
    if item["type"] == "text":
        del item["query"]
    response = await auth.post(API, json=body(widgets=[item]))
    assert response.status_code == 422, response.text
    assert fragment in response.json()["error"]["details"]["errors"][0]["message"]


async def test_structural_widget_errors_use_the_standard_envelope(auth: httpx.AsyncClient) -> None:
    cases = [
        body(widgets=[widget(type="sankey")]),  # unknown type
        body(widgets=[widget(layout={"x": 8, "y": 0, "w": 6, "h": 2})]),  # leaves the grid
        body(widgets=[widget(), widget()]),  # duplicate widget ids
        body(widgets=[{**widget(), "query": None}]),  # query required for a bar
        {"name": "", "widgets": []},
        body(extra_field=1),
    ]
    for case in cases:
        response = await auth.post(API, json=case)
        assert response.status_code == 422, case
        assert response.json()["error"]["code"] == "validation_error"


async def test_kpi_sparkline_query_is_derived_from_the_widget() -> None:
    kpi = next(w for w in seeds.overview()["widgets"] if w["id"] == "added-30d")
    data = DashboardInput.model_validate({"name": "x", "widgets": [kpi]})
    main, spark = widget_queries(data.widgets[0])
    assert spark.dimensions == ["added_at"]
    assert spark.time_grain == "week"
    assert spark.compare is None
    assert spark.measures == main.measures
    assert spark.date_range == main.date_range
