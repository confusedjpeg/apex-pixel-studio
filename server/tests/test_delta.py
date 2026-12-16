import asyncio

from fastapi.testclient import TestClient
from PIL import Image

from apex_studio import protocol
from apex_studio.api import create_app
from apex_studio.config import Settings
from apex_studio.framebuffer import Frame
from apex_studio.service import DisplayService
from apex_studio.transport import RecordingTransport


def _frame_with_pixels(pixels: dict[tuple[int, int], tuple[int, int, int]]) -> Frame:
    img = Image.new("RGB", (32, 32), (0, 0, 0))
    for (x, y), rgb in pixels.items():
        img.putpixel((x, y), rgb)
    return Frame.from_image(img)


def test_build_delta_plan_cases():
    f0 = Frame.blank()
    assert protocol.build_delta_plan(None, f0).use_full_frame is True
    assert protocol.build_delta_plan(f0, f0).changed_pixels == 0
    assert protocol.build_delta_plan(f0, f0).packets == []

    # 5 changed pixels across 2 colors -> 2 graffiti packets
    f1 = _frame_with_pixels(
        {
            (1, 2): (255, 0, 0),
            (3, 4): (255, 0, 0),
            (5, 6): (255, 0, 0),
            (10, 10): (0, 255, 0),
            (11, 10): (0, 255, 0),
        }
    )
    plan = protocol.build_delta_plan(f0, f1)
    assert plan.use_full_frame is False
    assert plan.changed_pixels == 5
    assert len(plan.packets) == 2
    assert plan.packets[0] == protocol.graffiti((255, 0, 0), [(1, 2), (3, 4), (5, 6)])
    assert plan.packets[1] == protocol.graffiti((0, 255, 0), [(10, 10), (11, 10)])

    # >180 changed pixels falls back to full frame
    many = {(i % 32, i // 32): (255, 255, 255) for i in range(185)}
    assert protocol.build_delta_plan(f0, _frame_with_pixels(many)).use_full_frame is True

    # >12 distinct colors falls back to full frame
    many_colors = {(i, 0): (i * 15, 10, 20) for i in range(13)}
    assert protocol.build_delta_plan(f0, _frame_with_pixels(many_colors)).use_full_frame is True


async def test_service_delta_streaming_uses_graffiti_and_skips_identical(tmp_path):
    transports: list[RecordingTransport] = []

    def factory(address: str) -> RecordingTransport:
        t = RecordingTransport(address)
        transports.append(t)
        return t

    async def scanner(timeout: float):
        return []

    svc = DisplayService(Settings(data_dir=tmp_path, frame_encoding="delta"), transport_factory=factory, scanner=scanner)
    await svc.start()
    try:
        await svc.connect("AA:BB")
        t = transports[0]
        t.sent.clear()
        t.sent_responses.clear()
        t.uploads.clear()

        # Frame 1 -> enters DIY mode and sends 1 full DIY frame
        f1 = _frame_with_pixels({(2, 2): (255, 176, 0)})
        svc.submit_frame(f1)
        await asyncio.sleep(0.05)
        assert svc.stream_stats.full_frames == 1
        assert len(t.uploads) == 1
        assert t.sent[0] == protocol.diy_mode(1)

        # Frame 2 -> 3 changed pixels (1 erased, 2 added) -> every graffiti batch uses response=True
        f2 = _frame_with_pixels({(4, 4): (0, 255, 0), (5, 5): (0, 255, 0)})
        svc.submit_frame(f2)
        await asyncio.sleep(0.05)
        assert svc.stream_stats.delta_frames == 1
        assert svc.stream_stats.last_changed_pixels == 3
        assert len(t.uploads) == 1
        assert all(t.sent_responses)
        assert protocol.graffiti((0, 0, 0), [(2, 2)]) in t.sent
        assert protocol.graffiti((0, 255, 0), [(4, 4), (5, 5)]) in t.sent

        # Frame 3 -> identical to Frame 2 -> skipped
        svc.submit_frame(f2)
        await asyncio.sleep(0.05)
        assert svc.stream_stats.skipped_frames == 1
        assert svc.stream_stats.sent == 2
    finally:
        await svc.stop()


def test_stream_mode_rest_endpoint(tmp_path):
    svc = DisplayService(Settings(data_dir=tmp_path))
    with TestClient(create_app(svc)) as client:
        assert client.get("/api/v1/status").json()["frame_encoding"] == "delta"
        r = client.post("/api/v1/stream/mode", json={"mode": "png"})
        assert r.status_code == 200 and r.json()["frame_encoding"] == "png"
        r2 = client.post("/api/v1/stream/mode", json={"mode": "diy"})
        assert r2.status_code == 200 and r2.json()["frame_encoding"] == "diy"
        assert client.post("/api/v1/stream/mode", json={"mode": "invalid"}).status_code == 422


def test_quantized_visualizer_delta_and_mic_sync_api(tmp_path):
    # Simulate two consecutive quantized visualizer frames (<= 5 distinct palette colors, < 80px diff)
    palette = [(4, 5, 9), (255, 110, 10), (255, 185, 0), (255, 240, 130), (240, 245, 255)]
    f0 = _frame_with_pixels({(x * 2, 31 - y): palette[1 if y < 8 else 2] for x in range(16) for y in range(12)})
    f1 = _frame_with_pixels({(x * 2, 31 - y): palette[1 if y < 8 else (2 if y < 14 else 3)] for x in range(16) for y in range(14)})
    plan = protocol.build_delta_plan(f0, f1)
    assert plan.use_full_frame is False
    assert 0 < len(plan.packets) <= 5

    svc = DisplayService(Settings(data_dir=tmp_path))
    with TestClient(create_app(svc)) as client:
        r = client.post("/api/v1/modes/mic-sync", json={"scene": 3, "sensitivity": 70})
        assert r.status_code == 200
        assert r.json()["mode"] == "mic_sync"
        assert client.post("/api/v1/modes/mic-sync", json={"scene": 6, "sensitivity": 50}).status_code == 422


def test_quantized_visualizer_delta_plan_stays_in_delta_mode():
    bg = (4, 5, 9)
    low, mid, high = (255, 85, 0), (255, 176, 0), (255, 240, 120)
    peak = (240, 245, 255)

    def make_bars(heights: list[int]) -> Frame:
        img = Image.new("RGB", (32, 32), bg)
        for b, h in enumerate(heights):
            x = b * 2
            for dy in range(h):
                y = 31 - dy
                norm = dy / 32
                col = low if norm < 0.45 else (mid if norm < 0.78 else high)
                img.putpixel((x, y), col)
            if h > 0:
                img.putpixel((x, max(0, 31 - h)), peak)
        return Frame.from_image(img)

    f1 = make_bars([10, 12, 8, 14, 18, 9, 6, 11, 15, 7, 5, 12, 8, 6, 4, 3])
    f2 = make_bars([12, 14, 7, 16, 20, 8, 7, 10, 17, 6, 5, 14, 9, 5, 4, 2])
    plan = protocol.build_delta_plan(f1, f2)
    assert plan.use_full_frame is False
    assert 0 < plan.changed_pixels <= 180
    assert len(plan.packets) <= 5


def test_mic_sync_rest_endpoint(tmp_path):
    svc = DisplayService(Settings(data_dir=tmp_path))
    with TestClient(create_app(svc)) as client:
        r = client.post("/api/v1/modes/mic-sync", json={"scene": 3, "sensitivity": 70})
        assert r.status_code == 200
        assert r.json()["mode"] == "mic_sync"
        assert client.post("/api/v1/modes/mic-sync", json={"scene": 6, "sensitivity": 50}).status_code == 422
