"""Runtime settings, read from environment variables."""

from __future__ import annotations

import os
from dataclasses import dataclass


@dataclass(frozen=True)
class Settings:
    host: str = "127.0.0.1"
    port: int = 8765
    # Connect to this BLE address on startup (optional).
    device_address: str | None = None
    # How streamed frames are sent to the panel: "png" (static image upload) or "diy" (raw RGB in DIY mode).
    frame_encoding: str = "png"
    # How often the browser preview is refreshed.
    preview_fps: float = 12.0

    @classmethod
    def from_env(cls) -> "Settings":
        encoding = os.getenv("APEX_FRAME_ENCODING", cls.frame_encoding).lower()
        if encoding not in ("png", "diy"):
            raise ValueError("APEX_FRAME_ENCODING must be 'png' or 'diy'")
        return cls(
            host=os.getenv("APEX_HOST", cls.host),
            port=int(os.getenv("APEX_PORT", str(cls.port))),
            device_address=os.getenv("APEX_DEVICE_ADDRESS") or None,
            frame_encoding=encoding,
            preview_fps=float(os.getenv("APEX_PREVIEW_FPS", str(cls.preview_fps))),
        )
