"""Tiny 3x5 pixel font used by the simulator for clocks, timers and scoreboards."""

from __future__ import annotations

from PIL import ImageDraw

GLYPHS: dict[str, tuple[str, ...]] = {
    "0": ("###", "#.#", "#.#", "#.#", "###"),
    "1": (".#.", "##.", ".#.", ".#.", "###"),
    "2": ("###", "..#", "###", "#..", "###"),
    "3": ("###", "..#", "###", "..#", "###"),
    "4": ("#.#", "#.#", "###", "..#", "..#"),
    "5": ("###", "#..", "###", "..#", "###"),
    "6": ("###", "#..", "###", "#.#", "###"),
    "7": ("###", "..#", "..#", ".#.", ".#."),
    "8": ("###", "#.#", "###", "#.#", "###"),
    "9": ("###", "#.#", "###", "..#", "###"),
    ":": (".", "#", ".", "#", "."),
    "-": ("...", "...", "###", "...", "..."),
    "/": ("..#", "..#", ".#.", "#..", "#.."),
    " ": ("...", "...", "...", "...", "..."),
}
HEIGHT = 5


def _glyph(ch: str) -> tuple[str, ...]:
    return GLYPHS.get(ch, GLYPHS[" "])


def text_width(text: str, scale: int = 1, spacing: int = 1) -> int:
    if not text:
        return 0
    return sum(len(_glyph(c)[0]) * scale for c in text) + spacing * (len(text) - 1)


def draw_text(
    draw: ImageDraw.ImageDraw,
    text: str,
    x: int,
    y: int,
    color: tuple[int, int, int],
    scale: int = 1,
    spacing: int = 1,
) -> None:
    cx = x
    for ch in text:
        glyph = _glyph(ch)
        for row, line in enumerate(glyph):
            for col, cell in enumerate(line):
                if cell == "#":
                    px, py = cx + col * scale, y + row * scale
                    draw.rectangle([px, py, px + scale - 1, py + scale - 1], fill=color)
        cx += len(glyph[0]) * scale + spacing


def draw_centered(
    draw: ImageDraw.ImageDraw, text: str, y: int, color: tuple[int, int, int], scale: int = 1, width: int = 32
) -> None:
    draw_text(draw, text, (width - text_width(text, scale)) // 2, y, color, scale)
