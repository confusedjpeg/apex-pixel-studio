"""Converting uploaded images into 32x32 frames. (Phase 2 adds dithering, gamma and GIF support.)"""

from __future__ import annotations

import io
from enum import Enum

from PIL import Image, ImageOps, UnidentifiedImageError

from .framebuffer import HEIGHT, WIDTH, Frame

MAX_UPLOAD_BYTES = 20 * 1024 * 1024


class ResizeMode(str, Enum):
    FIT = "fit"  # letterbox, keep everything visible
    FILL = "fill"  # crop to fill the square
    STRETCH = "stretch"


def image_bytes_to_frame(
    data: bytes,
    resize: ResizeMode = ResizeMode.FIT,
    pixel_art: bool = False,
    background: tuple[int, int, int] = (0, 0, 0),
) -> Frame:
    if not data:
        raise ValueError("the file is empty")
    if len(data) > MAX_UPLOAD_BYTES:
        raise ValueError("the file is larger than 20 MB")
    try:
        img = Image.open(io.BytesIO(data))
        img.seek(0)
        img = ImageOps.exif_transpose(img)
    except (UnidentifiedImageError, OSError) as e:
        raise ValueError("the file is not a supported image") from e

    # flatten transparency onto the background
    rgba = img.convert("RGBA")
    flat = Image.new("RGBA", rgba.size, (*background, 255))
    flat.alpha_composite(rgba)
    img = flat.convert("RGB")

    resample = Image.Resampling.NEAREST if pixel_art else Image.Resampling.LANCZOS
    size = (WIDTH, HEIGHT)
    if resize == ResizeMode.FILL:
        out = ImageOps.fit(img, size, method=resample)
    elif resize == ResizeMode.STRETCH:
        out = img.resize(size, resample)
    else:
        contained = ImageOps.contain(img, size, method=resample)
        out = Image.new("RGB", size, background)
        out.paste(contained, ((WIDTH - contained.width) // 2, (HEIGHT - contained.height) // 2))
    return Frame.from_image(out)
