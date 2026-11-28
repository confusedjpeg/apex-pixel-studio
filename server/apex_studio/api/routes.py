"""REST endpoints under /api/v1. Every control endpoint returns the new status snapshot."""

from __future__ import annotations

import base64
from typing import Any

from fastapi import APIRouter, File, Form, HTTPException, Query, Request, UploadFile
from fastapi.responses import Response

from ..framebuffer import Frame
from ..media import (
    DitherMode,
    MediaOptions,
    ResizeMode,
    encode_frames_to_gif,
    gif_bytes_to_animation,
    image_bytes_to_frame,
    is_animated_image,
)
from ..protocol import ChronographMode, CountdownMode
from ..service import DeviceError, DisplayService
from . import models as m

router = APIRouter(prefix="/api/v1")

COUNTDOWN_ACTIONS = {
    "start": CountdownMode.START,
    "pause": CountdownMode.PAUSE,
    "restart": CountdownMode.RESTART,
    "stop": CountdownMode.STOP,
}
STOPWATCH_ACTIONS = {
    "reset": ChronographMode.RESET,
    "start": ChronographMode.START,
    "pause": ChronographMode.PAUSE,
    "resume": ChronographMode.RESUME,
}


def svc(request: Request) -> DisplayService:
    return request.app.state.service


async def run(request: Request, coro) -> dict[str, Any]:
    try:
        await coro
    except DeviceError as e:
        raise HTTPException(status_code=502, detail=str(e)) from e
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e)) from e
    return svc(request).status()


@router.get("/status")
async def get_status(request: Request) -> dict[str, Any]:
    return svc(request).status()


@router.get("/devices/scan")
async def scan_devices(request: Request, timeout: float = Query(5.0, ge=1, le=20)) -> dict[str, Any]:
    try:
        return {"devices": await svc(request).scan(timeout)}
    except DeviceError as e:
        raise HTTPException(status_code=502, detail=str(e)) from e


@router.post("/device/connect")
async def connect(request: Request, body: m.ConnectBody):
    return await run(request, svc(request).connect(body.address))


@router.post("/device/disconnect")
async def disconnect(request: Request):
    return await run(request, svc(request).disconnect())


@router.post("/display/power")
async def power(request: Request, body: m.PowerBody):
    return await run(request, svc(request).set_power(body.on))


@router.post("/display/brightness")
async def brightness(request: Request, body: m.BrightnessBody):
    return await run(request, svc(request).set_brightness(body.value))


@router.post("/display/flip")
async def flip(request: Request, body: m.FlipBody):
    return await run(request, svc(request).set_flipped(body.flipped))


@router.post("/display/time-sync")
async def time_sync(request: Request):
    return await run(request, svc(request).sync_time())


@router.post("/modes/clock")
async def clock(request: Request, body: m.ClockBody):
    return await run(request, svc(request).show_clock(body.style, body.show_date, body.hour24, m.hex_to_rgb(body.color)))


@router.post("/modes/countdown")
async def countdown(request: Request, body: m.CountdownBody):
    return await run(request, svc(request).countdown(COUNTDOWN_ACTIONS[body.action], body.minutes, body.seconds))


@router.post("/modes/stopwatch")
async def stopwatch(request: Request, body: m.StopwatchBody):
    return await run(request, svc(request).chronograph(STOPWATCH_ACTIONS[body.action]))


@router.post("/modes/scoreboard")
async def scoreboard(request: Request, body: m.ScoreboardBody):
    return await run(request, svc(request).show_scoreboard(body.left, body.right))


@router.post("/modes/color")
async def color(request: Request, body: m.ColorBody):
    return await run(request, svc(request).show_color(m.hex_to_rgb(body.color)))


@router.post("/modes/text")
async def text(request: Request, body: m.TextBody):
    return await run(
        request,
        svc(request).show_text(
            body.text,
            mode=body.mode,
            speed=body.speed,
            color_mode=body.color_mode,
            color=m.hex_to_rgb(body.color),
            background=m.hex_to_rgb(body.background) if body.background else None,
            font_size=body.font_size,
        ),
    )


def _parse_media_options(
    resize: ResizeMode,
    pixel_art: bool,
    dither: DitherMode,
    gamma: float,
    contrast: float,
    saturation: float,
    colors: int,
    max_frames: int,
) -> MediaOptions:
    try:
        return MediaOptions(
            resize=resize,
            pixel_art=pixel_art,
            dither=dither,
            gamma=gamma,
            contrast=contrast,
            saturation=saturation,
            colors=colors,
            max_frames=max_frames,
        )
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e)) from e


@router.post("/modes/image")
async def image(
    request: Request,
    file: UploadFile = File(...),
    resize: ResizeMode = Form(ResizeMode.FIT),
    pixel_art: bool = Form(False),
    dither: DitherMode = Form(DitherMode.NONE),
    gamma: float = Form(1.0),
    contrast: float = Form(1.0),
    saturation: float = Form(1.0),
    colors: int = Form(256),
    max_frames: int = Form(40),
    save_name: str | None = Form(None),
):
    data = await file.read()
    opts = _parse_media_options(resize, pixel_art, dither, gamma, contrast, saturation, colors, max_frames)
    try:
        animated = is_animated_image(data)
        if animated:
            anim = gif_bytes_to_animation(data, opts)
            if save_name:
                svc(request).library.save_animation(save_name, anim.frames, anim.durations_ms, anim.gif_bytes)
            return await run(request, svc(request).show_gif(anim.gif_bytes, anim.frames, anim.durations_ms))
        frame = image_bytes_to_frame(data, options=opts)
        if save_name:
            svc(request).library.save_image(save_name, frame)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e)) from e
    return await run(request, svc(request).show_image(frame))


@router.post("/media/preview")
async def media_preview(
    file: UploadFile = File(...),
    resize: ResizeMode = Form(ResizeMode.FIT),
    pixel_art: bool = Form(False),
    dither: DitherMode = Form(DitherMode.NONE),
    gamma: float = Form(1.0),
    contrast: float = Form(1.0),
    saturation: float = Form(1.0),
    colors: int = Form(256),
    max_frames: int = Form(40),
) -> dict[str, Any]:
    """Process an image or GIF with LED tuning options and return a browser preview without pushing to hardware."""
    data = await file.read()
    opts = _parse_media_options(resize, pixel_art, dither, gamma, contrast, saturation, colors, max_frames)
    try:
        if is_animated_image(data):
            anim = gif_bytes_to_animation(data, opts)
            return {
                "kind": "animation",
                "frame_count": len(anim.frames),
                "size_bytes": len(anim.gif_bytes),
                "preview_b64": base64.b64encode(anim.gif_bytes).decode("ascii"),
                "mime": "image/gif",
            }
        frame = image_bytes_to_frame(data, options=opts)
        png = frame.to_png()
        return {
            "kind": "image",
            "frame_count": 1,
            "size_bytes": len(png),
            "preview_b64": base64.b64encode(png).decode("ascii"),
            "mime": "image/png",
        }
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e)) from e


@router.post("/studio/frames")
async def studio_frames(request: Request, body: m.EditorFramesBody) -> dict[str, Any]:
    """Accept 1..60 raw 32x32 RGB frames from the pixel editor; optionally save to library and/or push to display."""
    try:
        frames = [Frame(base64.b64decode(b64)) for b64 in body.frames_b64]
    except Exception as e:
        raise HTTPException(status_code=400, detail=f"invalid frame data: {e}") from e

    service = svc(request)
    saved_meta = None
    if len(frames) == 1:
        if body.save:
            saved_meta = service.library.save_image(body.name, frames[0]).to_dict()
        if body.push:
            await run(request, service.show_image(frames[0]))
    else:
        durations = [body.frame_ms] * len(frames)
        gif_bytes = encode_frames_to_gif(frames, durations)
        if body.save:
            saved_meta = service.library.save_animation(body.name, frames, durations, gif_bytes).to_dict()
        if body.push:
            await run(request, service.show_gif(gif_bytes, frames, durations))
    return {"status": service.status(), "asset": saved_meta}


@router.get("/library")
async def list_library(request: Request) -> dict[str, Any]:
    return {"assets": [a.to_dict() for a in svc(request).library.list_assets()]}


@router.get("/library/{asset_id}/file")
async def get_library_file(request: Request, asset_id: str) -> Response:
    try:
        meta, raw = svc(request).library.read_bytes(asset_id)
    except KeyError as e:
        raise HTTPException(status_code=404, detail=str(e)) from e
    media_type = "image/gif" if meta.kind == "animation" else "image/png"
    return Response(content=raw, media_type=media_type)


@router.get("/library/{asset_id}/frames")
async def get_library_frames(request: Request, asset_id: str) -> dict[str, Any]:
    """Returns decoded 32x32 RGB frames so an asset can be loaded back into the pixel editor."""
    try:
        meta, frames, durations, _ = svc(request).library.load_frames(asset_id)
    except KeyError as e:
        raise HTTPException(status_code=404, detail=str(e)) from e
    return {
        "asset": meta.to_dict(),
        "frame_ms": durations[0] if durations and durations[0] > 0 else 150,
        "frames_b64": [base64.b64encode(f.data).decode("ascii") for f in frames],
    }


@router.post("/library/{asset_id}/push")
async def push_library_asset(request: Request, asset_id: str) -> dict[str, Any]:
    service = svc(request)
    try:
        meta, frames, durations, raw = service.library.load_frames(asset_id)
    except KeyError as e:
        raise HTTPException(status_code=404, detail=str(e)) from e
    if meta.kind == "animation":
        return await run(request, service.show_gif(raw, frames, durations))
    return await run(request, service.show_image(frames[0]))


@router.delete("/library/{asset_id}")
async def delete_library_asset(request: Request, asset_id: str) -> dict[str, Any]:
    if not svc(request).library.delete(asset_id):
        raise HTTPException(status_code=404, detail="asset not found")
    return {"deleted": asset_id}
