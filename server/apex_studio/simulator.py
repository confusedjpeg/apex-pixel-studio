"""DisplaySimulator: renders what the panel is (approximately) showing, so the browser preview works with or
without hardware. Built-in device animations (clock styles, text effects) are approximated, while images and
streamed frames are shown exactly."""

from __future__ import annotations

import colorsys
import time
from dataclasses import dataclass, field
from datetime import datetime
from typing import Any, Callable

from PIL import Image, ImageDraw

from . import pixelfont
from .framebuffer import HEIGHT, WIDTH, Frame
from .protocol.commands import ChronographMode, CountdownMode
from .protocol.text import TextColorMode, TextMode, render_cells

RGB = tuple[int, int, int]


@dataclass
class _Timer:
    total: float = 0.0  # countdown start value (s)
    base: float = 0.0  # remaining (countdown) or elapsed (stopwatch) when last paused/started
    started_at: float | None = None  # monotonic time while running

    def value(self, now: float, counting_down: bool) -> float:
        if self.started_at is None:
            return self.base
        delta = now - self.started_at
        return max(0.0, self.base - delta) if counting_down else self.base + delta


@dataclass
class SimulatorState:
    power: bool = True
    brightness: int = 80
    flipped: bool = False
    mode: str = "clock"
    params: dict[str, Any] = field(default_factory=lambda: {"style": 0, "show_date": True, "hour24": True, "color": (255, 255, 255)})


class DisplaySimulator:
    def __init__(
        self,
        clock: Callable[[], datetime] = datetime.now,
        monotonic: Callable[[], float] = time.monotonic,
    ) -> None:
        self._clock = clock
        self._monotonic = monotonic
        self.state = SimulatorState()
        self._last_clock_params = dict(self.state.params)
        self._image: Frame | None = None
        self._anim_frames: list[Frame] = []
        self._anim_durations_ms: list[int] = []
        self._countdown = _Timer()
        self._stopwatch = _Timer()
        self._mode_started = monotonic()
        self._text_cache: tuple[Any, Image.Image] | None = None

    # ---- state changes -------------------------------------------------------------------------------------
    def _set_mode(self, mode: str, **params: Any) -> None:
        self.state.mode = mode
        self.state.params = params
        self._mode_started = self._monotonic()

    def set_power(self, on: bool) -> None:
        self.state.power = on

    def set_brightness(self, percent: int) -> None:
        self.state.brightness = percent

    def set_flipped(self, flipped: bool) -> None:
        self.state.flipped = flipped

    def show_clock(self, style: int, show_date: bool, hour24: bool, color: RGB) -> None:
        self._last_clock_params = {"style": style, "show_date": show_date, "hour24": hour24, "color": color}
        self._set_mode("clock", **self._last_clock_params)

    def show_color(self, color: RGB) -> None:
        self._set_mode("color", color=color)

    def show_image(self, frame: Frame, mode: str = "image") -> None:
        self._image = frame
        self._anim_frames = []
        self._anim_durations_ms = []
        self._set_mode(mode)

    def show_animation(self, frames: list[Frame], durations_ms: list[int]) -> None:
        if not frames:
            raise ValueError("animation needs at least one frame")
        self._anim_frames = list(frames)
        self._anim_durations_ms = [max(40, int(d)) for d in durations_ms]
        self._image = frames[0]
        self._set_mode("gif", frame_count=len(frames))

    def show_scoreboard(self, left: int, right: int) -> None:
        self._set_mode("scoreboard", left=left, right=right)

    def show_mic_sync(self, scene: int, sensitivity: int) -> None:
        self._set_mode("mic_sync", scene=scene, sensitivity=sensitivity)

    def show_text(self, text: str, mode: int, speed: int, color_mode: int, color: RGB, background: RGB | None, font_size: int) -> None:
        self._set_mode(
            "text", text=text, text_mode=int(mode), speed=speed, color_mode=int(color_mode),
            color=color, background=background, font_size=font_size,
        )

    def show_mic_sync(self, scene: int, sensitivity: int) -> None:
        self._set_mode("mic_sync", scene=scene, sensitivity=sensitivity)

    def countdown(self, mode: int, minutes: int = 0, seconds: int = 0) -> None:
        now = self._monotonic()
        t = self._countdown
        mode = CountdownMode(mode)
        if mode == CountdownMode.STOP:
            self._countdown = _Timer()
            self._set_mode("clock", **self._last_clock_params)
            return
        if mode == CountdownMode.START:
            t.total = t.base = float(minutes * 60 + seconds)
            t.started_at = now
        elif mode == CountdownMode.PAUSE:
            t.base, t.started_at = t.value(now, True), None
        elif mode == CountdownMode.RESTART:
            t.base, t.started_at = t.total, now
        if self.state.mode != "countdown":
            self._set_mode("countdown")

    def chronograph(self, mode: int) -> None:
        now = self._monotonic()
        t = self._stopwatch
        mode = ChronographMode(mode)
        if mode == ChronographMode.RESET:
            t.base, t.started_at = 0.0, None
        elif mode == ChronographMode.START:
            t.base, t.started_at = 0.0, now
        elif mode == ChronographMode.PAUSE:
            t.base, t.started_at = t.value(now, False), None
        elif mode == ChronographMode.RESUME and t.started_at is None:
            t.started_at = now
        if self.state.mode != "stopwatch":
            self._set_mode("stopwatch")

    # ---- rendering -----------------------------------------------------------------------------------------
    def render(self) -> Frame:
        if not self.state.power:
            return Frame.blank()
        mode = self.state.mode
        if mode == "gif" and self._anim_frames:
            total_ms = sum(self._anim_durations_ms) or 100
            elapsed_ms = int((self._monotonic() - self._mode_started) * 1000) % total_ms
            acc = 0
            chosen = self._anim_frames[0]
            for f, dur in zip(self._anim_frames, self._anim_durations_ms):
                acc += dur
                if elapsed_ms < acc:
                    chosen = f
                    break
            frame = chosen
        elif mode in ("image", "stream") and self._image is not None:
            frame = self._image
        else:
            img = Image.new("RGB", (WIDTH, HEIGHT))
            draw = ImageDraw.Draw(img)
            renderer = getattr(self, f"_render_{mode}", None)
            if renderer is not None:
                renderer(img, draw)
            frame = Frame.from_image(img)
        if self.state.flipped:
            frame = Frame.from_image(frame.to_image().rotate(180))
        # LEDs stay visible at low brightness, so the preview dims gently
        return frame.scaled(0.35 + 0.65 * self.state.brightness / 100)

    def _render_color(self, img: Image.Image, draw: ImageDraw.ImageDraw) -> None:
        draw.rectangle([0, 0, WIDTH - 1, HEIGHT - 1], fill=self.state.params["color"])

    def _render_clock(self, img: Image.Image, draw: ImageDraw.ImageDraw) -> None:
        p = self.state.params
        now = self._clock()
        hour = now.hour if p["hour24"] else (now.hour % 12 or 12)
        colon = ":" if now.second % 2 == 0 else " "
        color = tuple(p["color"])
        if p["show_date"]:
            pixelfont.draw_centered(draw, f"{hour:02d}{colon}{now.minute:02d}", 6, color, scale=2)
            pixelfont.draw_centered(draw, f"{now.month:02d}-{now.day:02d}", 21, _dim(color, 0.6))
        else:
            pixelfont.draw_centered(draw, f"{hour:02d}{colon}{now.minute:02d}", 11, color, scale=2)

    def _render_timer(self, draw: ImageDraw.ImageDraw, seconds: float, color: RGB, label_color: RGB) -> None:
        total = int(seconds)
        pixelfont.draw_centered(draw, f"{total // 60 % 100:02d}:{total % 60:02d}", 11, color, scale=2)
        draw.line([4, 26, 27, 26], fill=label_color)

    def _render_countdown(self, img: Image.Image, draw: ImageDraw.ImageDraw) -> None:
        now = self._monotonic()
        remaining = self._countdown.value(now, True)
        done = remaining <= 0 and self._countdown.total > 0
        color = (255, 40, 40) if done and int(now * 2) % 2 == 0 else (255, 150, 30)
        self._render_timer(draw, remaining + 0.999 if remaining > 0 else 0, color, (120, 60, 0))

    def _render_stopwatch(self, img: Image.Image, draw: ImageDraw.ImageDraw) -> None:
        self._render_timer(draw, self._stopwatch.value(self._monotonic(), False), (60, 220, 255), (0, 80, 110))

    def _render_scoreboard(self, img: Image.Image, draw: ImageDraw.ImageDraw) -> None:
        p = self.state.params
        pixelfont.draw_centered(draw, str(p["left"]), 4, (255, 60, 60), scale=2)
        draw.line([6, 15, 25, 15], fill=(60, 60, 60))
        pixelfont.draw_centered(draw, str(p["right"]), 18, (60, 140, 255), scale=2)

    def _render_mic_sync(self, img: Image.Image, draw: ImageDraw.ImageDraw) -> None:
        p = self.state.params
        pixelfont.draw_centered(draw, f"MIC{p['scene']}", 3, (255, 176, 0))
        heights = (6, 11, 16, 12, 18, 14, 9, 5)
        for idx, h in enumerate(heights):
            x = 4 + idx * 3
            draw.rectangle([x, 28 - h, x + 1, 28], fill=(64, 217, 130))

    def _render_mic_sync(self, img: Image.Image, draw: ImageDraw.ImageDraw) -> None:
        p = self.state.params
        pixelfont.draw_centered(draw, f"MIC{p.get('scene', 1)}", 4, (82, 168, 255))
        t = self._monotonic()
        for col in range(6):
            h = 4 + int((abs((col * 1.3 + t * 5.0) % 4 - 2) / 2.0) * 10)
            x0 = 4 + col * 4
            draw.rectangle([x0, 27 - h, x0 + 2, 27], fill=(255, 176, 0) if h > 9 else (61, 214, 140))

    def _text_strip(self) -> Image.Image:
        p = self.state.params
        key = (p["text"], p["font_size"])
        if self._text_cache is None or self._text_cache[0] != key:
            cell_w, cell_h, cells = render_cells(p["text"], p["font_size"])
            strip = Image.new("1", (cell_w * len(cells), HEIGHT), 0)
            for i, cell in enumerate(cells):
                strip.paste(cell, (i * cell_w, (HEIGHT - cell_h) // 2))
            self._text_cache = (key, strip)
        return self._text_cache[1]

    def _render_text(self, img: Image.Image, draw: ImageDraw.ImageDraw) -> None:
        p = self.state.params
        if p["background"] is not None:
            draw.rectangle([0, 0, WIDTH - 1, HEIGHT - 1], fill=tuple(p["background"]))
        strip = self._text_strip()
        elapsed = self._monotonic() - self._mode_started
        px_per_s = 4 + p["speed"] * 0.36
        mode = p["text_mode"]
        x = (WIDTH - strip.width) // 2
        y = 0
        if mode in (TextMode.MARQUEE, TextMode.REVERSED_MARQUEE):
            span = strip.width + WIDTH
            off = int(elapsed * px_per_s) % span
            x = WIDTH - off if mode == TextMode.MARQUEE else off - strip.width
        elif mode in (TextMode.RISING, TextMode.LOWERING):
            off = int(elapsed * px_per_s) % (HEIGHT * 2)
            y = HEIGHT - off if mode == TextMode.RISING else off - HEIGHT
        elif mode == TextMode.BLINKING and int(elapsed * 2) % 2:
            return
        color_mode = p["color_mode"]
        for sx in range(strip.width):
            dx = x + sx
            if not 0 <= dx < WIDTH:
                continue
            if color_mode == TextColorMode.WHITE:
                color = (255, 255, 255)
            elif color_mode == TextColorMode.RGB:
                color = tuple(p["color"])
            else:
                hue = (dx / WIDTH + elapsed * 0.2 * (color_mode - 1)) % 1.0
                color = tuple(int(c * 255) for c in colorsys.hsv_to_rgb(hue, 1, 1))
            for sy in range(HEIGHT):
                dy = y + sy
                if 0 <= dy < HEIGHT and strip.getpixel((sx, sy)):
                    img.putpixel((dx, dy), color)


def _dim(color: tuple[int, ...], factor: float) -> RGB:
    return tuple(int(c * factor) for c in color)  # type: ignore[return-value]
