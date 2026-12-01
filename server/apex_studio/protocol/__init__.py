"""Pure iDotMatrix protocol encoders: everything here turns arguments into bytes, without any I/O."""

from .acks import UploadStatus, parse_command_ack, parse_upload_status
from .commands import (
    ACKNOWLEDGED_COMMANDS,
    ChronographMode,
    ClockStyle,
    CountdownMode,
    Opcode,
    brightness,
    build_command,
    chronograph,
    clock,
    countdown,
    diy_mode,
    flip,
    fullscreen_color,
    graffiti,
    is_acknowledged,
    power,
    scoreboard,
    set_time,
)
from .delta import DeltaPlan, build_delta_plan
from .text import TextColorMode, TextMode, render_cells, text_packet
from .uploads import diy_image_chunks, gif_chunks, static_image_chunks

__all__ = [
    "ACKNOWLEDGED_COMMANDS",
    "ChronographMode",
    "ClockStyle",
    "CountdownMode",
    "DeltaPlan",
    "Opcode",
    "TextColorMode",
    "TextMode",
    "UploadStatus",
    "brightness",
    "build_command",
    "build_delta_plan",
    "chronograph",
    "clock",
    "countdown",
    "diy_image_chunks",
    "diy_mode",
    "flip",
    "fullscreen_color",
    "gif_chunks",
    "graffiti",
    "is_acknowledged",
    "parse_command_ack",
    "parse_upload_status",
    "power",
    "render_cells",
    "scoreboard",
    "set_time",
    "static_image_chunks",
    "text_packet",
]
