"""LED-calibrated image and GIF processing pipeline for the 32x32 matrix.

Supports nearest/Lanczos resizing, LED gamma correction, contrast/saturation tuning,
Floyd-Steinberg and Bayer ordered dithering, palette quantization, and GIF frame optimization.
"""

from __future__ import annotations

import io
from dataclasses import dataclass
from enum import Enum
from typing import Sequence

from PIL import Image, ImageEnhance, ImageOps, ImageSequence, UnidentifiedImageError

from .framebuffer import HEIGHT, WIDTH, Frame

MAX_UPLOAD_BYTES = 20 * 1024 * 1024
MAX_GIF_FRAMES = 60
MIN_FRAME_MS = 40
MAX_BLE_GIF_BYTES = 200 * 1024  # conservative ceiling for reliable BLE GIF uploads

# 4x4 Bayer threshold matrix normalized to [-0.5, 0.5]
_BAYER_4X4 = (
    (0, 8, 2, 10),
    (12, 4, 14, 6),
    (3, 11, 1, 9),
    (15, 7, 13, 5),
)


class ResizeMode(str, Enum):
    FIT = "fit"  # letterbox, keep everything visible
    FILL = "fill"  # crop to fill the square
    STRETCH = "stretch"


class DitherMode(str, Enum):
    NONE = "none"
    FLOYD_STEINBERG = "floyd_steinberg"
    BAYER = "bayer"


@dataclass(frozen=True)
class MediaOptions:
    resize: ResizeMode = ResizeMode.FIT
    pixel_art: bool = False
    dither: DitherMode = DitherMode.NONE
    gamma: float = 1.0  # 0.4..3.0; >1 deepens midtones for RGB LEDs
    contrast: float = 1.0  # 0.5..2.0
    saturation: float = 1.0  # 0.0..2.0
    colors: int = 256  # 2..256; <256 or with dithering quantizes palette
    background: tuple[int, int, int] = (0, 0, 0)
    max_frames: int = MAX_GIF_FRAMES
    frame_ms_override: int | None = None

    def __post_init__(self) -> None:
        if not 0.4 <= self.gamma <= 3.0:
            raise ValueError("gamma must be between 0.4 and 3.0")
        if not 0.5 <= self.contrast <= 2.0:
            raise ValueError("contrast must be between 0.5 and 2.0")
        if not 0.0 <= self.saturation <= 2.0:
            raise ValueError("saturation must be between 0.0 and 2.0")
        if not 2 <= self.colors <= 256:
            raise ValueError("colors must be between 2 and 256")
        if not 1 <= self.max_frames <= MAX_GIF_FRAMES:
            raise ValueError(f"max_frames must be between 1 and {MAX_GIF_FRAMES}")


@dataclass(frozen=True)
class ProcessedAnimation:
    frames: list[Frame]
    durations_ms: list[int]
    gif_bytes: bytes


def _flatten_rgb(img: Image.Image, background: tuple[int, int, int]) -> Image.Image:
    rgba = img.convert("RGBA")
    flat = Image.new("RGBA", rgba.size, (*background, 255))
    flat.alpha_composite(rgba)
    return flat.convert("RGB")


def _resize_32(img: Image.Image, resize: ResizeMode, pixel_art: bool, background: tuple[int, int, int]) -> Image.Image:
    resample = Image.Resampling.NEAREST if pixel_art else Image.Resampling.LANCZOS
    size = (WIDTH, HEIGHT)
    if resize == ResizeMode.FILL:
        return ImageOps.fit(img, size, method=resample)
    if resize == ResizeMode.STRETCH:
        return img.resize(size, resample)
    contained = ImageOps.contain(img, size, method=resample)
    out = Image.new("RGB", size, background)
    out.paste(contained, ((WIDTH - contained.width) // 2, (HEIGHT - contained.height) // 2))
    return out


def _apply_gamma(img: Image.Image, gamma: float) -> Image.Image:
    if abs(gamma - 1.0) < 1e-3:
        return img
    lut = [min(255, max(0, round(((i / 255.0) ** gamma) * 255.0))) for i in range(256)]
    return img.point(lut * 3)


def _apply_bayer_dither(img: Image.Image, colors: int) -> Image.Image:
    """Ordered 4x4 Bayer dithering toward a uniform RGB cube sized to `colors`."""
    levels = max(2, round(colors ** (1 / 3)))
    step = 255.0 / (levels - 1)
    src = img.convert("RGB")
    out = Image.new("RGB", src.size)
    spx = src.load()
    opx = out.load()
    w, h = src.size
    for y in range(h):
        row = _BAYER_4X4[y & 3]
        for x in range(w):
            threshold = (row[x & 3] / 16.0 - 0.5) * step
            r, g, b = spx[x, y]
            opx[x, y] = (
                min(255, max(0, round(round((r + threshold) / step) * step))),
                min(255, max(0, round(round((g + threshold) / step) * step))),
                min(255, max(0, round(round((b + threshold) / step) * step))),
            )
    return out


def process_pil_frame(img: Image.Image, options: MediaOptions) -> Frame:
    rgb = _flatten_rgb(img, options.background)
    rgb = _resize_32(rgb, options.resize, options.pixel_art, options.background)
    if abs(options.contrast - 1.0) >= 1e-3:
        rgb = ImageEnhance.Contrast(rgb).enhance(options.contrast)
    if abs(options.saturation - 1.0) >= 1e-3:
        rgb = ImageEnhance.Color(rgb).enhance(options.saturation)
    rgb = _apply_gamma(rgb, options.gamma)

    if options.dither == DitherMode.BAYER:
        rgb = _apply_bayer_dither(rgb, options.colors)
    elif options.dither == DitherMode.FLOYD_STEINBERG:
        # Build an adaptive palette first, then apply Floyd-Steinberg error diffusion onto it.
        pal = rgb.quantize(colors=options.colors, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.NONE)
        rgb = rgb.quantize(palette=pal, dither=Image.Dither.FLOYDSTEINBERG).convert("RGB")
    elif options.colors < 256:
        rgb = rgb.quantize(colors=options.colors, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.NONE).convert("RGB")
    return Frame.from_image(rgb)


def _open_image(data: bytes) -> Image.Image:
    if not data:
        raise ValueError("the file is empty")
    if len(data) > MAX_UPLOAD_BYTES:
        raise ValueError("the file is larger than 20 MB")
    try:
        return Image.open(io.BytesIO(data))
    except (UnidentifiedImageError, OSError) as e:
        raise ValueError("the file is not a supported image") from e


def is_animated_image(data: bytes) -> bool:
    img = _open_image(data)
    return bool(getattr(img, "is_animated", False) and getattr(img, "n_frames", 1) > 1)


def image_bytes_to_frame(
    data: bytes,
    resize: ResizeMode = ResizeMode.FIT,
    pixel_art: bool = False,
    background: tuple[int, int, int] = (0, 0, 0),
    *,
    options: MediaOptions | None = None,
) -> Frame:
    opts = options or MediaOptions(resize=resize, pixel_art=pixel_art, background=background)
    img = _open_image(data)
    img.seek(0)
    img = ImageOps.exif_transpose(img)
    return process_pil_frame(img, opts)


def encode_frames_to_gif(frames: Sequence[Frame], durations_ms: Sequence[int], *, colors: int = 128) -> bytes:
    if not frames:
        raise ValueError("at least one frame is required to encode a GIF")
    if len(frames) != len(durations_ms):
        raise ValueError("frames and durations_ms must have the same length")
    clamped = [max(MIN_FRAME_MS, int(d)) for d in durations_ms]

    # Deduplicate consecutive identical frames by merging their durations.
    dedup_frames: list[Frame] = []
    dedup_durations: list[int] = []
    for frame, dur in zip(frames, clamped):
        if dedup_frames and dedup_frames[-1].data == frame.data:
            dedup_durations[-1] += dur
        else:
            dedup_frames.append(frame)
            dedup_durations.append(dur)

    pil_frames = [
        f.to_image().quantize(colors=min(256, max(2, colors)), method=Image.Quantize.MEDIANCUT, dither=Image.Dither.NONE)
        for f in dedup_frames
    ]
    buf = io.BytesIO()
    pil_frames[0].save(
        buf,
        format="GIF",
        save_all=True,
        append_images=pil_frames[1:],
        duration=dedup_durations,
        loop=0,
        optimize=True,
        disposal=2,
    )
    return buf.getvalue()


def gif_bytes_to_animation(data: bytes, options: MediaOptions | None = None) -> ProcessedAnimation:
    opts = options or MediaOptions()
    img = _open_image(data)
    raw_frames: list[Frame] = []
    durations: list[int] = []

    total_frames = getattr(img, "n_frames", 1)
    step = max(1, (total_frames + opts.max_frames - 1) // opts.max_frames)

    for idx, pil_frame in enumerate(ImageSequence.Iterator(img)):
        if idx % step != 0:
            continue
        if len(raw_frames) >= opts.max_frames:
            break
        dur = opts.frame_ms_override or int(pil_frame.info.get("duration") or 100)
        raw_frames.append(process_pil_frame(pil_frame.copy(), opts))
        durations.append(max(MIN_FRAME_MS, dur * step))

    if not raw_frames:
        raise ValueError("no frames could be read from the image")

    # Deduplicate consecutive identical frames
    frames: list[Frame] = []
    merged_durations: list[int] = []
    for f, d in zip(raw_frames, durations):
        if frames and frames[-1].data == f.data:
            merged_durations[-1] += d
        else:
            frames.append(f)
            merged_durations.append(d)

    # Encode GIF, shrinking palette if needed to stay within BLE size budget
    gif_bytes = b""
    for palette_size in (min(opts.colors, 128), 64, 32, 16):
        gif_bytes = encode_frames_to_gif(frames, merged_durations, colors=palette_size)
        if len(gif_bytes) <= MAX_BLE_GIF_BYTES:
            break
    if len(gif_bytes) > MAX_BLE_GIF_BYTES:
        raise ValueError(
            f"GIF is still {len(gif_bytes) // 1024} KB after optimization (limit {MAX_BLE_GIF_BYTES // 1024} KB). "
            "Reduce frame count or color count."
        )
    return ProcessedAnimation(frames=frames, durations_ms=merged_durations, gif_bytes=gif_bytes)
