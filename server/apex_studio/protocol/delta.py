"""Pure 32x32 framebuffer diffing into iDotMatrix graffiti pixel batches."""

from __future__ import annotations

from dataclasses import dataclass

from ..framebuffer import HEIGHT, WIDTH, Frame
from .commands import MAX_GRAFFITI_POINTS, RGB, graffiti


@dataclass(frozen=True)
class DeltaPlan:
    changed_pixels: int
    packets: list[bytes]
    use_full_frame: bool


def build_delta_plan(
    prev: Frame | None,
    curr: Frame,
    *,
    max_changed_pixels: int = 180,
    max_color_groups: int = 12,
) -> DeltaPlan:
    if prev is None:
        return DeltaPlan(changed_pixels=WIDTH * HEIGHT, packets=[], use_full_frame=True)
    if prev.data == curr.data:
        return DeltaPlan(changed_pixels=0, packets=[], use_full_frame=False)

    groups: dict[RGB, list[tuple[int, int]]] = {}
    changed = 0
    p_data = prev.data
    c_data = curr.data

    for idx in range(WIDTH * HEIGHT):
        off = idx * 3
        if (
            p_data[off] != c_data[off]
            or p_data[off + 1] != c_data[off + 1]
            or p_data[off + 2] != c_data[off + 2]
        ):
            changed += 1
            if changed > max_changed_pixels:
                return DeltaPlan(changed_pixels=changed, packets=[], use_full_frame=True)
            rgb: RGB = (c_data[off], c_data[off + 1], c_data[off + 2])
            pts = groups.get(rgb)
            if pts is None:
                if len(groups) >= max_color_groups:
                    return DeltaPlan(changed_pixels=changed, packets=[], use_full_frame=True)
                pts = []
                groups[rgb] = pts
            pts.append((idx % WIDTH, idx // WIDTH))

    packets: list[bytes] = []
    for rgb, pts in sorted(groups.items(), key=lambda item: len(item[1]), reverse=True):
        for i in range(0, len(pts), MAX_GRAFFITI_POINTS):
            packets.append(graffiti(rgb, pts[i : i + MAX_GRAFFITI_POINTS]))
    return DeltaPlan(changed_pixels=changed, packets=packets, use_full_frame=False)
