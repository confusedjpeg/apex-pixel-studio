"""Builders for chunked uploads (images). Each returned item is one 4096-byte "large packet" incl. header;
the transport splits it into BLE writes and waits for the device's acknowledgement after each one."""

from __future__ import annotations

import zlib

CHUNK_SIZE = 4096
INDEX_SHOW_NOW = 13  # 0..11 are storage slots, 13 shows the image right away
DEFAULT_DISPLAY_TIME = 5
TYPE_GIF = 1
TYPE_STATIC_IMAGE = 2
STATIC_HEADER_SIZE = 16
DIY_HEADER_SIZE = 9


def split(data: bytes, size: int) -> list[bytes]:
    return [data[i : i + size] for i in range(0, len(data), size)]


def _chunked_material(data: bytes, *, material_type: int, index: int, display_time: int) -> list[bytes]:
    if not data:
        raise ValueError("upload data is empty")
    if not 0 <= index <= 255:
        raise ValueError("index must fit in one byte")
    total = len(data).to_bytes(4, "little")
    crc = (zlib.crc32(data) & 0xFFFFFFFF).to_bytes(4, "little")
    chunks = []
    for i, chunk in enumerate(split(data, CHUNK_SIZE)):
        header = bytearray(STATIC_HEADER_SIZE)
        header[0:2] = (len(chunk) + STATIC_HEADER_SIZE).to_bytes(2, "little")
        header[2] = material_type
        header[3] = 0
        header[4] = 2 if i > 0 else 0
        header[5:9] = total
        header[9:13] = crc
        header[13:15] = display_time.to_bytes(2, "little")
        header[15] = index
        chunks.append(bytes(header) + chunk)
    return chunks


def static_image_chunks(
    data: bytes, *, index: int = INDEX_SHOW_NOW, display_time: int = DEFAULT_DISPLAY_TIME
) -> list[bytes]:
    """Static image upload (what the official app uses for photos). `data` may be PNG or raw RGB."""
    return _chunked_material(data, material_type=TYPE_STATIC_IMAGE, index=index, display_time=display_time)


def gif_chunks(
    data: bytes, *, index: int = INDEX_SHOW_NOW, display_time: int = DEFAULT_DISPLAY_TIME
) -> list[bytes]:
    """Animated GIF upload. Same 16-byte header layout as static images, with material type 1."""
    return _chunked_material(data, material_type=TYPE_GIF, index=index, display_time=display_time)


def diy_image_chunks(rgb: bytes) -> list[bytes]:
    """Raw RGB upload in DIY mode (requires `diy_mode(1)` first)."""
    if not rgb:
        raise ValueError("image data is empty")
    total = len(rgb).to_bytes(4, "little")
    chunks = []
    for i, chunk in enumerate(split(rgb, CHUNK_SIZE)):
        header = bytearray(DIY_HEADER_SIZE)
        header[0:2] = (len(chunk) + DIY_HEADER_SIZE).to_bytes(2, "little")
        header[2] = 0
        header[3] = 0
        header[4] = 2 if i > 0 else 0
        header[5:9] = total
        chunks.append(bytes(header) + chunk)
    return chunks
