"""Simple iDotMatrix commands.

Every command is `[length_lo, length_hi, opcode, subcommand, *payload]` where length = 4 + len(payload).
Values verified against markusressel/idotmatrix-api-client (based on the official Android app).
"""

from __future__ import annotations

from datetime import datetime
from enum import IntEnum
from typing import Iterable, NamedTuple

RGB = tuple[int, int, int]


class Opcode(NamedTuple):
    opcode: int
    sub: int


SET_TIME = Opcode(1, 0x80)
FULLSCREEN_COLOR = Opcode(2, 2)
DIY_MODE = Opcode(4, 1)
BRIGHTNESS = Opcode(4, 0x80)
GRAFFITI = Opcode(5, 1)
CLOCK = Opcode(6, 1)
FLIP = Opcode(6, 0x80)
POWER = Opcode(7, 1)
COUNTDOWN = Opcode(8, 0x80)
CHRONOGRAPH = Opcode(9, 0x80)
SCOREBOARD = Opcode(10, 0x80)
MICROPHONE_MODE = Opcode(11, 0x80)
MICROPHONE_MODE = Opcode(11, 0x80)

# Commands the device answers with `05 00 <opcode> <sub> <status>`.
ACKNOWLEDGED_COMMANDS = frozenset(
    {BRIGHTNESS, FLIP, POWER, CLOCK, FULLSCREEN_COLOR, COUNTDOWN, CHRONOGRAPH, SCOREBOARD}
)

MAX_GRAFFITI_POINTS = 255


class ClockStyle(IntEnum):
    RGB_SWIPE_OUTLINE = 0
    CHRISTMAS_TREE = 1
    CHECKERS = 2
    COLOR = 3
    HOURGLASS = 4
    ALARM_CLOCK = 5
    OUTLINES = 6
    RGB_CORNERS = 7


class CountdownMode(IntEnum):
    STOP = 0
    START = 1
    PAUSE = 2
    RESTART = 3


class ChronographMode(IntEnum):
    RESET = 0
    START = 1
    PAUSE = 2
    RESUME = 3


def _check_byte(value: int, name: str = "value") -> int:
    if not isinstance(value, int) or not 0 <= value <= 255:
        raise ValueError(f"{name} must be an int between 0 and 255, got {value!r}")
    return value


def check_color(color: Iterable[int]) -> RGB:
    rgb = tuple(color)
    if len(rgb) != 3:
        raise ValueError(f"color must have 3 components, got {rgb!r}")
    return tuple(_check_byte(c, "color component") for c in rgb)  # type: ignore[return-value]


def build_command(op: Opcode, *payload: int) -> bytes:
    for b in payload:
        _check_byte(b, "payload byte")
    length = 4 + len(payload)
    return bytes([length & 0xFF, (length >> 8) & 0xFF, op.opcode, op.sub, *payload])


def is_acknowledged(data: bytes) -> bool:
    return len(data) >= 5 and Opcode(data[2], data[3]) in ACKNOWLEDGED_COMMANDS


def power(on: bool) -> bytes:
    return build_command(POWER, 1 if on else 0)


def brightness(percent: int) -> bytes:
    if not 5 <= percent <= 100:
        raise ValueError("brightness must be between 5 and 100")
    return build_command(BRIGHTNESS, percent)


def flip(flipped: bool) -> bytes:
    return build_command(FLIP, 1 if flipped else 0)


def set_time(now: datetime) -> bytes:
    return build_command(
        SET_TIME,
        now.year % 100,
        now.month,
        now.day,
        now.weekday() + 1,
        now.hour,
        now.minute,
        now.second,
    )


def clock(style: int = 0, show_date: bool = True, hour24: bool = True, color: RGB = (255, 255, 255)) -> bytes:
    if not 0 <= int(style) <= 7:
        raise ValueError("clock style must be between 0 and 7")
    r, g, b = check_color(color)
    flags = int(style) | (0x80 if show_date else 0) | (0x40 if hour24 else 0)
    return build_command(CLOCK, flags, r, g, b)


def countdown(mode: int, minutes: int = 0, seconds: int = 0) -> bytes:
    mode = CountdownMode(mode)
    if not 0 <= minutes <= 59:
        raise ValueError("countdown minutes must be between 0 and 59")
    if not 0 <= seconds <= 59:
        raise ValueError("countdown seconds must be between 0 and 59")
    return build_command(COUNTDOWN, int(mode), minutes, seconds)


def chronograph(mode: int) -> bytes:
    return build_command(CHRONOGRAPH, int(ChronographMode(mode)))


def scoreboard(left: int, right: int) -> bytes:
    if not (0 <= left <= 999 and 0 <= right <= 999):
        raise ValueError("scoreboard values must be between 0 and 999")
    return build_command(SCOREBOARD, left & 0xFF, left >> 8, right & 0xFF, right >> 8)


def fullscreen_color(color: RGB) -> bytes:
    return build_command(FULLSCREEN_COLOR, *check_color(color))


def graffiti(color: RGB, points: Iterable[tuple[int, int]]) -> bytes:
    pts = list(points)
    if not pts:
        raise ValueError("graffiti needs at least one point")
    if len(pts) > MAX_GRAFFITI_POINTS:
        raise ValueError(f"graffiti supports at most {MAX_GRAFFITI_POINTS} points per command")
    coords = [c for xy in pts for c in xy]
    return build_command(GRAFFITI, 0, *check_color(color), *coords)


def diy_mode(mode: int) -> bytes:
    """0 = leave DIY mode, 1 = enter DIY mode (clears the screen)."""
    return build_command(DIY_MODE, _check_byte(mode, "mode"))


def microphone_mode(scene: int = 1, sensitivity: int = 50) -> bytes:
    """Switches the panel to its built-in hardware microphone visualizer (scene 1..5, sensitivity 0..100)."""
    if not isinstance(scene, int) or not 1 <= scene <= 5:
        raise ValueError("microphone scene must be between 1 and 5")
    if not isinstance(sensitivity, int) or not 0 <= sensitivity <= 100:
        raise ValueError("microphone sensitivity must be between 0 and 100")
    return build_command(MICROPHONE_MODE, scene, sensitivity)


def microphone_mode(scene: int = 1, sensitivity: int = 50) -> bytes:
    """Switch the panel to its built-in hardware microphone visualizer (scene 1..5, sensitivity 0..100)."""
    if not 1 <= scene <= 5:
        raise ValueError("microphone scene must be between 1 and 5")
    if not 0 <= sensitivity <= 100:
        raise ValueError("microphone sensitivity must be between 0 and 100")
    return build_command(MICROPHONE_MODE, scene, sensitivity)
