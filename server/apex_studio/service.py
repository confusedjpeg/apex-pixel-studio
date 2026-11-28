"""DisplayService: the single owner of the panel. Keeps the simulator in sync, sends commands through the active
transport, and streams frames with a latest-frame-wins queue."""

from __future__ import annotations

import asyncio
import logging
import time
from datetime import datetime
from typing import Any, Awaitable, Callable

from . import protocol
from .config import Settings
from .framebuffer import Frame
from .library import AssetLibrary
from .protocol.commands import RGB
from .simulator import DisplaySimulator
from .transport.base import DisplayTransport, TransportError

log = logging.getLogger(__name__)

TransportFactory = Callable[[str], DisplayTransport]
Scanner = Callable[[float], Awaitable[list[Any]]]


class DeviceError(Exception):
    """A command could not be delivered to the panel."""


def _default_factory(address: str) -> DisplayTransport:
    from .transport.ble import BleTransport

    return BleTransport(address)


async def _default_scanner(timeout: float) -> list[Any]:
    from .transport.ble import scan

    return await scan(timeout)


class StreamStats:
    def __init__(self) -> None:
        self.submitted = 0
        self.sent = 0
        self.dropped = 0
        self.last_latency_ms: float | None = None
        self._sent_times: list[float] = []

    def mark_sent(self, latency: float) -> None:
        now = time.monotonic()
        self.sent += 1
        self.last_latency_ms = round(latency * 1000, 1)
        self._sent_times = [t for t in self._sent_times if now - t < 2.0] + [now]

    @property
    def fps(self) -> float:
        return round(len(self._sent_times) / 2.0, 1)

    def to_dict(self) -> dict[str, Any]:
        return {
            "submitted": self.submitted,
            "sent": self.sent,
            "dropped": self.dropped,
            "fps": self.fps,
            "latency_ms": self.last_latency_ms,
        }


class DisplayService:
    def __init__(
        self,
        settings: Settings | None = None,
        *,
        transport_factory: TransportFactory = _default_factory,
        scanner: Scanner = _default_scanner,
        simulator: DisplaySimulator | None = None,
    ) -> None:
        self.settings = settings or Settings()
        self.simulator = simulator or DisplaySimulator()
        self.library = AssetLibrary(self.settings.data_dir / "library")
        self._factory = transport_factory
        self._scanner = scanner
        self.transport: DisplayTransport | None = None
        self.connection = "disconnected"  # disconnected | connecting | connected | lost
        self.last_error: str | None = None
        self.stream_stats = StreamStats()
        self._pending_frame: Frame | None = None
        self._frame_event = asyncio.Event()
        self._worker: asyncio.Task | None = None
        self._diy_active = False
        self._connect_lock = asyncio.Lock()

    # ---- lifecycle -----------------------------------------------------------------------------------------
    async def start(self) -> None:
        self._worker = asyncio.create_task(self._stream_worker(), name="frame-stream")
        if self.settings.device_address:
            asyncio.create_task(self._auto_connect(self.settings.device_address))

    async def _auto_connect(self, address: str) -> None:
        try:
            await self.connect(address)
        except DeviceError as e:
            log.warning("auto-connect failed: %s", e)

    async def stop(self) -> None:
        if self._worker:
            self._worker.cancel()
            try:
                await self._worker
            except asyncio.CancelledError:
                pass
        await self.disconnect()

    # ---- connection ----------------------------------------------------------------------------------------
    @property
    def connected(self) -> bool:
        return self.transport is not None and self.transport.is_connected

    async def scan(self, timeout: float = 5.0) -> list[dict[str, Any]]:
        try:
            devices = await self._scanner(timeout)
        except TransportError as e:
            raise DeviceError(str(e)) from e
        return [d.to_dict() if hasattr(d, "to_dict") else dict(d) for d in devices]

    async def connect(self, address: str) -> None:
        async with self._connect_lock:
            if self.transport is not None:
                await self._close_transport()
            self.connection = "connecting"
            self.last_error = None
            transport = self._factory(address)
            transport.set_disconnect_callback(self._on_transport_lost)
            try:
                await transport.connect()
            except TransportError as e:
                self.connection = "disconnected"
                self.last_error = str(e)
                raise DeviceError(str(e)) from e
            self.transport = transport
            self.connection = "connected"
            self._diy_active = False
        # best effort: keep the device clock right and match the simulator's brightness
        try:
            await self.sync_time()
            await self._send(protocol.brightness(self.simulator.state.brightness))
        except DeviceError as e:
            log.warning("post-connect setup failed: %s", e)

    async def disconnect(self) -> None:
        async with self._connect_lock:
            await self._close_transport()
            self.connection = "disconnected"

    async def _close_transport(self) -> None:
        if self.transport is not None:
            self.transport.set_disconnect_callback(None)
            await self.transport.disconnect()
            self.transport = None

    def _on_transport_lost(self) -> None:
        self.connection = "lost"
        self.last_error = "The panel disconnected. Reconnect from the device panel."

    # ---- low level -----------------------------------------------------------------------------------------
    async def _send(self, data: bytes) -> None:
        if not self.connected:
            return  # simulator-only mode
        assert self.transport is not None
        try:
            await self.transport.send(data)
        except TransportError as e:
            self.last_error = str(e)
            raise DeviceError(str(e)) from e

    async def _upload_frame(self, frame: Frame) -> None:
        if not self.connected:
            return
        assert self.transport is not None
        try:
            if self.settings.frame_encoding == "diy":
                if not self._diy_active:
                    await self.transport.send(protocol.diy_mode(1), expect_ack=False)
                    self._diy_active = True
                await self.transport.upload(protocol.diy_image_chunks(frame.data))
            else:
                await self.transport.upload(protocol.static_image_chunks(frame.to_png()))
        except TransportError as e:
            self.last_error = str(e)
            raise DeviceError(str(e)) from e

    def _leave_stream(self) -> None:
        self._pending_frame = None
        self._diy_active = False

    # ---- display controls ----------------------------------------------------------------------------------
    async def set_power(self, on: bool) -> None:
        await self._send(protocol.power(on))
        self.simulator.set_power(on)

    async def set_brightness(self, percent: int) -> None:
        data = protocol.brightness(percent)
        await self._send(data)
        self.simulator.set_brightness(percent)

    async def set_flipped(self, flipped: bool) -> None:
        await self._send(protocol.flip(flipped))
        self.simulator.set_flipped(flipped)

    async def sync_time(self, now: datetime | None = None) -> None:
        await self._send(protocol.set_time(now or datetime.now()))

    async def show_clock(self, style: int = 0, show_date: bool = True, hour24: bool = True, color: RGB = (255, 255, 255)) -> None:
        data = protocol.clock(style, show_date, hour24, color)
        self._leave_stream()
        await self._send(data)
        self.simulator.show_clock(style, show_date, hour24, color)

    async def countdown(self, mode: int, minutes: int = 0, seconds: int = 0) -> None:
        data = protocol.countdown(mode, minutes, seconds)
        self._leave_stream()
        await self._send(data)
        self.simulator.countdown(mode, minutes, seconds)

    async def chronograph(self, mode: int) -> None:
        data = protocol.chronograph(mode)
        self._leave_stream()
        await self._send(data)
        self.simulator.chronograph(mode)

    async def show_scoreboard(self, left: int, right: int) -> None:
        data = protocol.scoreboard(left, right)
        self._leave_stream()
        await self._send(data)
        self.simulator.show_scoreboard(left, right)

    async def show_color(self, color: RGB) -> None:
        data = protocol.fullscreen_color(color)
        self._leave_stream()
        await self._send(data)
        self.simulator.show_color(color)

    async def show_text(
        self,
        text: str,
        *,
        mode: int = protocol.TextMode.MARQUEE,
        speed: int = 80,
        color_mode: int = protocol.TextColorMode.RGB,
        color: RGB = (255, 255, 255),
        background: RGB | None = None,
        font_size: int = 16,
    ) -> None:
        data = protocol.text_packet(
            text, mode=mode, speed=speed, color_mode=color_mode, color=color, background=background, font_size=font_size
        )
        self._leave_stream()
        await self._send(data)
        self.simulator.show_text(text, mode, speed, color_mode, color, background, font_size)

    async def show_image(self, frame: Frame) -> None:
        self._leave_stream()
        await self._upload_frame(frame)
        self.simulator.show_image(frame)

    async def show_gif(self, gif_bytes: bytes, frames: list[Frame], durations_ms: list[int]) -> None:
        self._leave_stream()
        if self.connected:
            assert self.transport is not None
            try:
                await self.transport.upload(protocol.gif_chunks(gif_bytes))
            except TransportError as e:
                self.last_error = str(e)
                raise DeviceError(str(e)) from e
        self.simulator.show_animation(frames, durations_ms)

    # ---- streaming -----------------------------------------------------------------------------------------
    def submit_frame(self, frame: Frame) -> None:
        """Queues a frame for the panel. Older frames that were not sent yet are dropped."""
        self.stream_stats.submitted += 1
        if self._pending_frame is not None:
            self.stream_stats.dropped += 1
        self._pending_frame = frame
        self.simulator.show_image(frame, mode="stream")
        self._frame_event.set()

    async def _stream_worker(self) -> None:
        while True:
            await self._frame_event.wait()
            self._frame_event.clear()
            frame, self._pending_frame = self._pending_frame, None
            if frame is None:
                continue
            if not self.connected:
                continue
            started = time.monotonic()
            try:
                await self._upload_frame(frame)
                self.stream_stats.mark_sent(time.monotonic() - started)
            except DeviceError as e:
                log.warning("frame upload failed: %s", e)
                await asyncio.sleep(0.25)

    # ---- status --------------------------------------------------------------------------------------------
    def status(self) -> dict[str, Any]:
        s = self.simulator.state
        return {
            "connection": "connected" if self.connected else self.connection if self.connection != "connected" else "lost",
            "address": self.transport.address if self.transport else None,
            "error": self.last_error,
            "mode": s.mode,
            "power": s.power,
            "brightness": s.brightness,
            "flipped": s.flipped,
            "frame_encoding": self.settings.frame_encoding,
            "stream": self.stream_stats.to_dict(),
        }
