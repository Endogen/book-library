"""Authentication: cookie sessions, first-run setup, password change, login throttling."""

import httpx
from fastapi import FastAPI

from tests.conftest import ADMIN_PASSWORD, client_for, running_app, running_client

LOGIN = "/api/v1/auth/login"
ME = "/api/v1/auth/me"


async def test_me_is_anonymous_by_default(client: httpx.AsyncClient) -> None:
    response = await client.get(ME)
    assert response.json() == {"authenticated": False, "setup_required": False}


async def test_login_with_wrong_password_is_rejected(client: httpx.AsyncClient) -> None:
    response = await client.post(LOGIN, json={"password": "nope"})
    assert response.status_code == 401
    assert response.json()["error"]["code"] == "invalid_credentials"
    assert "set-cookie" not in response.headers


async def test_login_sets_signed_httponly_cookie(client: httpx.AsyncClient) -> None:
    response = await client.post(LOGIN, json={"password": ADMIN_PASSWORD})
    assert response.status_code == 200
    assert response.json() == {"authenticated": True}
    cookie = response.headers["set-cookie"]
    assert cookie.startswith("codex_session=")
    assert "HttpOnly" in cookie
    assert "SameSite=lax" in cookie
    assert "Max-Age=2592000" in cookie  # 30 days
    assert (await client.get(ME)).json()["authenticated"] is True


async def test_tampered_cookie_is_anonymous(client: httpx.AsyncClient) -> None:
    client.cookies.set("codex_session", "forged.value.here")
    assert (await client.get(ME)).json()["authenticated"] is False


async def test_logout_clears_session(auth: httpx.AsyncClient) -> None:
    response = await auth.post("/api/v1/auth/logout")
    assert response.status_code == 200
    assert response.json() == {"authenticated": False}
    assert (await auth.get(ME)).json()["authenticated"] is False


async def test_password_from_env_is_hashed_once_and_env_changes_are_ignored(
    pg_url: str, app: FastAPI
) -> None:
    async with running_client(pg_url, admin_password="a different one") as http:
        assert (await http.post(LOGIN, json={"password": "a different one"})).status_code == 401
        assert (await http.post(LOGIN, json={"password": ADMIN_PASSWORD})).status_code == 200


async def test_sessions_survive_restart_when_secret_key_is_generated(pg_url: str) -> None:
    async with running_app(pg_url, secret_key=None) as first, client_for(first) as http:
        await http.post(LOGIN, json={"password": ADMIN_PASSWORD})
        cookie = http.cookies["codex_session"]
    async with running_app(pg_url, secret_key=None) as second, client_for(second) as http:
        http.cookies.set("codex_session", cookie)
        assert (await http.get(ME)).json()["authenticated"] is True


async def test_first_run_setup_flow(pg_url: str) -> None:
    async with running_app(pg_url, admin_password=None) as app, client_for(app) as http:
        assert (await http.get(ME)).json() == {"authenticated": False, "setup_required": True}
        blocked = await http.post(LOGIN, json={"password": "whatever12"})
        assert blocked.status_code == 409
        assert blocked.json()["error"]["code"] == "setup_required"
        short = await http.post("/api/v1/auth/setup", json={"password": "short"})
        assert short.status_code == 422
        done = await http.post("/api/v1/auth/setup", json={"password": "my-new-password"})
        assert done.status_code == 200
        assert (await http.get(ME)).json() == {"authenticated": True, "setup_required": False}
        again = await http.post("/api/v1/auth/setup", json={"password": "another-one-123"})
        assert again.status_code == 409
        assert again.json()["error"]["code"] == "already_configured"


async def test_change_password_requires_login(client: httpx.AsyncClient) -> None:
    response = await client.post(
        "/api/v1/auth/change-password",
        json={"current_password": ADMIN_PASSWORD, "new_password": "brand-new-password"},
    )
    assert response.status_code == 401
    assert response.json()["error"]["code"] == "unauthorized"


async def test_change_password_checks_current_and_invalidates_other_sessions(
    app: FastAPI, auth: httpx.AsyncClient
) -> None:
    wrong = await auth.post(
        "/api/v1/auth/change-password",
        json={"current_password": "wrong", "new_password": "brand-new-password"},
    )
    assert wrong.status_code == 403
    async with client_for(app) as other:
        await other.post(LOGIN, json={"password": ADMIN_PASSWORD})
        changed = await auth.post(
            "/api/v1/auth/change-password",
            json={"current_password": ADMIN_PASSWORD, "new_password": "brand-new-password"},
        )
        assert changed.status_code == 200
        assert (await other.get(ME)).json()["authenticated"] is False
    assert (await auth.get(ME)).json()["authenticated"] is True  # re-issued cookie
    assert (await auth.post(LOGIN, json={"password": "brand-new-password"})).status_code == 200


async def test_login_is_throttled_per_ip_after_repeated_failures(pg_url: str) -> None:
    async with running_app(pg_url, login_max_attempts=3) as app, client_for(app) as http:
        for _ in range(3):
            assert (await http.post(LOGIN, json={"password": "bad"})).status_code == 401
        blocked = await http.post(LOGIN, json={"password": ADMIN_PASSWORD})
        assert blocked.status_code == 429
        assert blocked.json()["error"]["code"] == "too_many_attempts"
        assert int(blocked.headers["retry-after"]) > 0


async def test_successful_login_resets_failure_counter(pg_url: str) -> None:
    async with running_app(pg_url, login_max_attempts=3) as app, client_for(app) as http:
        for _ in range(2):
            await http.post(LOGIN, json={"password": "bad"})
        assert (await http.post(LOGIN, json={"password": ADMIN_PASSWORD})).status_code == 200
        for _ in range(2):
            assert (await http.post(LOGIN, json={"password": "bad"})).status_code == 401


async def test_change_password_guesses_are_throttled_like_login(pg_url: str) -> None:
    async with running_app(pg_url, login_max_attempts=2) as app, client_for(app) as http:
        await http.post(LOGIN, json={"password": ADMIN_PASSWORD})
        body = {"current_password": "wrong", "new_password": "brand-new-password"}
        for _ in range(2):
            guess = await http.post("/api/v1/auth/change-password", json=body)
            assert guess.status_code == 403
        blocked = await http.post(
            "/api/v1/auth/change-password",
            json={"current_password": ADMIN_PASSWORD, "new_password": "brand-new-password"},
        )
        assert blocked.status_code == 429
        assert int(blocked.headers["retry-after"]) > 0


PUBLIC_WRITES = {
    "/api/v1/auth/login",
    "/api/v1/auth/logout",
    "/api/v1/auth/setup",
    # read-only queries that use POST for their body
    "/api/v1/analytics/query",
    "/api/v1/analytics/books",
}


async def test_every_mutating_route_requires_authentication(
    app: FastAPI, anonymous: httpx.AsyncClient
) -> None:
    """Guard against forgetting AuthDep on a new route (also covers routes other agents add)."""
    checked = 0
    for path, operations in app.openapi()["paths"].items():
        for method in operations.keys() & {"post", "put", "patch", "delete"}:
            if path in PUBLIC_WRITES:
                continue
            url = path.replace("{", "").replace("}", "")
            for param in ("book_id", "image_id", "file_id", "token_id", "key", "barcode"):
                url = url.replace(param, "00000000-0000-0000-0000-000000000000")
            response = await anonymous.request(method.upper(), url, json={})
            assert response.status_code == 401, f"{method.upper()} {path} is not protected"
            checked += 1
    assert checked >= 10


async def test_throttle_uses_forwarded_ip_only_when_proxy_is_trusted(pg_url: str) -> None:
    async with running_client(pg_url, login_max_attempts=2, trust_proxy=True) as http:
        attacker = {"X-Forwarded-For": "203.0.113.9, 10.0.0.1"}
        for _ in range(2):
            await http.post(LOGIN, json={"password": "bad"}, headers=attacker)
        blocked = await http.post(LOGIN, json={"password": ADMIN_PASSWORD}, headers=attacker)
        assert blocked.status_code == 429
        other = {"X-Forwarded-For": "198.51.100.7"}
        assert (
            await http.post(LOGIN, json={"password": ADMIN_PASSWORD}, headers=other)
        ).status_code == 200
    async with running_client(pg_url, login_max_attempts=2) as http:  # header ignored by default
        for _ in range(2):
            await http.post(LOGIN, json={"password": "bad"}, headers={"X-Forwarded-For": "1.1.1.1"})
        spoofed = {"X-Forwarded-For": "9.9.9.9"}
        assert (await http.post(LOGIN, json={"password": "x"}, headers=spoofed)).status_code == 429
