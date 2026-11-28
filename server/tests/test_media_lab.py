import base64
import io

import pytest
from fastapi.testclient import TestClient
from PIL import Image

from apex_studio.api import create_app
from apex_studio.config import Settings
from apex_studio.framebuffer import Frame
from apex_studio.library import AssetLibrary
from apex_studio.media import (
    DitherMode,
    MediaOptions,
    encode_frames_to_gif,
    gif_bytes_to_animation,
    image_bytes_to_frame,
    is_animated_image,
)
from apex_studio.protocol import gif_chunks
from apex_studio.service import DisplayService
from apex_studio.transport import RecordingTransport


def _make_gradient_png() -> bytes:
    img = Image.new("RGB", (64, 64))
    for y in range(64):
        for x in range(64):
            img.putpixel((x, y), (x * 4, y * 4, 128))
    buf = io.BytesIO()
    img.save(buf, "PNG")
    return buf.getvalue()


def _make_sample_gif() -> bytes:
    frames = [
        Frame.blank((255, 0, 0)),
        Frame.blank((255, 0, 0)),  # duplicate — should deduplicate
        Frame.blank((0, 255, 0)),
        Frame.blank((0, 0, 255)),
    ]
    return encode_frames_to_gif(frames, [80, 80, 100, 120])


def test_gif_chunks_use_type_1():
    data = _make_sample_gif()
    chunks = gif_chunks(data)
    assert len(chunks) >= 1
    assert chunks[0][2] == 1  # TYPE_GIF
    assert chunks[0][15] == 13  # INDEX_SHOW_NOW


def test_led_gamma_and_dithering_modes():
    png = _make_gradient_png()
    base = image_bytes_to_frame(png, options=MediaOptions(gamma=1.0))
    darker = image_bytes_to_frame(png, options=MediaOptions(gamma=2.2))
    assert darker.pixel(16, 16)[0] < base.pixel(16, 16)[0]

    fs = image_bytes_to_frame(png, options=MediaOptions(dither=DitherMode.FLOYD_STEINBERG, colors=8))
    bayer = image_bytes_to_frame(png, options=MediaOptions(dither=DitherMode.BAYER, colors=8))
    assert fs != base
    assert bayer != base


def test_gif_animation_dedup_and_detection():
    raw_gif = _make_sample_gif()
    assert is_animated_image(raw_gif)
    anim = gif_bytes_to_animation(raw_gif)
    assert len(anim.frames) == 3  # two identical red frames merged
    assert anim.durations_ms[0] >= 160


def test_asset_library_crud(tmp_path):
    lib = AssetLibrary(tmp_path)
    meta = lib.save_image("Sunset", Frame.blank((255, 100, 0)))
    assert len(lib.list_assets()) == 1
    loaded_meta, frames, _, _ = lib.load_frames(meta.id)
    assert loaded_meta.name == "Sunset"
    assert frames[0].pixel(0, 0) == (255, 100, 0)

    anim_meta = lib.save_animation("Blink", [Frame.blank((255, 0, 0)), Frame.blank((0, 0, 255))], [120, 120])
    assert anim_meta.kind == "animation" and anim_meta.frame_count == 2
    assert lib.delete(meta.id) is True
    assert len(lib.list_assets()) == 1


def test_studio_and_library_api(tmp_path):
    transports: list[RecordingTransport] = []

    def factory(address: str) -> RecordingTransport:
        t = RecordingTransport(address)
        transports.append(t)
        return t

    async def scanner(timeout: float):
        return []

    service = DisplayService(Settings(data_dir=tmp_path), transport_factory=factory, scanner=scanner)
    with TestClient(create_app(service)) as client:
        client.post("/api/v1/device/connect", json={"address": "AA:BB"})

        # Preview endpoint
        r = client.post(
            "/api/v1/media/preview",
            files={"file": ("grad.png", _make_gradient_png(), "image/png")},
            data={"dither": "bayer", "gamma": "2.0", "colors": "16"},
        )
        assert r.status_code == 200
        assert r.json()["kind"] == "image"

        # Save + push 2-frame animation from pixel editor
        f1 = base64.b64encode(Frame.blank((255, 0, 0)).data).decode("ascii")
        f2 = base64.b64encode(Frame.blank((0, 255, 0)).data).decode("ascii")
        r = client.post(
            "/api/v1/studio/frames",
            json={"name": "RedGreen", "frames_b64": [f1, f2], "frame_ms": 120, "push": True, "save": True},
        )
        assert r.status_code == 200
        asset_id = r.json()["asset"]["id"]
        assert service.simulator.state.mode == "gif"
        assert transports[0].uploads[-1][0][2] == 1  # uploaded as GIF

        # List, fetch file, fetch frames, push, delete
        assert len(client.get("/api/v1/library").json()["assets"]) == 1
        assert client.get(f"/api/v1/library/{asset_id}/file").headers["content-type"] == "image/gif"
        assert len(client.get(f"/api/v1/library/{asset_id}/frames").json()["frames_b64"]) == 2
        assert client.post(f"/api/v1/library/{asset_id}/push").status_code == 200
        assert client.delete(f"/api/v1/library/{asset_id}").status_code == 200
        assert client.get("/api/v1/library").json()["assets"] == []
