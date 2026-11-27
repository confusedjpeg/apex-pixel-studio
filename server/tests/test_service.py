import asyncio
from dataclasses import dataclass

import pytest

from apex_studio import protocol
from apex_studio.config import Settings
from apex_studio.framebuffer import Frame
from apex_studio.service import DeviceError, DisplayService
from apex_studio.transport import RecordingTransport


@dataclass
class Dev:
    name: str
    address: str
    rssi: int

    def to_dict(self):
        return {"name": self.name, "address": self.address, "rssi": self.rssi}


def make_service(**transport_kwargs):
    transports: list[RecordingTransport] = []

    def factory(address: str) -> RecordingTransport:
        t = RecordingTransport(address, **transport_kwargs)
        transports.append(t)
        return t

    async def scanner(timeout: float):
        return [Dev("IDM-ABC", "AA:BB", -50)]

    return DisplayService(Settings(), transport_factory=factory, scanner=scanner), transports


async def test_simulator_only_without_device():
    svc, _ = make_service()
    await svc.set_brightness(40)
    await svc.show_color((1, 2, 3))
    assert svc.simulator.state.mode == "color"
    assert svc.status()["connection"] == "disconnected"


async def test_connect_syncs_time_and_brightness_then_sends_commands():
    svc, ts = make_service()
    await svc.connect("AA:BB")
    t = ts[0]
    assert t.sent[0][2:4] == bytes([1, 0x80])  # set time
    assert t.sent[1] == protocol.brightness(80)
    await svc.show_clock(2, False, True, (255, 0, 0))
    assert t.sent[-1] == protocol.clock(2, False, True, (255, 0, 0))
    assert svc.status()["connection"] == "connected"
    assert svc.status()["address"] == "AA:BB"


async def test_connect_failure_is_reported():
    svc, _ = make_service(fail=True)
    with pytest.raises(DeviceError):
        await svc.connect("AA:BB")
    assert svc.status()["connection"] == "disconnected"
    assert svc.status()["error"]


async def test_lost_connection_status():
    svc, ts = make_service()
    await svc.connect("AA:BB")
    ts[0].simulate_drop()
    assert svc.status()["connection"] == "lost"
    await svc.show_color((9, 9, 9))  # falls back to simulator only
    assert svc.simulator.state.mode == "color"


async def test_show_image_uploads_png_chunks():
    svc, ts = make_service()
    await svc.connect("AA:BB")
    await svc.show_image(Frame.blank((255, 0, 0)))
    [chunks] = ts[0].uploads
    assert chunks[0][2] == 2 and chunks[0][15] == 13
    assert chunks[0][16:20] == b"\x89PNG"


async def test_streaming_is_latest_frame_wins():
    svc, ts = make_service(upload_delay=0.05)
    await svc.start()
    try:
        await svc.connect("AA:BB")
        for i in range(10):
            svc.submit_frame(Frame.blank((i, 0, 0)))
            await asyncio.sleep(0)
        await asyncio.sleep(0.3)
        stats = svc.stream_stats
        assert stats.submitted == 10
        assert stats.dropped > 0
        assert stats.sent == len(ts[0].uploads) < 10
        assert svc.simulator.render().pixel(0, 0)[0] > 0
    finally:
        await svc.stop()


async def test_scan_returns_dicts():
    svc, _ = make_service()
    assert await svc.scan(1) == [{"name": "IDM-ABC", "address": "AA:BB", "rssi": -50}]
