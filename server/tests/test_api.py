import io
import json

import pytest
from fastapi.testclient import TestClient
from PIL import Image

from apex_studio import protocol
from apex_studio.api import create_app
from apex_studio.config import Settings
from apex_studio.framebuffer import FRAME_BYTES
from apex_studio.service import DisplayService
from apex_studio.transport import RecordingTransport


@pytest.fixture
def ctx(tmp_path):
    transports: list[RecordingTransport] = []

    def factory(address):
        t = RecordingTransport(address)
        transports.append(t)
        return t

    async def scanner(timeout):
        return []

    service = DisplayService(Settings(preview_fps=30, data_dir=tmp_path), transport_factory=factory, scanner=scanner)
    with TestClient(create_app(service)) as client:
        yield client, service, transports


def test_status(ctx):
    client, _, _ = ctx
    r = client.get("/api/v1/status")
    assert r.status_code == 200
    assert r.json()["connection"] == "disconnected"


def test_controls_reach_the_device(ctx):
    client, _, ts = ctx
    assert client.post("/api/v1/device/connect", json={"address": "AA:BB"}).json()["connection"] == "connected"
    assert client.post("/api/v1/display/brightness", json={"value": 55}).status_code == 200
    assert ts[0].sent[-1] == protocol.brightness(55)
    client.post("/api/v1/modes/clock", json={"style": 1, "show_date": True, "hour24": False, "color": "#ff8800"})
    assert ts[0].sent[-1] == protocol.clock(1, True, False, (255, 136, 0))
    client.post("/api/v1/modes/countdown", json={"action": "start", "minutes": 2, "seconds": 5})
    assert ts[0].sent[-1] == protocol.countdown(1, 2, 5)
    client.post("/api/v1/modes/stopwatch", json={"action": "start"})
    client.post("/api/v1/modes/scoreboard", json={"left": 3, "right": 4})
    assert ts[0].sent[-1] == protocol.scoreboard(3, 4)
    r = client.post("/api/v1/modes/text", json={"text": "Hi", "color": "#00ff00"})
    assert r.json()["mode"] == "text"
    assert client.post("/api/v1/device/disconnect").json()["connection"] == "disconnected"


def test_validation_errors(ctx):
    client, _, _ = ctx
    assert client.post("/api/v1/display/brightness", json={"value": 1}).status_code == 422
    assert client.post("/api/v1/modes/color", json={"color": "red"}).status_code == 422


def test_image_upload(ctx):
    client, service, _ = ctx
    buf = io.BytesIO()
    Image.new("RGB", (100, 100), (0, 0, 255)).save(buf, "PNG")
    r = client.post("/api/v1/modes/image", files={"file": ("a.png", buf.getvalue(), "image/png")}, data={"resize": "fill"})
    assert r.status_code == 200 and r.json()["mode"] == "image"
    assert client.post("/api/v1/modes/image", files={"file": ("a.txt", b"nope", "text/plain")}).status_code == 400


def test_websocket_preview_and_stream(ctx):
    client, service, _ = ctx
    with client.websocket_connect("/ws/stream") as ws:
        first = json.loads(ws.receive_text())
        assert first["type"] == "status"
        assert len(ws.receive_bytes()) == FRAME_BYTES
        ws.send_bytes(bytes([255, 0, 0]) * 1024)
        for _ in range(20):
            msg = ws.receive()
            if service.simulator.state.mode == "stream":
                break
        assert service.simulator.state.mode == "stream"
        assert service.stream_stats.submitted == 1
