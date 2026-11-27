import zlib

import pytest

from apex_studio.protocol.text import (
    SEPARATOR_LARGE,
    SEPARATOR_SMALL,
    TextColorMode,
    TextMode,
    cell_to_bitmap,
    render_cells,
    text_packet,
)
from PIL import Image


def test_cell_bitmap_lsb_is_leftmost():
    img = Image.new("1", (8, 16), 0)
    img.putpixel((0, 0), 1)
    img.putpixel((7, 1), 1)
    bits = cell_to_bitmap(img)
    assert len(bits) == 16
    assert bits[0] == 0b0000_0001
    assert bits[1] == 0b1000_0000


def test_small_font_uses_compact_cells():
    w, h, cells = render_cells("Hi", font_size=10)
    assert (w, h) == (8, 16) and len(cells) == 2


def test_large_font_uses_big_cells():
    w, h, _ = render_cells("W", font_size=28)
    assert (w, h) == (16, 32)


def test_text_packet_layout():
    pkt = text_packet("AB", mode=TextMode.MARQUEE, speed=80, color_mode=TextColorMode.RGB, color=(1, 2, 3), font_size=10)
    header, body = pkt[:16], pkt[16:]
    assert header[0:2] == len(pkt).to_bytes(2, "little")
    assert header[2:5] == b"\x03\x00\x00"
    assert header[5:9] == len(body).to_bytes(4, "little")
    assert header[9:13] == zlib.crc32(body).to_bytes(4, "little")
    assert header[13:16] == b"\x00\x00\x0c"
    assert body[:14] == bytes([2, 0, 0, 1, 1, 80, 1, 1, 2, 3, 0, 0, 0, 0])
    assert body[14:18] in (SEPARATOR_SMALL, SEPARATOR_LARGE)


def test_text_packet_validation():
    with pytest.raises(ValueError):
        text_packet("")
    with pytest.raises(ValueError):
        text_packet("x" * 500)
