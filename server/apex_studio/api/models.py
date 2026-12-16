"""Request bodies for the REST API."""

from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel, Field

HexColor = Field(pattern=r"^#[0-9a-fA-F]{6}$")


def hex_to_rgb(value: str) -> tuple[int, int, int]:
    v = value.lstrip("#")
    return int(v[0:2], 16), int(v[2:4], 16), int(v[4:6], 16)


class ConnectBody(BaseModel):
    address: str = Field(min_length=1)


class PowerBody(BaseModel):
    on: bool


class BrightnessBody(BaseModel):
    value: int = Field(ge=5, le=100)


class FlipBody(BaseModel):
    flipped: bool


class ClockBody(BaseModel):
    style: int = Field(default=0, ge=0, le=7)
    show_date: bool = True
    hour24: bool = True
    color: str = HexColor


class CountdownBody(BaseModel):
    action: Literal["start", "pause", "restart", "stop"]
    minutes: int = Field(default=0, ge=0, le=59)
    seconds: int = Field(default=0, ge=0, le=59)


class StopwatchBody(BaseModel):
    action: Literal["reset", "start", "pause", "resume"]


class ScoreboardBody(BaseModel):
    left: int = Field(ge=0, le=999)
    right: int = Field(ge=0, le=999)


class ColorBody(BaseModel):
    color: str = HexColor


class TextBody(BaseModel):
    text: str = Field(min_length=1, max_length=120)
    mode: int = Field(default=1, ge=0, le=8)
    speed: int = Field(default=80, ge=1, le=100)
    color_mode: int = Field(default=1, ge=0, le=5)
    color: str = Field(default="#ffffff", pattern=r"^#[0-9a-fA-F]{6}$")
    background: str | None = Field(default=None, pattern=r"^#[0-9a-fA-F]{6}$")
    font_size: int = Field(default=16, ge=8, le=32)


class EditorFramesBody(BaseModel):
    """Base64-encoded 3072-byte RGB frames from the browser pixel art / animation editor."""

    name: str = Field(default="Untitled", max_length=64)
    frames_b64: list[str] = Field(min_length=1, max_length=60)
    frame_ms: int = Field(default=150, ge=40, le=5000)
    push: bool = True
    save: bool = False


class ScheduleRuleBody(BaseModel):
    name: str = Field(default="Routine", max_length=64)
    enabled: bool = True
    time_hhmm: str = Field(pattern=r"^\d{2}:\d{2}$")
    days: list[int] = Field(default_factory=lambda: [0, 1, 2, 3, 4, 5, 6])
    action_type: Literal["clock", "text", "color", "asset", "brightness", "power"]
    payload: dict[str, Any] = Field(default_factory=dict)
    brightness: int | None = Field(default=None, ge=5, le=100)


class ToggleEnabledBody(BaseModel):
    enabled: bool


class AlarmBody(BaseModel):
    name: str = Field(default="Alarm", max_length=64)
    enabled: bool = True
    time_hhmm: str = Field(pattern=r"^\d{2}:\d{2}$")
    days: list[int] = Field(default_factory=list)
    visual: Literal["sunrise", "flash", "pulse"] = "sunrise"
    color: str = Field(default="#ffb000", pattern=r"^#[0-9a-fA-F]{6}$")
    duration_sec: int = Field(default=60, ge=5, le=600)
    chime: bool = True


class SnoozeBody(BaseModel):
    minutes: int = Field(default=5, ge=1, le=60)


class StreamModeBody(BaseModel):
    mode: Literal["delta", "diy", "png"]


class NowPlayingBody(BaseModel):
    style: Literal["album_art", "album_eq"] = "album_art"


class WeatherBody(BaseModel):
    city: str = Field(min_length=1, max_length=80)
    unit: Literal["C", "F"] = "C"


class PomodoroConfigBody(BaseModel):
    focus_min: int = Field(default=25, ge=1, le=90)
    short_break_min: int = Field(default=5, ge=1, le=30)
    long_break_min: int = Field(default=15, ge=1, le=60)
    sessions_before_long: int = Field(default=4, ge=1, le=8)
    chime: bool = True


class PomodoroActionBody(BaseModel):
    action: Literal["start", "pause", "resume", "skip", "reset"]


class MicSyncBody(BaseModel):
    scene: int = Field(1, ge=1, le=5)
    sensitivity: int = Field(60, ge=0, le=100)


class MicSyncBody(BaseModel):
    scene: int = Field(default=1, ge=1, le=5)
    sensitivity: int = Field(default=60, ge=0, le=100)
