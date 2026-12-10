"""Spotify / Windows Now-Playing reader (via WinRT GSMTC) + 32x32 cover art renderer."""

from __future__ import annotations

import logging
import math
from dataclasses import dataclass
from typing import Any

from PIL import Image, ImageDraw

from .framebuffer import HEIGHT, WIDTH, Frame

log = logging.getLogger(__name__)


@dataclass(frozen=True)
class TrackInfo:
    title: str
    artist: str
    album: str
    source: str
    is_playing: bool
    thumbnail: bytes | None = None

    def to_dict(self) -> dict[str, Any]:
        return {
            "title": self.title,
            "artist": self.artist,
            "album": self.album,
            "source": self.source,
            "is_playing": self.is_playing,
            "has_art": bool(self.thumbnail),
        }


async def _read_thumbnail_bytes(thumb_ref: Any) -> bytes | None:
    if thumb_ref is None:
        return None
    try:
        from winrt.windows.storage.streams import DataReader

        stream = await thumb_ref.open_read_async()
        size = int(stream.size)
        if size <= 0 or size > 4 * 1024 * 1024:
            return None
        reader = DataReader(stream.get_input_stream_at(0))
        loaded = await reader.load_async(size)
        buf = bytearray(loaded)
        reader.read_bytes(buf)
        try:
            reader.close()
            stream.close()
        except Exception:  # noqa: BLE001
            pass
        return bytes(buf)
    except Exception as e:  # noqa: BLE001
        log.debug("thumbnail read failed: %s", e)
        return None


async def fetch_windows_now_playing() -> TrackInfo | None:
    """Reads active Windows media session (Spotify, Chrome, etc.) without API keys."""
    try:
        from winrt.windows.media.control import (
            GlobalSystemMediaTransportControlsSessionManager as SessionManager,
        )
    except Exception:  # noqa: BLE001
        return None

    try:
        manager = await SessionManager.request_async()
        sessions = list(manager.get_sessions())
        chosen = None
        # Prefer Spotify when present, especially if actively playing.
        for s in sessions:
            src = (s.source_app_user_model_id or "").lower()
            pb = s.get_playback_info()
            playing = bool(pb and int(pb.playback_status) == 4)
            if "spotify" in src and playing:
                chosen = s
                break
            if "spotify" in src and chosen is None:
                chosen = s
        if chosen is None:
            chosen = manager.get_current_session() or (sessions[0] if sessions else None)
        if chosen is None:
            return None

        props = await chosen.try_get_media_properties_async()
        title = (props.title or "").strip() if props else ""
        artist = (props.artist or "").strip() if props else ""
        album = (props.album_title or "").strip() if props else ""
        if not title and not artist:
            return None

        pb = chosen.get_playback_info()
        is_playing = bool(pb and int(pb.playback_status) == 4)
        source_raw = (chosen.source_app_user_model_id or "Media").split("!")[0]
        source = "Spotify" if "spotify" in source_raw.lower() else source_raw.replace(".exe", "")
        thumb = await _read_thumbnail_bytes(getattr(props, "thumbnail", None))
        return TrackInfo(
            title=title or "Unknown Track",
            artist=artist or source,
            album=album,
            source=source,
            is_playing=is_playing,
            thumbnail=thumb,
        )
    except Exception as e:  # noqa: BLE001
        log.debug("winrt now playing read failed: %s", e)
        return None


def _average_accent(frame: Frame) -> tuple[int, int, int]:
    d = frame.data
    total = WIDTH * HEIGHT
    r = sum(d[0::3]) // total
    g = sum(d[1::3]) // total
    b = sum(d[2::3]) // total
    # Boost dark covers so EQ bars remain vivid
    peak = max(r, g, b, 1)
    if peak < 120:
        scale = 160 / peak
        r = min(255, int(r * scale))
        g = min(255, int(g * scale))
        b = min(255, int(b * scale))
    return (max(30, r), max(30, g), max(30, b)) if (r + g + b) > 30 else (29, 185, 84)


def _draw_music_note(draw: ImageDraw.ImageDraw, color: tuple[int, int, int]) -> None:
    # Classic pixel Eighth-note centered in upper-middle area
    draw.rectangle([13, 7, 14, 18], fill=color)
    draw.rectangle([15, 7, 21, 9], fill=color)
    draw.rectangle([20, 9, 21, 16], fill=color)
    draw.rectangle([10, 16, 14, 19], fill=color)
    draw.rectangle([17, 14, 21, 17], fill=color)


def render_now_playing_frame(
    track: TrackInfo | None,
    art_frame: Frame | None,
    *,
    style: str = "album_art",
    tick: int = 0,
) -> Frame:
    if track is None:
        img = Image.new("RGB", (WIDTH, HEIGHT), (8, 11, 16))
        draw = ImageDraw.Draw(img)
        pulse = 0.65 + 0.35 * math.sin(tick * 0.4)
        green = (int(29 * pulse), int(185 * pulse), int(84 * pulse))
        draw.ellipse([5, 4, 26, 25], outline=(24, 34, 46))
        _draw_music_note(draw, green)
        for x in (11, 15, 19):
            draw.rectangle([x, 26, x + 1, 27], fill=(45, 58, 72))
        return Frame.from_image(img)

    if art_frame is not None and style == "album_art":
        img = art_frame.to_image()
        draw = ImageDraw.Draw(img)
        # Tiny status badge in bottom-right corner
        draw.rectangle([25, 26, 31, 31], fill=(6, 8, 12))
        if track.is_playing:
            for idx, x in enumerate((26, 28, 30)):
                h = 1 + int(3 * (0.5 + 0.5 * math.sin(tick * 0.9 + idx * 1.6)))
                draw.line([x, 30, x, 30 - h], fill=(29, 215, 96))
        else:
            draw.line([27, 27, 27, 30], fill=(255, 176, 0))
            draw.line([29, 27, 29, 30], fill=(255, 176, 0))
        return Frame.from_image(img)

    # Either "album_eq" or no artwork fallback
    if art_frame is not None:
        cropped = art_frame.to_image().crop((0, 4, WIDTH, 28))
        img = Image.new("RGB", (WIDTH, HEIGHT), (8, 10, 14))
        img.paste(cropped, (0, 0))
        accent = _average_accent(art_frame)
    else:
        img = Image.new("RGB", (WIDTH, HEIGHT), (10, 13, 20))
        draw_bg = ImageDraw.Draw(img)
        draw_bg.ellipse([6, 2, 25, 21], fill=(18, 28, 24), outline=(29, 185, 84))
        _draw_music_note(draw_bg, (29, 215, 96))
        accent = (29, 215, 96)

    draw = ImageDraw.Draw(img)
    draw.rectangle([0, 24, WIDTH - 1, HEIGHT - 1], fill=(6, 8, 12))
    for i in range(8):
        x0 = 1 + i * 4
        if track.is_playing:
            level = 2 + int(5 * (0.5 + 0.5 * math.sin(tick * 0.85 + i * 0.9)))
        else:
            level = 1
        col = accent if i % 2 == 0 else (29, 215, 96)
        if not track.is_playing:
            col = (90, 96, 110)
        draw.rectangle([x0, HEIGHT - level, x0 + 2, HEIGHT - 1], fill=col)
    return Frame.from_image(img)
