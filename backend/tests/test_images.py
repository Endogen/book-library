"""Image upload, immutable caching, thumbnails."""

import io
import os
import threading

import httpx
import pytest
from fastapi import FastAPI
from PIL import Image

from tests.conftest import running_client
from tests.helpers import jpeg_bytes, png_bytes

IMAGES = "/api/v1/images"


async def upload(http: httpx.AsyncClient, data: bytes, name: str = "cover.png") -> httpx.Response:
    return await http.post(IMAGES, files={"file": (name, data)})


def decode(data: bytes) -> Image.Image:
    return Image.open(io.BytesIO(data))


async def test_upload_requires_login(client: httpx.AsyncClient) -> None:
    assert (await upload(client, png_bytes())).status_code == 401


async def test_upload_and_public_download_with_immutable_cache(
    auth: httpx.AsyncClient, anonymous: httpx.AsyncClient
) -> None:
    data = png_bytes(size=(40, 60))
    created = await upload(auth, data)
    assert created.status_code == 201
    body = created.json()
    assert (body["width"], body["height"]) == (40, 60)

    response = await anonymous.get(f"{IMAGES}/{body['id']}")
    assert response.status_code == 200
    assert response.content == data  # small images are stored untouched
    assert response.headers["content-type"] == "image/png"
    assert response.headers["cache-control"] == "public, max-age=31536000, immutable"
    assert response.headers["etag"].startswith('"')


async def test_identical_uploads_are_deduplicated(auth: httpx.AsyncClient) -> None:
    first = (await upload(auth, jpeg_bytes())).json()
    second = (await upload(auth, jpeg_bytes(), name="other-name.jpg")).json()
    other = (await upload(auth, jpeg_bytes(color=(1, 200, 1)))).json()
    assert first["id"] == second["id"]
    assert first["id"] != other["id"]


async def test_conditional_get_returns_304(auth: httpx.AsyncClient) -> None:
    image_id = (await upload(auth, png_bytes())).json()["id"]
    etag = (await auth.get(f"{IMAGES}/{image_id}")).headers["etag"]
    cached = await auth.get(f"{IMAGES}/{image_id}", headers={"If-None-Match": etag})
    assert cached.status_code == 304
    assert cached.content == b""
    assert cached.headers["etag"] == etag
    stale = await auth.get(f"{IMAGES}/{image_id}", headers={"If-None-Match": '"other"'})
    assert stale.status_code == 200


async def test_thumbnail_is_resized_cached_and_has_its_own_etag(
    app: FastAPI, auth: httpx.AsyncClient
) -> None:
    image_id = (await upload(auth, jpeg_bytes(size=(400, 600)), "c.jpg")).json()["id"]
    full = await auth.get(f"{IMAGES}/{image_id}")
    thumb = await auth.get(f"{IMAGES}/{image_id}", params={"w": 100})
    assert thumb.status_code == 200
    assert decode(thumb.content).size == (100, 150)
    assert thumb.headers["content-type"] == "image/jpeg"
    assert thumb.headers["etag"] != full.headers["etag"]
    assert thumb.headers["cache-control"].endswith("immutable")
    assert len(app.state.thumbnail_cache) == 1
    again = await auth.get(f"{IMAGES}/{image_id}", params={"w": 100})
    assert again.content == thumb.content
    assert len(app.state.thumbnail_cache) == 1
    revalidated = await auth.get(
        f"{IMAGES}/{image_id}", params={"w": 100}, headers={"If-None-Match": thumb.headers["etag"]}
    )
    assert revalidated.status_code == 304


async def test_thumbnail_never_upscales(auth: httpx.AsyncClient) -> None:
    data = png_bytes(size=(40, 60))
    image_id = (await upload(auth, data)).json()["id"]
    response = await auth.get(f"{IMAGES}/{image_id}", params={"w": 400})
    assert response.content == data


async def test_thumbnail_width_is_validated(auth: httpx.AsyncClient) -> None:
    image_id = (await upload(auth, png_bytes())).json()["id"]
    for bad in ("5", "99999", "abc"):
        assert (await auth.get(f"{IMAGES}/{image_id}", params={"w": bad})).status_code == 422


async def test_large_images_are_downscaled_to_1600px(auth: httpx.AsyncClient) -> None:
    created = (await upload(auth, jpeg_bytes(size=(3200, 2000)), "big.jpg")).json()
    assert (created["width"], created["height"]) == (1600, 1000)
    stored = await auth.get(f"{IMAGES}/{created['id']}")
    assert decode(stored.content).size == (1600, 1000)
    assert stored.headers["content-type"] == "image/jpeg"


async def test_exif_orientation_is_applied(auth: httpx.AsyncClient) -> None:
    image = Image.new("RGB", (60, 40), (10, 120, 10))
    exif = image.getexif()
    exif[0x0112] = 6  # rotate 90 degrees clockwise when displayed
    buffer = io.BytesIO()
    image.save(buffer, format="JPEG", exif=exif)
    created = (await upload(auth, buffer.getvalue(), "photo.jpg")).json()
    assert (created["width"], created["height"]) == (40, 60)


async def test_gif_and_webp_are_accepted(auth: httpx.AsyncClient) -> None:
    for fmt, mime in (("GIF", "image/gif"), ("WEBP", "image/webp")):
        buffer = io.BytesIO()
        Image.new("RGB", (20, 20), (5, 5, 200)).save(buffer, format=fmt)
        image_id = (await upload(auth, buffer.getvalue(), f"x.{fmt.lower()}")).json()["id"]
        assert (await auth.get(f"{IMAGES}/{image_id}")).headers["content-type"] == mime


async def test_non_images_are_rejected(auth: httpx.AsyncClient) -> None:
    for payload in (b"just some text", b"<svg xmlns='http://www.w3.org/2000/svg'/>", b""):
        response = await upload(auth, payload, "x.png")
        assert response.status_code == 422, payload
        assert response.json()["error"]["code"] == "unsupported_image"


async def test_oversized_upload_is_refused(pg_url: str) -> None:
    noise = Image.frombytes("RGB", (700, 700), os.urandom(700 * 700 * 3))
    buffer = io.BytesIO()
    noise.save(buffer, format="PNG")
    assert len(buffer.getvalue()) > 1024 * 1024
    async with running_client(pg_url, max_upload_mb=1) as http:
        await http.post("/api/v1/auth/login", json={"password": "correct horse battery"})
        response = await upload(http, buffer.getvalue())
        assert response.status_code == 413
        assert response.json()["error"]["code"] == "payload_too_large"


async def test_unknown_image_is_404(client: httpx.AsyncClient) -> None:
    response = await client.get(f"{IMAGES}/00000000-0000-0000-0000-000000000000")
    assert response.status_code == 404
    assert response.json()["error"]["code"] == "image_not_found"


async def test_decode_runs_off_the_event_loop_through_the_pure_function(
    auth: httpx.AsyncClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Pillow work is CPU-bound: it must not block the loop that serves every other request."""
    from booklib.services import images as image_service

    loop_thread = threading.get_ident()
    seen: list[int] = []
    real = image_service.process_image

    def spy(data: bytes) -> image_service.ProcessedImage:
        seen.append(threading.get_ident())
        return real(data)

    monkeypatch.setattr(image_service, "process_image", spy)
    created = await upload(auth, png_bytes(size=(40, 60)))
    assert created.status_code == 201
    assert (created.json()["width"], created.json()["height"]) == (40, 60)
    assert seen and all(thread != loop_thread for thread in seen)
    rejected = await upload(auth, b"not an image")
    assert rejected.status_code == 422  # errors raised in the worker thread still map to a 422
    assert rejected.json()["error"]["code"] == "unsupported_image"
