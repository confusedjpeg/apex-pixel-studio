"""DisplayService: the single owner of the panel. Keeps the simulator in sync, sends commands through the active
transport, and streams frames with a latest-frame-wins queue."""

from __future__ import annotations

import asyncio
import json
import logging
import math
import time
from datetime import datetime, timedelta
from typing import Any, Awaitable, Callable

from . import protocol
from .config import Settings
from .framebuffer import Frame
from .library import AssetLibrary
from .protocol.commands import RGB
from .scheduler import AlarmItem, ScheduleRule, ScheduleStore
from .simulator import DisplaySimulator
from .transport.base import DisplayTransport, TransportError
from .widgets import WidgetManager

log = logging.getLogger(__name__)

DELTA_KEYFRAME_INTERVAL = 45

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
        self.delta_frames = 0
        self.full_frames = 0
        self.skipped_frames = 0
        self.last_changed_pixels: int | None = None
        self.last_latency_ms: float | None = None
        self._sent_times: list[float] = []

    def reset(self) -> None:
        self.submitted = 0
        self.sent = 0
        self.dropped = 0
        self.delta_frames = 0
        self.full_frames = 0
        self.skipped_frames = 0
        self.last_changed_pixels = None
        self.last_latency_ms = None
        self._sent_times = []

    def mark_sent(self, latency: float, *, kind: str = "full", changed_pixels: int | None = None) -> None:
        now = time.monotonic()
        self.sent += 1
        if kind == "delta":
            self.delta_frames += 1
        else:
            self.full_frames += 1
        if changed_pixels is not None:
            self.last_changed_pixels = changed_pixels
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
            "delta_frames": self.delta_frames,
            "full_frames": self.full_frames,
            "skipped_frames": self.skipped_frames,
            "last_changed_pixels": self.last_changed_pixels,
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
        self.scheduler = ScheduleStore(self.settings.data_dir / "studio.db")
        self.widgets = WidgetManager(self)
        self._last_device_file = self.settings.data_dir / "last_device.json"
        self._factory = transport_factory
        self._scanner = scanner
        self.transport: DisplayTransport | None = None
        self.connection = "disconnected"  # disconnected | connecting | connected | lost
        self.last_error: str | None = None
        self.stream_stats = StreamStats()
        self._pending_frame: Frame | None = None
        self._frame_event = asyncio.Event()
        self._worker: asyncio.Task | None = None
        self._scheduler_task: asyncio.Task | None = None
        self._alarm_task: asyncio.Task | None = None
        self._active_alarm: dict[str, Any] | None = None
        self._pre_alarm_snapshot: tuple[bool, int, str, dict[str, Any]] | None = None
        self._fired_keys: set[tuple[str, str]] = set()
        self._stream_mode: str = self.settings.frame_encoding
        self._last_sent_frame: Frame | None = None
        self._deltas_since_keyframe: int = 0
        self._diy_active = False
        self._connect_lock = asyncio.Lock()

    # ---- lifecycle -----------------------------------------------------------------------------------------
    async def start(self) -> None:
        self._worker = asyncio.create_task(self._stream_worker(), name="frame-stream")
        self._scheduler_task = asyncio.create_task(self._scheduler_loop(), name="scheduler-loop")
        target = self.settings.device_address or self._load_last_device()
        if target:
            asyncio.create_task(self._auto_connect(target))

    def _load_last_device(self) -> str | None:
        if not self._last_device_file.exists():
            return None
        try:
            data = json.loads(self._last_device_file.read_text(encoding="utf-8"))
            addr = data.get("address")
            return str(addr) if addr else None
        except (OSError, json.JSONDecodeError):
            return None

    def _save_last_device(self, address: str) -> None:
        try:
            self._last_device_file.parent.mkdir(parents=True, exist_ok=True)
            self._last_device_file.write_text(json.dumps({"address": address}), encoding="utf-8")
        except OSError as e:
            log.debug("could not persist last_device.json: %s", e)

    async def _auto_connect(self, address: str) -> None:
        try:
            await self.connect(address)
        except DeviceError as e:
            log.warning("auto-connect failed: %s", e)

    async def stop(self) -> None:
        await self.widgets.stop()
        for task in (self._alarm_task, self._scheduler_task, self._worker):
            if task:
                task.cancel()
                try:
                    await task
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
            self._last_sent_frame = None
            self._deltas_since_keyframe = 0
            self._save_last_device(address)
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
            await self.transport.upload(protocol.static_image_chunks(frame.to_png()))
        except TransportError as e:
            self.last_error = str(e)
            raise DeviceError(str(e)) from e

    async def _upload_stream_frame(self, frame: Frame) -> tuple[bool, str, int]:
        """Pushes a streamed frame according to `self._stream_mode`. Returns (sent, kind, changed_pixels)."""
        if not self.connected:
            return False, "full", 0
        assert self.transport is not None
        mode = self._stream_mode
        try:
            if mode == "delta":
                plan = protocol.build_delta_plan(self._last_sent_frame, frame)
                if plan.changed_pixels == 0 and not plan.use_full_frame:
                    self.stream_stats.skipped_frames += 1
                    return False, "delta", 0
                if not self._diy_active:
                    await self.transport.send(protocol.diy_mode(1), expect_ack=False, response=True)
                    self._diy_active = True
                if plan.use_full_frame or self._deltas_since_keyframe >= DELTA_KEYFRAME_INTERVAL:
                    await self.transport.upload(protocol.diy_image_chunks(frame.data))
                    self._last_sent_frame = frame
                    self._deltas_since_keyframe = 0
                    return True, "full", plan.changed_pixels
                for pkt in plan.packets:
                    # Every graffiti batch must use write-with-response so the panel never drops erase-to-black packets.
                    await self.transport.send(pkt, expect_ack=False, response=True)
                self._last_sent_frame = frame
                self._deltas_since_keyframe += 1
                return True, "delta", plan.changed_pixels

            if mode == "diy":
                if not self._diy_active:
                    await self.transport.send(protocol.diy_mode(1), expect_ack=False, response=True)
                    self._diy_active = True
                await self.transport.upload(protocol.diy_image_chunks(frame.data))
                self._last_sent_frame = frame
                return True, "full", 1024

            await self.transport.upload(protocol.static_image_chunks(frame.to_png()))
            self._last_sent_frame = frame
            return True, "full", 1024
        except TransportError as e:
            self.last_error = str(e)
            raise DeviceError(str(e)) from e

    def set_stream_mode(self, mode: str) -> None:
        if mode not in ("delta", "diy", "png"):
            raise ValueError("stream mode must be 'delta', 'diy', or 'png'")
        self._stream_mode = mode
        self._diy_active = False
        self._last_sent_frame = None
        self._deltas_since_keyframe = 0
        self.stream_stats.reset()

    def _leave_stream(self) -> None:
        self.widgets.cancel_sync()
        self._pending_frame = None
        self._last_sent_frame = None
        self._deltas_since_keyframe = 0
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

    async def set_microphone_mode(self, scene: int = 1, sensitivity: int = 60) -> None:
        """Switches the display to its built-in hardware microphone music-sync mode."""
        data = protocol.microphone_mode(scene, sensitivity)
        self._leave_stream()
        await self._send(data)
        self.simulator.show_mic_sync(scene, sensitivity)

    async def set_microphone_mode(self, scene: int = 1, sensitivity: int = 60) -> None:
        data = protocol.microphone_mode(scene, sensitivity)
        self._leave_stream()
        await self._send(data)
        self.simulator.show_mic_sync(scene, sensitivity)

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
    def submit_frame(self, frame: Frame, *, source: str = "external") -> None:
        """Queues a frame for the panel. Older frames that were not sent yet are dropped."""
        if source != "widget" and self.widgets.active != "none":
            self.widgets.cancel_sync()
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
                did_send, kind, changed = await self._upload_stream_frame(frame)
                if did_send:
                    self.stream_stats.mark_sent(time.monotonic() - started, kind=kind, changed_pixels=changed)
            except DeviceError as e:
                log.warning("frame upload failed: %s", e)
                await asyncio.sleep(0.25)

    # ---- scheduler & alarms --------------------------------------------------------------------------------
    async def _scheduler_loop(self) -> None:
        while True:
            try:
                await self.evaluate_schedules(datetime.now())
            except Exception as e:  # noqa: BLE001
                log.warning("scheduler tick failed: %s", e)
            await asyncio.sleep(1.0)

    async def evaluate_schedules(self, now: datetime) -> list[str]:
        """Evaluates rules & alarms for `now`. Returns IDs of items triggered during this tick."""
        minute_key = now.strftime("%Y-%m-%d %H:%M")
        # Keep memory tiny: retain only current minute's deduplication keys
        self._fired_keys = {k for k in self._fired_keys if k[1] == minute_key}
        triggered: list[str] = []

        for rule in self.scheduler.list_rules():
            key = (f"rule:{rule.id}", minute_key)
            if key not in self._fired_keys and rule.matches(now):
                self._fired_keys.add(key)
                triggered.append(rule.id)
                try:
                    await self.execute_rule(rule)
                except DeviceError as e:
                    log.warning("scheduled rule %s failed: %s", rule.name, e)

        for alarm in self.scheduler.list_alarms():
            key = (f"alarm:{alarm.id}", minute_key)
            if key not in self._fired_keys and alarm.matches(now):
                self._fired_keys.add(key)
                triggered.append(alarm.id)
                await self.trigger_alarm(alarm)
                if not alarm.days:
                    self.scheduler.set_alarm_enabled(alarm.id, False)

        return triggered

    async def execute_rule(self, rule: ScheduleRule) -> None:
        p = rule.payload
        if rule.action_type == "power":
            await self.set_power(bool(p.get("on", True)))
            return
        if not self.simulator.state.power:
            await self.set_power(True)
        if rule.brightness is not None:
            await self.set_brightness(int(rule.brightness))

        if rule.action_type == "brightness":
            await self.set_brightness(int(p.get("value", 80)))
        elif rule.action_type == "clock":
            await self.show_clock(
                style=int(p.get("style", 0)),
                show_date=bool(p.get("show_date", True)),
                hour24=bool(p.get("hour24", True)),
                color=_parse_hex(str(p.get("color", "#ffb000"))),
            )
        elif rule.action_type == "text":
            bg = p.get("background")
            await self.show_text(
                str(p.get("text", "HELLO")),
                mode=int(p.get("mode", 1)),
                speed=int(p.get("speed", 80)),
                color_mode=int(p.get("color_mode", 1)),
                color=_parse_hex(str(p.get("color", "#ffffff"))),
                background=_parse_hex(str(bg)) if bg else None,
                font_size=int(p.get("font_size", 16)),
            )
        elif rule.action_type == "color":
            await self.show_color(_parse_hex(str(p.get("color", "#ffb000"))))
        elif rule.action_type == "asset":
            asset_id = str(p.get("asset_id", ""))
            meta, frames, durations, raw = self.library.load_frames(asset_id)
            if meta.kind == "animation":
                await self.show_gif(raw, frames, durations)
            else:
                await self.show_image(frames[0])

    async def trigger_alarm(self, alarm: AlarmItem) -> None:
        # Cancel any existing alarm before starting a new one
        if self._alarm_task and not self._alarm_task.done():
            self._alarm_task.cancel()
            try:
                await self._alarm_task
            except asyncio.CancelledError:
                pass

        s = self.simulator.state
        if self._pre_alarm_snapshot is None:
            self._pre_alarm_snapshot = (s.power, s.brightness, s.mode, dict(s.params))

        self._active_alarm = {
            "id": alarm.id,
            "name": alarm.name,
            "visual": alarm.visual,
            "color": alarm.color,
            "chime": alarm.chime,
            "started_at": datetime.now().isoformat(timespec="seconds"),
        }
        self._alarm_task = asyncio.create_task(self._run_alarm_visual(alarm), name=f"alarm-{alarm.id}")

    async def _run_alarm_visual(self, alarm: AlarmItem) -> None:
        rgb = _parse_hex(alarm.color)
        end_at = time.monotonic() + alarm.duration_sec
        step = 0
        try:
            await self.set_power(True)
            while time.monotonic() < end_at:
                if alarm.visual == "sunrise":
                    progress = min(1.0, 1.0 - max(0.0, (end_at - time.monotonic()) / max(1, alarm.duration_sec)))
                    level = int(10 + 90 * progress)
                    c = (
                        min(255, int(rgb[0] * (0.35 + 0.65 * progress))),
                        min(255, int(rgb[1] * (0.15 + 0.85 * progress))),
                        min(255, int(rgb[2] * progress)),
                    )
                    await self.set_brightness(level)
                    await self.show_color(c)
                    await asyncio.sleep(1.0)
                elif alarm.visual == "flash":
                    await self.set_brightness(100)
                    await self.show_color(rgb if step % 2 == 0 else (0, 0, 0))
                    await asyncio.sleep(0.6)
                else:  # pulse
                    wave = 0.25 + 0.75 * (0.5 + 0.5 * math.sin(step * 0.7))
                    c = (int(rgb[0] * wave), int(rgb[1] * wave), int(rgb[2] * wave))
                    await self.set_brightness(95)
                    await self.show_color(c)
                    await asyncio.sleep(0.45)
                step += 1
        except asyncio.CancelledError:
            raise
        except DeviceError as e:
            log.warning("alarm visual interrupted by BLE error: %s", e)
        finally:
            if self._active_alarm and self._active_alarm.get("id") == alarm.id:
                self._active_alarm = None

    async def dismiss_alarm(self) -> None:
        if self._alarm_task and not self._alarm_task.done():
            self._alarm_task.cancel()
            try:
                await self._alarm_task
            except asyncio.CancelledError:
                pass
        self._alarm_task = None
        self._active_alarm = None
        snap, self._pre_alarm_snapshot = self._pre_alarm_snapshot, None
        if snap:
            was_on, prev_brightness, prev_mode, prev_params = snap
            try:
                await self.set_brightness(prev_brightness)
                if not was_on:
                    await self.set_power(False)
                elif prev_mode == "clock":
                    await self.show_clock(
                        style=int(prev_params.get("style", 0)),
                        show_date=bool(prev_params.get("show_date", True)),
                        hour24=bool(prev_params.get("hour24", True)),
                        color=tuple(prev_params.get("color", (255, 255, 255))),  # type: ignore[arg-type]
                    )
                elif prev_mode == "color" and "color" in prev_params:
                    await self.show_color(tuple(prev_params["color"]))  # type: ignore[arg-type]
            except DeviceError as e:
                log.warning("could not restore pre-alarm mode: %s", e)

    async def snooze_alarm(self, minutes: int = 5) -> AlarmItem | None:
        active = self._active_alarm
        if not active:
            return None
        await self.dismiss_alarm()
        target = (datetime.now() + timedelta(minutes=minutes)).strftime("%H:%M")
        return self.scheduler.upsert_alarm(
            name=f"{active['name']} (Snooze)",
            time_hhmm=target,
            days=[],
            visual=active["visual"],
            color=active["color"],
            duration_sec=60,
            chime=bool(active["chime"]),
            enabled=True,
        )

    # ---- status --------------------------------------------------------------------------------------------
    def status(self) -> dict[str, Any]:
        s = self.simulator.state
        return {
            "connection": "connected" if self.connected else self.connection if self.connection != "connected" else "lost",
            "address": self.transport.address if self.transport else None,
            "last_address": self._load_last_device(),
            "error": self.last_error,
            "mode": s.mode,
            "power": s.power,
            "brightness": s.brightness,
            "flipped": s.flipped,
            "frame_encoding": self._stream_mode,
            "stream": self.stream_stats.to_dict(),
            "active_alarm": self._active_alarm,
            "widget": self.widgets.summary(),
        }


def _parse_hex(value: str) -> RGB:
    clean = value.lstrip("#")
    if len(clean) != 6:
        return (255, 176, 0)
    return (int(clean[0:2], 16), int(clean[2:4], 16), int(clean[4:6], 16))
