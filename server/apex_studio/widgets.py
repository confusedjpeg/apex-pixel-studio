"""Live Desktop Widgets coordinator: Now Playing (Spotify/WinRT), Animated Weather, and Pomodoro Focus."""

from __future__ import annotations

import asyncio
import base64
import logging
import time
from dataclasses import asdict, dataclass
from typing import TYPE_CHECKING, Any, Awaitable, Callable, Literal

from PIL import Image, ImageDraw

from . import pixelfont
from .framebuffer import HEIGHT, WIDTH, Frame
from .media import MediaOptions, ResizeMode, image_bytes_to_frame
from .now_playing import TrackInfo, fetch_windows_now_playing, render_now_playing_frame
from .weather import WeatherData, fetch_open_meteo, render_weather_frame

if TYPE_CHECKING:
    from .service import DisplayService

log = logging.getLogger(__name__)

WidgetKind = Literal["none", "now_playing", "weather", "pomodoro"]
PomodoroPhase = Literal["focus", "short_break", "long_break"]

NowPlayingFetcher = Callable[[], Awaitable[TrackInfo | None]]
WeatherFetcher = Callable[[str], Awaitable[WeatherData]]


def _perimeter_points() -> list[tuple[int, int]]:
    """Returns the 124 outer perimeter pixels clockwise starting from top-center (16, 0)."""
    pts: list[tuple[int, int]] = []
    for x in range(16, WIDTH):
        pts.append((x, 0))
    for y in range(1, HEIGHT):
        pts.append((WIDTH - 1, y))
    for x in range(WIDTH - 2, -1, -1):
        pts.append((x, HEIGHT - 1))
    for y in range(HEIGHT - 2, 0, -1):
        pts.append((0, y))
    for x in range(0, 16):
        pts.append((x, 0))
    return pts


_RING_POINTS = _perimeter_points()


def render_pomodoro_frame(
    phase: PomodoroPhase,
    remaining_sec: int,
    total_sec: int,
    completed: int,
    sessions_before_long: int,
    running: bool,
    tick: int = 0,
) -> Frame:
    img = Image.new("RGB", (WIDTH, HEIGHT), (7, 9, 14))
    draw = ImageDraw.Draw(img)

    if phase == "focus":
        accent = (255, 105, 45)
        label = "FOCUS"
    elif phase == "short_break":
        accent = (54, 226, 123)
        label = "BREAK"
    else:
        accent = (82, 168, 255)
        label = "REST"

    ratio = max(0.0, min(1.0, remaining_sec / max(1, total_sec)))
    lit_count = round(len(_RING_POINTS) * ratio)
    dim_ring = (22, 26, 36)
    for idx, (px, py) in enumerate(_RING_POINTS):
        is_lit = idx < lit_count
        if is_lit and not running and tick % 2 == 1:
            col = (accent[0] // 2, accent[1] // 2, accent[2] // 2)
        else:
            col = accent if is_lit else dim_ring
        draw.point((px, py), fill=col)

    pixelfont.draw_centered(draw, label, 5, accent, scale=1, width=WIDTH)

    mins = max(0, remaining_sec) // 60
    secs = max(0, remaining_sec) % 60
    time_str = f"{mins:02d}:{secs:02d}"
    pixelfont.draw_centered(draw, time_str, 13, (240, 245, 255), scale=1, width=WIDTH)

    # Session progress dots along bottom interior
    dots = max(1, min(6, sessions_before_long))
    span = dots * 4 - 2
    start_x = (WIDTH - span) // 2
    done_in_cycle = completed % dots if (completed == 0 or completed % dots != 0 or phase == "focus") else dots
    for i in range(dots):
        x0 = start_x + i * 4
        col = (255, 176, 0) if i < done_in_cycle else (36, 42, 56)
        draw.rectangle([x0, 24, x0 + 1, 25], fill=col)

    return Frame.from_image(img)


@dataclass
class PomodoroState:
    focus_min: int = 25
    short_break_min: int = 5
    long_break_min: int = 15
    sessions_before_long: int = 4
    chime: bool = True
    phase: PomodoroPhase = "focus"
    remaining_sec: int = 25 * 60
    total_sec: int = 25 * 60
    running: bool = False
    completed_sessions: int = 0
    chime_nonce: int = 0

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


class WidgetManager:
    def __init__(
        self,
        service: "DisplayService",
        *,
        now_playing_fetcher: NowPlayingFetcher = fetch_windows_now_playing,
        weather_fetcher: WeatherFetcher = fetch_open_meteo,
        monotonic: Callable[[], float] = time.monotonic,
    ) -> None:
        self._service = service
        self._fetch_np = now_playing_fetcher
        self._fetch_weather = weather_fetcher
        self._monotonic = monotonic

        self.active: WidgetKind = "none"
        self._task: asyncio.Task | None = None
        self._tick = 0

        # Now Playing state
        self._np_style: str = "album_art"
        self._np_track: TrackInfo | None = None
        self._np_last_thumb: bytes | None = None
        self._np_art_frame: Frame | None = None
        self._np_art_b64: str | None = None

        # Weather state
        self._wx_city: str = "Bengaluru"
        self._wx_unit: str = "C"
        self._wx_data: WeatherData | None = None
        self._wx_error: str | None = None

        # Pomodoro state
        self.pomodoro = PomodoroState()
        self._pomo_last_tick: float | None = None

    def _cancel_task(self) -> None:
        if self._task and not self._task.done():
            self._task.cancel()
        self._task = None

    def cancel_sync(self) -> None:
        """Called synchronously from DisplayService._leave_stream when switching to another mode."""
        self.active = "none"
        self.pomodoro.running = False
        self._pomo_last_tick = None
        self._cancel_task()

    async def stop(self) -> None:
        task = self._task
        self.cancel_sync()
        if task:
            try:
                await task
            except asyncio.CancelledError:
                pass

    # ---- Now Playing ---------------------------------------------------------------------------------------
    async def refresh_now_playing(self) -> TrackInfo | None:
        track = await self._fetch_np()
        self._np_track = track
        if track and track.thumbnail:
            if track.thumbnail != self._np_last_thumb:
                self._np_last_thumb = track.thumbnail
                try:
                    art = image_bytes_to_frame(
                        track.thumbnail,
                        options=MediaOptions(resize=ResizeMode.FILL, gamma=1.55, contrast=1.15, saturation=1.2),
                    )
                    self._np_art_frame = art
                    self._np_art_b64 = base64.b64encode(art.to_png()).decode("ascii")
                except ValueError:
                    self._np_art_frame = None
                    self._np_art_b64 = None
        else:
            self._np_last_thumb = None
            self._np_art_frame = None
            self._np_art_b64 = None
        return track

    async def start_now_playing(self, style: str = "album_art") -> None:
        await self.stop()
        self._np_style = style if style in ("album_art", "album_eq") else "album_art"
        self.active = "now_playing"
        self._tick = 0
        await self.refresh_now_playing()
        self._service.submit_frame(
            render_now_playing_frame(self._np_track, self._np_art_frame, style=self._np_style, tick=0),
            source="widget",
        )
        self._task = asyncio.create_task(self._run_now_playing(), name="widget-now-playing")

    async def _run_now_playing(self) -> None:
        last_poll = self._monotonic()
        while self.active == "now_playing":
            await asyncio.sleep(0.4)
            self._tick += 1
            now = self._monotonic()
            if now - last_poll >= 1.5:
                last_poll = now
                await self.refresh_now_playing()
            self._service.submit_frame(
                render_now_playing_frame(self._np_track, self._np_art_frame, style=self._np_style, tick=self._tick),
                source="widget",
            )

    # ---- Weather -------------------------------------------------------------------------------------------
    async def start_weather(self, city: str, unit: str = "C") -> WeatherData:
        self._wx_city = city.strip() or self._wx_city
        self._wx_unit = "F" if unit.upper() == "F" else "C"
        data = await self.refresh_weather()
        await self.stop()
        self.active = "weather"
        self._tick = 0
        self._service.submit_frame(render_weather_frame(data, unit=self._wx_unit, tick=0), source="widget")
        self._task = asyncio.create_task(self._run_weather(), name="widget-weather")
        return data

    async def refresh_weather(self) -> WeatherData:
        try:
            data = await self._fetch_weather(self._wx_city)
            self._wx_data = data
            self._wx_error = None
            return data
        except Exception as e:
            self._wx_error = str(e)
            raise

    async def _run_weather(self) -> None:
        last_fetch = self._monotonic()
        while self.active == "weather":
            await asyncio.sleep(0.35)
            self._tick += 1
            now = self._monotonic()
            if now - last_fetch >= 600.0:
                last_fetch = now
                try:
                    await self.refresh_weather()
                except Exception as e:  # noqa: BLE001
                    log.debug("periodic weather refresh failed: %s", e)
            if self._wx_data is not None:
                self._service.submit_frame(
                    render_weather_frame(self._wx_data, unit=self._wx_unit, tick=self._tick),
                    source="widget",
                )

    # ---- Pomodoro ------------------------------------------------------------------------------------------
    def _phase_seconds(self, phase: PomodoroPhase) -> int:
        if phase == "focus":
            return self.pomodoro.focus_min * 60
        if phase == "short_break":
            return self.pomodoro.short_break_min * 60
        return self.pomodoro.long_break_min * 60

    def configure_pomodoro(
        self,
        *,
        focus_min: int,
        short_break_min: int,
        long_break_min: int,
        sessions_before_long: int,
        chime: bool,
    ) -> PomodoroState:
        p = self.pomodoro
        p.focus_min = focus_min
        p.short_break_min = short_break_min
        p.long_break_min = long_break_min
        p.sessions_before_long = sessions_before_long
        p.chime = chime
        if not p.running:
            secs = self._phase_seconds(p.phase)
            p.total_sec = secs
            p.remaining_sec = secs
            if self.active == "pomodoro":
                self._push_pomodoro_frame()
        return p

    def _advance_pomodoro_phase(self, *, natural: bool) -> None:
        p = self.pomodoro
        if natural:
            p.chime_nonce += 1
        if p.phase == "focus":
            p.completed_sessions += 1
            if p.completed_sessions % max(1, p.sessions_before_long) == 0:
                p.phase = "long_break"
            else:
                p.phase = "short_break"
        else:
            p.phase = "focus"
        secs = self._phase_seconds(p.phase)
        p.total_sec = secs
        p.remaining_sec = secs

    def _push_pomodoro_frame(self) -> None:
        p = self.pomodoro
        self._service.submit_frame(
            render_pomodoro_frame(
                p.phase,
                p.remaining_sec,
                p.total_sec,
                p.completed_sessions,
                p.sessions_before_long,
                p.running,
                self._tick,
            ),
            source="widget",
        )

    async def pomodoro_action(self, action: Literal["start", "pause", "resume", "skip", "reset"]) -> PomodoroState:
        p = self.pomodoro
        if action == "reset":
            p.running = False
            p.phase = "focus"
            p.completed_sessions = 0
            secs = self._phase_seconds("focus")
            p.total_sec = secs
            p.remaining_sec = secs
            self._pomo_last_tick = None
            if self.active == "pomodoro":
                self._push_pomodoro_frame()
            return p

        if action == "pause":
            self._sync_pomodoro_elapsed()
            p.running = False
            self._pomo_last_tick = None
            if self.active == "pomodoro":
                self._push_pomodoro_frame()
            return p

        if action == "skip":
            self._advance_pomodoro_phase(natural=False)
            self._pomo_last_tick = self._monotonic() if p.running else None
            if self.active == "pomodoro":
                self._push_pomodoro_frame()
            return p

        # "start" or "resume"
        if action == "start" and not p.running and p.remaining_sec <= 0:
            secs = self._phase_seconds(p.phase)
            p.total_sec = secs
            p.remaining_sec = secs

        if self.active != "pomodoro":
            await self.stop()
            self.active = "pomodoro"
            self._tick = 0
        p.running = True
        self._pomo_last_tick = self._monotonic()
        self._push_pomodoro_frame()
        if self._task is None or self._task.done():
            self._task = asyncio.create_task(self._run_pomodoro(), name="widget-pomodoro")
        return p

    def _sync_pomodoro_elapsed(self) -> None:
        p = self.pomodoro
        if not p.running or self._pomo_last_tick is None:
            return
        now = self._monotonic()
        elapsed = int(now - self._pomo_last_tick)
        if elapsed >= 1:
            self._pomo_last_tick += elapsed
            p.remaining_sec -= elapsed
            while p.remaining_sec <= 0:
                overflow = -p.remaining_sec
                self._advance_pomodoro_phase(natural=True)
                p.remaining_sec = max(1, p.remaining_sec - overflow)

    async def _run_pomodoro(self) -> None:
        while self.active == "pomodoro":
            await asyncio.sleep(0.5)
            self._tick += 1
            self._sync_pomodoro_elapsed()
            self._push_pomodoro_frame()

    # ---- State Snapshots -----------------------------------------------------------------------------------
    def summary(self) -> dict[str, Any]:
        return {
            "active": self.active,
            "pomodoro_chime_nonce": self.pomodoro.chime_nonce,
            "pomodoro_chime": self.pomodoro.chime,
        }

    def state_dict(self) -> dict[str, Any]:
        return {
            "active": self.active,
            "now_playing": {
                "style": self._np_style,
                "track": self._np_track.to_dict() if self._np_track else None,
                "art_b64": self._np_art_b64,
            },
            "weather": {
                "city": self._wx_city,
                "unit": self._wx_unit,
                "data": self._wx_data.to_dict(self._wx_unit) if self._wx_data else None,
                "error": self._wx_error,
            },
            "pomodoro": self.pomodoro.to_dict(),
        }
