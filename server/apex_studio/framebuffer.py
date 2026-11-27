"""The 32x32 RGB framebuffer shared by the simulator, media pipeline, streaming and the browser."""

from __future__ import annotations

import io
from dataclasses import dataclass

from PIL import Image

WIDTH = 32
HEIGHT = 32
FRAME_BYTES = WIDTH * HEIGHT * 3


@dataclass(frozen=True)
class Frame:
    data: bytes

    def __post_init__(self) -> None:
        if len(self.data) != FRAME_BYTES:
            raise ValueError(f"a frame must be exactly {FRAME_BYTES} bytes, got {len(self.data)}")

    @classmethod
    def blank(cls, color: tuple[int, int, int] = (0, 0, 0)) -> "Frame":
        return cls(bytes(color) * (WIDTH * HEIGHT))

    @classmethod
    def from_image(cls, img: Image.Image) -> "Frame":
        if img.size != (WIDTH, HEIGHT):
            raise ValueError(f"image must be {WIDTH}x{HEIGHT}, got {img.size}")
        return cls(img.convert("RGB").tobytes())

    def to_image(self) -> Image.Image:
        return Image.frombytes("RGB", (WIDTH, HEIGHT), self.data)

    def to_png(self) -> bytes:
        buf = io.BytesIO()
        self.to_image().save(buf, "PNG", optimize=True)
        return buf.getvalue()

    def pixel(self, x: int, y: int) -> tuple[int, int, int]:
        i = (y * WIDTH + x) * 3
        return self.data[i], self.data[i + 1], self.data[i + 2]

    def scaled(self, factor: float) -> "Frame":
        if factor >= 1:
            return self
        factor = max(0.0, factor)
        return Frame(bytes(int(v * factor) for v in self.data))

    def is_blank(self) -> bool:
        return not any(self.data)
