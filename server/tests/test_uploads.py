import zlib

import pytest

from apex_studio.protocol import UploadStatus, parse_command_ack, parse_upload_status
from apex_studio.protocol.commands import BRIGHTNESS
from apex_studio.protocol.uploads import diy_image_chunks, static_image_chunks


def test_static_image_single_chunk_header():
    data = bytes(range(200))
    [chunk] = static_image_chunks(data)
    assert len(chunk) == 216
    assert chunk[0:2] == (216).to_bytes(2, "little")
    assert chunk[2] == 2 and chunk[3] == 0 and chunk[4] == 0
    assert chunk[5:9] == (200).to_bytes(4, "little")
    assert chunk[9:13] == zlib.crc32(data).to_bytes(4, "little")
    assert chunk[13:15] == (5).to_bytes(2, "little")
    assert chunk[15] == 13
    assert chunk[16:] == data


def test_static_image_multi_chunk_continuation_flag():
    data = bytes(5000)
    chunks = static_image_chunks(data)
    assert [len(c) for c in chunks] == [4096 + 16, 904 + 16]
    assert chunks[0][4] == 0 and chunks[1][4] == 2
    assert chunks[1][5:9] == (5000).to_bytes(4, "little")


def test_static_image_rejects_empty():
    with pytest.raises(ValueError):
        static_image_chunks(b"")


def test_diy_chunks_for_full_frame():
    rgb = bytes(32 * 32 * 3)
    [chunk] = diy_image_chunks(rgb)
    assert chunk[:9] == bytes([0x09, 0x0C, 0, 0, 0]) + (3072).to_bytes(4, "little")
    assert len(chunk) == 3081


def test_parse_command_ack():
    assert parse_command_ack(bytes([5, 0, 4, 0x80, 1])) == (BRIGHTNESS, 1)
    assert parse_command_ack(bytes([1, 2, 3])) is None


@pytest.mark.parametrize(
    "data,expected",
    [
        (bytes([5, 0, 2, 0, 1]), UploadStatus.NEXT),
        (bytes([5, 0, 2, 0, 3]), UploadStatus.FINISHED),
        (bytes([5, 0, 2, 0, 0]), UploadStatus.ERROR),
        (bytes([5, 0, 0, 0, 2]), UploadStatus.NEXT),
        (bytes([5, 0, 0, 0, 1]), UploadStatus.FINISHED),
        (bytes([5, 0, 4, 0x80, 1]), None),
    ],
)
def test_parse_upload_status(data, expected):
    assert parse_upload_status(data) == expected
