"""Local asset library stored on disk under server/data/library/."""

from __future__ import annotations

import json
import uuid
from dataclasses import asdict, dataclass
from datetime import datetime, timezone
from pathlib import Path
from typing import Literal

from .framebuffer import Frame
from .media import encode_frames_to_gif, gif_bytes_to_animation, image_bytes_to_frame

AssetKind = Literal["image", "animation"]


@dataclass
class AssetMeta:
    id: str
    name: str
    kind: AssetKind
    frame_count: int
    frame_ms: int
    size_bytes: int
    created_at: str
    filename: str

    def to_dict(self) -> dict:
        return asdict(self)


class AssetLibrary:
    def __init__(self, root: Path) -> None:
        self.root = root
        self.root.mkdir(parents=True, exist_ok=True)
        self._index_path = self.root / "index.json"

    def _load_index(self) -> list[AssetMeta]:
        if not self._index_path.exists():
            return []
        try:
            raw = json.loads(self._index_path.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError):
            return []
        return [AssetMeta(**item) for item in raw]

    def _save_index(self, items: list[AssetMeta]) -> None:
        self._index_path.write_text(
            json.dumps([item.to_dict() for item in items], indent=2),
            encoding="utf-8",
        )

    def list_assets(self) -> list[AssetMeta]:
        return self._load_index()

    def get_meta(self, asset_id: str) -> AssetMeta | None:
        for item in self._load_index():
            if item.id == asset_id:
                return item
        return None

    def read_bytes(self, asset_id: str) -> tuple[AssetMeta, bytes]:
        meta = self.get_meta(asset_id)
        if meta is None:
            raise KeyError(f"asset {asset_id!r} not found")
        path = self.root / meta.filename
        if not path.exists():
            raise KeyError(f"asset file for {asset_id!r} is missing")
        return meta, path.read_bytes()

    def save_image(self, name: str, frame: Frame) -> AssetMeta:
        png = frame.to_png()
        return self._store(name=name, kind="image", payload=png, ext="png", frame_count=1, frame_ms=0)

    def save_animation(self, name: str, frames: list[Frame], durations_ms: list[int], gif_bytes: bytes | None = None) -> AssetMeta:
        payload = gif_bytes if gif_bytes is not None else encode_frames_to_gif(frames, durations_ms)
        avg_ms = round(sum(durations_ms) / len(durations_ms)) if durations_ms else 120
        return self._store(name=name, kind="animation", payload=payload, ext="gif", frame_count=len(frames), frame_ms=avg_ms)

    def _store(self, *, name: str, kind: AssetKind, payload: bytes, ext: str, frame_count: int, frame_ms: int) -> AssetMeta:
        clean_name = name.strip() or "Untitled"
        asset_id = uuid.uuid4().hex[:10]
        filename = f"{asset_id}.{ext}"
        (self.root / filename).write_bytes(payload)
        meta = AssetMeta(
            id=asset_id,
            name=clean_name[:64],
            kind=kind,
            frame_count=frame_count,
            frame_ms=frame_ms,
            size_bytes=len(payload),
            created_at=datetime.now(timezone.utc).isoformat(timespec="seconds"),
            filename=filename,
        )
        items = self._load_index()
        items.insert(0, meta)
        self._save_index(items)
        return meta

    def delete(self, asset_id: str) -> bool:
        items = self._load_index()
        kept = []
        removed: AssetMeta | None = None
        for item in items:
            if item.id == asset_id:
                removed = item
            else:
                kept.append(item)
        if removed is None:
            return False
        (self.root / removed.filename).unlink(missing_ok=True)
        self._save_index(kept)
        return True

    def load_frames(self, asset_id: str) -> tuple[AssetMeta, list[Frame], list[int], bytes]:
        meta, raw = self.read_bytes(asset_id)
        if meta.kind == "animation":
            anim = gif_bytes_to_animation(raw)
            return meta, anim.frames, anim.durations_ms, raw
        frame = image_bytes_to_frame(raw, pixel_art=True)
        return meta, [frame], [0], raw
