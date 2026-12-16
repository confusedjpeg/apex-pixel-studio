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


@router.post("/modes/mic-sync")
async def mic_sync(request: Request, body: m.MicSyncBody):
    return await run(request, svc(request).set_microphone_mode(body.scene, body.sensitivity))


@router.post("/modes/mic-sync")
async def mic_sync(request: Request, body: m.MicSyncBody):
    return await run(request, svc(request).set_microphone_mode(body.scene, body.sensitivity))


@router.post("/modes/mic-sync")
async def mic_sync(request: Request, body: m.MicSyncBody):
    return await run(request, svc(request).set_microphone_mode(body.scene, body.sensitivity))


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


# ---- Phase 3: Scheduler & Alarms ---------------------------------------------------------------------------
@router.get("/scheduler")
async def get_scheduler(request: Request) -> dict[str, Any]:
    service = svc(request)
    return {
        "rules": [r.to_dict() for r in service.scheduler.list_rules()],
        "alarms": [a.to_dict() for a in service.scheduler.list_alarms()],
        "active_alarm": service.status()["active_alarm"],
    }


@router.post("/scheduler/rules")
async def create_rule(request: Request, body: m.ScheduleRuleBody) -> dict[str, Any]:
    try:
        rule = svc(request).scheduler.upsert_rule(
            name=body.name,
            time_hhmm=body.time_hhmm,
            days=body.days,
            action_type=body.action_type,
            payload=body.payload,
            enabled=body.enabled,
            brightness=body.brightness,
        )
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e)) from e
    return {"rule": rule.to_dict()}


@router.put("/scheduler/rules/{rule_id}")
async def update_rule(request: Request, rule_id: str, body: m.ScheduleRuleBody) -> dict[str, Any]:
    store = svc(request).scheduler
    if store.get_rule(rule_id) is None:
        raise HTTPException(status_code=404, detail="rule not found")
    try:
        rule = store.upsert_rule(
            rule_id=rule_id,
            name=body.name,
            time_hhmm=body.time_hhmm,
            days=body.days,
            action_type=body.action_type,
            payload=body.payload,
            enabled=body.enabled,
            brightness=body.brightness,
        )
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e)) from e
    return {"rule": rule.to_dict()}


@router.put("/scheduler/rules/{rule_id}")
async def update_rule(request: Request, rule_id: str, body: m.ScheduleRuleBody) -> dict[str, Any]:
    store = svc(request).scheduler
    if store.get_rule(rule_id) is None:
        raise HTTPException(status_code=404, detail="rule not found")
    try:
        rule = store.upsert_rule(
            rule_id=rule_id,
            name=body.name,
            time_hhmm=body.time_hhmm,
            days=body.days,
            action_type=body.action_type,
            payload=body.payload,
            enabled=body.enabled,
            brightness=body.brightness,
        )
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e)) from e
    return {"rule": rule.to_dict()}


@router.patch("/scheduler/rules/{rule_id}")
async def toggle_rule(request: Request, rule_id: str, body: m.ToggleEnabledBody) -> dict[str, Any]:
    rule = svc(request).scheduler.set_rule_enabled(rule_id, body.enabled)
    if rule is None:
        raise HTTPException(status_code=404, detail="rule not found")
    return {"rule": rule.to_dict()}


@router.post("/scheduler/rules/{rule_id}/trigger")
async def trigger_rule_now(request: Request, rule_id: str) -> dict[str, Any]:
    service = svc(request)
    rule = service.scheduler.get_rule(rule_id)
    if rule is None:
        raise HTTPException(status_code=404, detail="rule not found")
    return await run(request, service.execute_rule(rule))


@router.delete("/scheduler/rules/{rule_id}")
async def delete_rule(request: Request, rule_id: str) -> dict[str, Any]:
    if not svc(request).scheduler.delete_rule(rule_id):
        raise HTTPException(status_code=404, detail="rule not found")
    return {"deleted": rule_id}


@router.post("/scheduler/templates/{template_name}")
async def apply_schedule_template(request: Request, template_name: str) -> dict[str, Any]:
    try:
        created = svc(request).scheduler.apply_template(template_name)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e)) from e
    return {"rules": [r.to_dict() for r in created]}


@router.post("/scheduler/alarms")
async def create_alarm(request: Request, body: m.AlarmBody) -> dict[str, Any]:
    try:
        alarm = svc(request).scheduler.upsert_alarm(
            name=body.name,
            time_hhmm=body.time_hhmm,
            days=body.days,
            visual=body.visual,
            color=body.color,
            duration_sec=body.duration_sec,
            chime=body.chime,
            enabled=body.enabled,
        )
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e)) from e
    return {"alarm": alarm.to_dict()}


@router.put("/scheduler/alarms/{alarm_id}")
async def update_alarm(request: Request, alarm_id: str, body: m.AlarmBody) -> dict[str, Any]:
    store = svc(request).scheduler
    if store.get_alarm(alarm_id) is None:
        raise HTTPException(status_code=404, detail="alarm not found")
    try:
        alarm = store.upsert_alarm(
            alarm_id=alarm_id,
            name=body.name,
            time_hhmm=body.time_hhmm,
            days=body.days,
            visual=body.visual,
            color=body.color,
            duration_sec=body.duration_sec,
            chime=body.chime,
            enabled=body.enabled,
        )
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e)) from e
    return {"alarm": alarm.to_dict()}


@router.put("/scheduler/alarms/{alarm_id}")
async def update_alarm(request: Request, alarm_id: str, body: m.AlarmBody) -> dict[str, Any]:
    store = svc(request).scheduler
    if store.get_alarm(alarm_id) is None:
        raise HTTPException(status_code=404, detail="alarm not found")
    try:
        alarm = store.upsert_alarm(
            alarm_id=alarm_id,
            name=body.name,
            time_hhmm=body.time_hhmm,
            days=body.days,
            visual=body.visual,
            color=body.color,
            duration_sec=body.duration_sec,
            chime=body.chime,
            enabled=body.enabled,
        )
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e)) from e
    return {"alarm": alarm.to_dict()}


@router.patch("/scheduler/alarms/{alarm_id}")
async def toggle_alarm(request: Request, alarm_id: str, body: m.ToggleEnabledBody) -> dict[str, Any]:
    alarm = svc(request).scheduler.set_alarm_enabled(alarm_id, body.enabled)
    if alarm is None:
        raise HTTPException(status_code=404, detail="alarm not found")
    return {"alarm": alarm.to_dict()}


@router.post("/scheduler/alarms/{alarm_id}/trigger")
async def trigger_alarm_now(request: Request, alarm_id: str) -> dict[str, Any]:
    service = svc(request)
    alarm = service.scheduler.get_alarm(alarm_id)
    if alarm is None:
        raise HTTPException(status_code=404, detail="alarm not found")
    await service.trigger_alarm(alarm)
    return service.status()


@router.delete("/scheduler/alarms/{alarm_id}")
async def delete_alarm(request: Request, alarm_id: str) -> dict[str, Any]:
    if not svc(request).scheduler.delete_alarm(alarm_id):
        raise HTTPException(status_code=404, detail="alarm not found")
    return {"deleted": alarm_id}


@router.post("/scheduler/alarms/dismiss")
async def dismiss_alarm(request: Request) -> dict[str, Any]:
    return await run(request, svc(request).dismiss_alarm())


@router.post("/scheduler/alarms/snooze")
async def snooze_alarm(request: Request, body: m.SnoozeBody) -> dict[str, Any]:
    snoozed = await svc(request).snooze_alarm(body.minutes)
    return {"status": svc(request).status(), "snoozed_alarm": snoozed.to_dict() if snoozed else None}


@router.post("/stream/mode")
async def set_stream_mode(request: Request, body: m.StreamModeBody) -> dict[str, Any]:
    service = svc(request)
    try:
        service.set_stream_mode(body.mode)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e)) from e
    return service.status()


# ---- Phase 6: Live Desktop Widgets -------------------------------------------------------------------------
@router.get("/widgets")
async def get_widgets(request: Request) -> dict[str, Any]:
    return svc(request).widgets.state_dict()


@router.post("/widgets/stop")
async def stop_widget(request: Request) -> dict[str, Any]:
    service = svc(request)
    await service.widgets.stop()
    return {"widgets": service.widgets.state_dict(), "status": service.status()}


@router.post("/widgets/now-playing/start")
async def start_now_playing(request: Request, body: m.NowPlayingBody) -> dict[str, Any]:
    service = svc(request)
    await service.widgets.start_now_playing(style=body.style)
    return {"widgets": service.widgets.state_dict(), "status": service.status()}


@router.post("/widgets/weather/start")
async def start_weather(request: Request, body: m.WeatherBody) -> dict[str, Any]:
    service = svc(request)
    try:
        await service.widgets.start_weather(body.city, unit=body.unit)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e)) from e
    except Exception as e:
        raise HTTPException(status_code=502, detail=f"Weather lookup failed: {e}") from e
    return {"widgets": service.widgets.state_dict(), "status": service.status()}


@router.post("/widgets/weather/refresh")
async def refresh_weather(request: Request) -> dict[str, Any]:
    service = svc(request)
    try:
        await service.widgets.refresh_weather()
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e)) from e
    except Exception as e:
        raise HTTPException(status_code=502, detail=f"Weather refresh failed: {e}") from e
    return {"widgets": service.widgets.state_dict(), "status": service.status()}


@router.post("/widgets/pomodoro/config")
async def config_pomodoro(request: Request, body: m.PomodoroConfigBody) -> dict[str, Any]:
    service = svc(request)
    service.widgets.configure_pomodoro(
        focus_min=body.focus_min,
        short_break_min=body.short_break_min,
        long_break_min=body.long_break_min,
        sessions_before_long=body.sessions_before_long,
        chime=body.chime,
    )
    return {"widgets": service.widgets.state_dict(), "status": service.status()}


@router.post("/widgets/pomodoro/action")
async def action_pomodoro(request: Request, body: m.PomodoroActionBody) -> dict[str, Any]:
    service = svc(request)
    await service.widgets.pomodoro_action(body.action)
    return {"widgets": service.widgets.state_dict(), "status": service.status()}
