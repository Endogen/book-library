"""API tokens (bearer auth) and public/auth-gated application settings."""

import httpx
import pytest

TOKENS = "/api/v1/tokens"
SETTINGS = "/api/v1/settings"


async def test_tokens_require_login(client: httpx.AsyncClient) -> None:
    assert (await client.get(TOKENS)).status_code == 401
    assert (await client.post(TOKENS, json={"name": "x"})).status_code == 401
    assert (
        await client.delete(f"{TOKENS}/00000000-0000-0000-0000-000000000000")
    ).status_code == 401


async def test_token_plaintext_is_shown_once_and_works_as_bearer(
    auth: httpx.AsyncClient, anonymous: httpx.AsyncClient
) -> None:
    created = await auth.post(TOKENS, json={"name": "claude desktop"})
    assert created.status_code == 201
    body = created.json()
    assert body["token"].startswith("cdx_")
    assert body["name"] == "claude desktop"

    listed = (await auth.get(TOKENS)).json()
    assert [t["name"] for t in listed] == ["claude desktop"]
    assert "token" not in listed[0]
    assert listed[0]["last_used_at"] is None

    headers = {"Authorization": f"Bearer {body['token']}"}
    bad = await anonymous.get(TOKENS, headers={"Authorization": "Bearer cdx_wrong"})
    assert bad.status_code == 401
    me = (await anonymous.get("/api/v1/auth/me", headers=headers)).json()
    assert me["authenticated"] is True
    assert (
        await anonymous.put(SETTINGS, json={"currency": "CHF"}, headers=headers)
    ).status_code == 200

    assert (await auth.get(TOKENS)).json()[0]["last_used_at"] is not None


async def test_token_management_needs_a_browser_session_not_a_bearer_token(
    auth: httpx.AsyncClient, anonymous: httpx.AsyncClient
) -> None:
    """A leaked agent token must not be able to mint, list or revoke other tokens."""
    created = (await auth.post(TOKENS, json={"name": "agent"})).json()
    bearer = {"Authorization": f"Bearer {created['token']}"}
    other = f"{TOKENS}/{created['id']}"
    for response in (
        await anonymous.get(TOKENS, headers=bearer),
        await anonymous.post(TOKENS, json={"name": "persistence"}, headers=bearer),
        await anonymous.delete(other, headers=bearer),
    ):
        assert response.status_code == 403
        assert response.json()["error"]["code"] == "session_required"
    assert len((await auth.get(TOKENS)).json()) == 1  # nothing was created, nothing revoked
    assert (await auth.delete(other)).status_code == 204  # the session still can


async def test_revoked_token_stops_working(
    auth: httpx.AsyncClient, anonymous: httpx.AsyncClient
) -> None:
    created = (await auth.post(TOKENS, json={"name": "temp"})).json()
    assert (await auth.delete(f"{TOKENS}/{created['id']}")).status_code == 204
    assert (await auth.get(TOKENS)).json() == []
    headers = {"Authorization": f"Bearer {created['token']}"}
    assert (await anonymous.get("/api/v1/auth/me", headers=headers)).json()[
        "authenticated"
    ] is False
    assert (
        await anonymous.put(SETTINGS, json={"currency": "CHF"}, headers=headers)
    ).status_code == 401
    again = await auth.delete(f"{TOKENS}/{created['id']}")
    assert again.status_code == 404
    assert again.json()["error"]["code"] == "token_not_found"


async def test_token_name_is_validated(auth: httpx.AsyncClient) -> None:
    assert (await auth.post(TOKENS, json={"name": ""})).status_code == 422


async def test_settings_are_public_with_defaults(client: httpx.AsyncClient) -> None:
    response = await client.get(SETTINGS)
    assert response.status_code == 200
    body = response.json()
    assert body["ui"]["default_view"] == "shelf"
    assert "title" in body["ui"]["columns"]
    assert body["currency"] == "EUR"
    assert body["locale"] == "en"
    assert "admin_password_hash" not in response.text


async def test_settings_update_requires_login(client: httpx.AsyncClient) -> None:
    response = await client.put(SETTINGS, json={"currency": "USD"})
    assert response.status_code == 401


async def test_settings_partial_update_merges_and_persists(
    auth: httpx.AsyncClient, anonymous: httpx.AsyncClient
) -> None:
    updated = await auth.put(SETTINGS, json={"ui": {"columns": ["title", "rating"]}})
    assert updated.status_code == 200
    assert updated.json()["ui"] == {"columns": ["title", "rating"], "default_view": "shelf"}
    await auth.put(SETTINGS, json={"currency": "usd", "ui": {"default_view": "library"}})
    fresh = (await anonymous.get(SETTINGS)).json()
    assert fresh["currency"] == "USD"
    assert fresh["ui"] == {"columns": ["title", "rating"], "default_view": "library"}


async def test_settings_reject_invalid_values(auth: httpx.AsyncClient) -> None:
    assert (await auth.put(SETTINGS, json={"ui": {"default_view": "carousel"}})).status_code == 422
    assert (await auth.put(SETTINGS, json={"currency": "EURO"})).status_code == 422
    assert (await auth.put(SETTINGS, json={"ui": {"columns": []}})).status_code == 422
    assert (await auth.put(SETTINGS, json={"admin_password_hash": "x"})).status_code == 422


@pytest.mark.parametrize(
    "columns",
    [
        ["x" * 10_000],
        ["title"] * 2,
        [f"col{i}" for i in range(41)],
        ["title", "has space"],
        ["title", "<script>"],
        ["title", ""],
        ["a" * 41],
        [7],
    ],
)
async def test_settings_reject_bad_column_lists(auth: httpx.AsyncClient, columns: list) -> None:
    response = await auth.put(SETTINGS, json={"ui": {"columns": columns}})
    assert response.status_code == 422
    assert response.json()["error"]["code"] == "validation_error"


async def test_settings_accept_the_largest_valid_column_list(auth: httpx.AsyncClient) -> None:
    columns = ["a" * 40, *(f"col_{i}" for i in range(39))]
    response = await auth.put(SETTINGS, json={"ui": {"columns": columns}})
    assert response.status_code == 200
    assert response.json()["ui"]["columns"] == columns


@pytest.mark.parametrize(
    "locale",
    [
        "x" * 36,
        "en_US",
        "en US",
        "de-DE" + chr(10),
        "e",
        "",
        "-en",
        "en-",
        "en--US",
        "d" + chr(233),
    ],
)
async def test_settings_reject_bad_locales(auth: httpx.AsyncClient, locale: str) -> None:
    assert (await auth.put(SETTINGS, json={"locale": locale})).status_code == 422


@pytest.mark.parametrize("locale", ["en", "de-DE", "zh-Hant-TW", "sr-Latn-RS-x-private"])
async def test_settings_accept_bcp47_like_locales(auth: httpx.AsyncClient, locale: str) -> None:
    response = await auth.put(SETTINGS, json={"locale": locale})
    assert response.status_code == 200
    assert response.json()["locale"] == locale
