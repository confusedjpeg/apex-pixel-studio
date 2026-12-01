"""Runtime settings, read from environment variables."""

from __future__ import annotations

import os
from dataclasses import dataclass
from pathlib import Path

DEFAULT_DATA_DIR = Path(__file__).resolve().parents[1] / "data"


@dataclass(frozen=True)
class Settings:
    host: str = "127.0.0.1"
    port: int = 8765
    # Connect to this BLE address on startup (optional).
    device_address: str | None = None
    # How streamed frames are sent to the panel: "delta" (dirty-pixel graffiti), "diy", or "png".
    frame_encoding: str = "delta"
    # How often the browser preview is refreshed.
    preview_fps: float = 12.0
    # Where local library assets and schedules are persisted.
    data_dir: Path = DEFAULT_DATA_DIR

    @classmethod
    def from_env(cls) -> "Settings":
        encoding = os.getenv("APEX_FRAME_ENCODING", cls.frame_encoding).lower()
        if encoding not in ("delta", "png", "diy"):
            raise ValueError("APEX_FRAME_ENCODING must be 'delta', 'png', or 'diy'")
        data_env = os.getenv("APEX_DATA_DIR")
        return cls(
            host=os.getenv("APEX_HOST", cls.host),
            port=int(os.getenv("APEX_PORT", str(cls.port))),
            device_address=os.getenv("APEX_DEVICE_ADDRESS") or None,
            frame_encoding=encoding,
            preview_fps=float(os.getenv("APEX_PREVIEW_FPS", str(cls.preview_fps))),
            data_dir=Path(data_env) if data_env else cls.data_dir,
        )
