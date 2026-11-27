"""Native scrolling text: characters are sent as 1-bit bitmaps and animated by the device itself."""

from __future__ import annotations

import zlib
from enum import IntEnum
from functools import lru_cache

from PIL import Image, ImageDraw, ImageFont

from .commands import RGB, check_color

SEPARATOR_SMALL = b"\x02\xff\xff\xff"  # 8x16 cells
SEPARATOR_LARGE = b"\x05\xff\xff\xff"  # 16x32 cells
MAX_TEXT_LENGTH = 120


class TextMode(IntEnum):
    REPLACE = 0
    MARQUEE = 1
    REVERSED_MARQUEE = 2
    RISING = 3
    LOWERING = 4
    BLINKING = 5
    FADING = 6
    TETRIS = 7
    FILLING = 8


class TextColorMode(IntEnum):
    WHITE = 0
    RGB = 1
    RAINBOW_1 = 2
    RAINBOW_2 = 3
    RAINBOW_3 = 4
    RAINBOW_4 = 5


@lru_cache(maxsize=8)
def load_font(size: int) -> ImageFont.ImageFont | ImageFont.FreeTypeFont:
    try:
        return ImageFont.load_default(size=size)
    except (TypeError, OSError):  # very old Pillow / no FreeType
        return ImageFont.load_default()


def render_cells(text: str, font_size: int = 16) -> tuple[int, int, list[Image.Image]]:
    """Renders each character into a 1-bit cell. Uses compact 8x16 cells if every glyph fits, else 16x32."""
    font = load_font(font_size)
    probe = ImageDraw.Draw(Image.new("1", (1, 1), 0))
    max_w = max_h = 0
    for ch in text:
        _, _, w, h = probe.textbbox((0, 0), ch, font=font)
        max_w, max_h = max(max_w, w), max(max_h, h)
    cell_w, cell_h = (8, 16) if max_w <= 8 and max_h <= 16 else (16, 32)

    cells = []
    for ch in text:
        img = Image.new("1", (cell_w, cell_h), 0)
        draw = ImageDraw.Draw(img)
        _, _, w, h = draw.textbbox((0, 0), ch, font=font)
        draw.text(((cell_w - w) // 2, (cell_h - h) // 2), ch, fill=1, font=font)
        cells.append(img)
    return cell_w, cell_h, cells


def cell_to_bitmap(img: Image.Image) -> bytes:
    """Row by row, 8 pixels per byte, least significant bit = leftmost pixel."""
    w, h = img.size
    out = bytearray()
    px = img.load()
    for y in range(h):
        byte = 0
        for x in range(w):
            if x % 8 == 0:
                byte = 0
            if px[x, y]:
                byte |= 1 << (x % 8)
            if x % 8 == 7 or x == w - 1:
                out.append(byte)
    return bytes(out)


def text_bitmaps(text: str, font_size: int = 16) -> bytes:
    cell_w, _, cells = render_cells(text, font_size)
    sep = SEPARATOR_SMALL if cell_w == 8 else SEPARATOR_LARGE
    return b"".join(sep + cell_to_bitmap(c) for c in cells)


def text_packet(
    text: str,
    *,
    mode: int = TextMode.MARQUEE,
    speed: int = 95,
    color_mode: int = TextColorMode.RGB,
    color: RGB = (255, 255, 255),
    background: RGB | None = None,
    font_size: int = 16,
) -> bytes:
    if not text:
        raise ValueError("text must not be empty")
    if len(text) > MAX_TEXT_LENGTH:
        raise ValueError(f"text must be at most {MAX_TEXT_LENGTH} characters")
    if not 1 <= speed <= 100:
        raise ValueError("speed must be between 1 and 100")
    mode = TextMode(mode)
    color_mode = TextColorMode(color_mode)
    color = check_color(color)
    bg_mode = 0 if background is None else 1
    bg = check_color(background) if background is not None else (0, 0, 0)

    metadata = bytearray(
        [*len(text).to_bytes(2, "little"), 0, 1, int(mode), speed, int(color_mode), *color, bg_mode, *bg]
    )
    packet = bytes(metadata) + text_bitmaps(text, font_size)

    header = bytearray(16)
    header[0:2] = (len(packet) + 16).to_bytes(2, "little")
    header[2:5] = b"\x03\x00\x00"
    header[5:9] = len(packet).to_bytes(4, "little")
    header[9:13] = (zlib.crc32(packet) & 0xFFFFFFFF).to_bytes(4, "little")
    header[13:16] = b"\x00\x00\x0c"
    return bytes(header) + packet
