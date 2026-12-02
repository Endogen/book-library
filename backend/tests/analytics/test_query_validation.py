"""Strict, agent-friendly validation: errors name the problem and list the valid keys."""

from typing import Any

import httpx

from tests.analytics.support import Q


async def post(http: httpx.AsyncClient, body: dict[str, Any]) -> httpx.Response:
    return await http.post(Q, json=body)


def errors(response: httpx.Response) -> list[dict[str, Any]]:
    return response.json()["error"]["details"]["errors"]


async def test_unknown_measure_suggests_the_right_key_and_lists_valid_ones(
    client: httpx.AsyncClient,
) -> None:
    response = await post(client, {"measures": ["pagess"]})
    assert response.status_code == 422
    error = response.json()["error"]
    assert error["code"] == "invalid_query"
    assert "unknown measure 'pagess'; did you mean 'pages'?" in error["message"]
    detail = errors(response)[0]
    assert detail["loc"] == ["measures", 0]
    assert detail["suggestion"] == "pages"
    assert {"books", "pages", "avg_rating", "spent"} <= set(detail["valid"])


async def test_unknown_dimension_and_field(client: httpx.AsyncClient) -> None:
    response = await post(
        client,
        {
            "dimensions": ["categry"],
            "filter": {"children": [{"field": "tagz", "op": "eq", "value": "x"}]},
        },
    )
    assert response.status_code == 422
    found = errors(response)
    assert "did you mean 'category'?" in found[0]["message"]
    assert found[1]["loc"] == ["filter", "children", 0, "field"]
    assert "did you mean 'tag'?" in found[1]["message"]


async def test_all_problems_are_reported_at_once(client: httpx.AsyncClient) -> None:
    response = await post(
        client,
        {"measures": ["nope"], "dimensions": ["alsonope"], "date_field": "whenever"},
    )
    assert len(errors(response)) == 3
    assert "(+2 more problems)" in response.json()["error"]["message"]


async def test_operator_must_suit_the_field_kind(client: httpx.AsyncClient) -> None:
    response = await post(
        client, {"filter": {"children": [{"field": "tag", "op": "gt", "value": 1}]}}
    )
    message = errors(response)[0]["message"]
    assert "operator 'gt' is not valid for array field 'tag'" in message
    assert "eq" in errors(response)[0]["valid"]


async def test_operand_types_and_enum_values_are_checked(client: httpx.AsyncClient) -> None:
    cases = [
        ({"field": "pages", "op": "eq", "value": "many"}, "expected a number"),
        ({"field": "pages", "op": "between", "value": [1]}, "exactly two values"),
        ({"field": "tag", "op": "in", "value": []}, "needs 1-500 values"),
        ({"field": "tag", "op": "in", "value": "t1"}, "needs a list"),
        ({"field": "added_at", "op": "gt", "value": "yesterday"}, "ISO date"),
        ({"field": "signed", "op": "eq", "value": "yes"}, "true or false"),
        ({"field": "rarity", "op": "eq", "value": "mythic"}, "valid: common, uncommon, rare"),
        ({"field": "id", "op": "eq", "value": "nope"}, "UUID"),
    ]
    for bad_rule, fragment in cases:
        response = await post(client, {"filter": {"children": [bad_rule]}})
        assert response.status_code == 422, bad_rule
        assert fragment in errors(response)[0]["message"], (bad_rule, errors(response))


async def test_nested_error_reports_its_path(client: httpx.AsyncClient) -> None:
    tree = {
        "op": "or",
        "children": [
            {"field": "tag", "op": "eq", "value": "ok"},
            {"children": [{"field": "pages", "op": "eq", "value": "x"}]},
        ],
    }
    response = await post(client, {"filter": tree})
    assert errors(response)[0]["loc"] == ["filter", "children", 1, "children", 0, "value"]


async def test_filter_depth_is_limited(client: httpx.AsyncClient) -> None:
    tree: dict[str, Any] = {"children": []}
    for _ in range(8):
        tree = {"children": [tree]}
    response = await post(client, {"filter": tree})
    assert "nested deeper than 6" in errors(response)[0]["message"]


async def test_compare_needs_a_date_range(client: httpx.AsyncClient) -> None:
    response = await post(client, {"compare": "previous_period"})
    assert "needs a date_range" in errors(response)[0]["message"]
    response = await post(client, {"compare": "previous_year", "date_range": "all"})
    assert response.status_code == 422


async def test_sort_must_reference_selected_keys(client: httpx.AsyncClient) -> None:
    response = await post(client, {"measures": ["books"], "sort": [{"by": "pages"}]})
    assert "cannot sort by 'pages'" in errors(response)[0]["message"]
    assert errors(response)[0]["valid"] == ["books"]


async def test_bucket_overrides_only_for_bucketed_dimensions_in_the_query(
    client: httpx.AsyncClient,
) -> None:
    override = {"size": 100}
    response = await post(client, {"dimensions": ["tag"], "bucket_overrides": {"tag": override}})
    assert "unknown bucketable dimension 'tag'" in errors(response)[0]["message"]
    response = await post(client, {"dimensions": ["tag"], "bucket_overrides": {"pages": override}})
    assert "not in dimensions" in errors(response)[0]["message"]
    bad = {"size": 10, "edges": [1, 2]}
    response = await post(client, {"dimensions": ["pages"], "bucket_overrides": {"pages": bad}})
    assert response.status_code == 422
    assert response.json()["error"]["code"] == "validation_error"


async def test_structural_errors_use_the_standard_validation_envelope(
    client: httpx.AsyncClient,
) -> None:
    for body in (
        {"measures": []},
        {"limit": 0},
        {"time_grain": "decade"},
        {"unexpected": 1},
        {"date_range": {"from": "2024-05-01", "to": "2024-04-01"}},
        {"dimensions": ["a", "b", "c", "d"]},
    ):
        response = await post(client, body)
        assert response.status_code == 422, body
        assert response.json()["error"]["code"] == "validation_error"


async def test_duplicate_keys_are_rejected(client: httpx.AsyncClient) -> None:
    response = await post(client, {"measures": ["books", "books"]})
    assert "duplicate measure 'books'" in errors(response)[0]["message"]
