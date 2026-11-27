"""REST endpoints under /api/v1. Every control endpoint returns the new status snapshot."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, File, Form, HTTPException, Query, Request, UploadFile

from ..media import ResizeMode, image_bytes_to_frame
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


@router.post("/modes/image")
async def image(
    request: Request,
    file: UploadFile = File(...),
    resize: ResizeMode = Form(ResizeMode.FIT),
    pixel_art: bool = Form(False),
):
    data = await file.read()
    try:
        frame = image_bytes_to_frame(data, resize=resize, pixel_art=pixel_art)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e)) from e
    return await run(request, svc(request).show_image(frame))
