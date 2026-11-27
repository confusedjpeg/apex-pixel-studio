"""Parsing of device notifications (acknowledgements)."""

from __future__ import annotations

from enum import Enum

from .commands import Opcode

TYPE_DIY_IMAGE = 0
TYPE_GIF = 1
TYPE_IMAGE = 2


class UploadStatus(Enum):
    NEXT = "next"  # chunk received, send the next one
    FINISHED = "finished"  # upload complete (or the device already had the data)
    ERROR = "error"  # device rejected the data


def parse_command_ack(data: bytes) -> tuple[Opcode, int] | None:
    """`05 00 <opcode> <sub> <status>` -> (opcode, status). Status 0 means rejected."""
    if len(data) >= 5 and data[0] == 5 and data[1] == 0:
        return Opcode(data[2], data[3]), data[4]
    return None


def parse_upload_status(data: bytes) -> UploadStatus | None:
    """`05 00 <type> 00 <status>` sent after every 4096-byte chunk of an upload."""
    if len(data) < 5 or data[0] != 5 or data[1] != 0 or data[3] != 0:
        return None
    upload_type, status = data[2], data[4]
    if upload_type == TYPE_DIY_IMAGE:
        if status == 2:
            return UploadStatus.NEXT
        if status in (0, 1):
            return UploadStatus.FINISHED
    elif upload_type in (TYPE_GIF, TYPE_IMAGE):
        if status == 1:
            return UploadStatus.NEXT
        if status == 3:
            return UploadStatus.FINISHED
        if status in (0, 2):
            return UploadStatus.ERROR
    return None
