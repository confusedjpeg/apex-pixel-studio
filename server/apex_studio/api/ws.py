"""/ws/stream: the server pushes binary 32x32x3 preview frames and JSON status messages; the client may push
binary frames (3072 bytes) to stream them to the panel (games, live art preview)."""

from __future__ import annotations

import asyncio
import json

from fastapi import APIRouter, WebSocket, WebSocketDisconnect

from ..framebuffer import FRAME_BYTES, Frame

router = APIRouter()


@router.websocket("/ws/stream")
async def stream(ws: WebSocket) -> None:
    service = ws.app.state.service
    await ws.accept()
    interval = 1.0 / max(1.0, service.settings.preview_fps)

    async def sender() -> None:
        last_frame: bytes | None = None
        last_status: str | None = None
        while True:
            status = json.dumps({"type": "status", "status": service.status()})
            if status != last_status:
                await ws.send_text(status)
                last_status = status
            frame = service.simulator.render().data
            if frame != last_frame:
                await ws.send_bytes(frame)
                last_frame = frame
            await asyncio.sleep(interval)

    async def receiver() -> None:
        while True:
            message = await ws.receive()
            if message["type"] == "websocket.disconnect":
                return
            data = message.get("bytes")
            if data is not None:
                if len(data) == FRAME_BYTES:
                    service.submit_frame(Frame(data))
                else:
                    await ws.send_text(json.dumps({"type": "error", "error": f"frames must be {FRAME_BYTES} bytes"}))

    send_task = asyncio.create_task(sender())
    recv_task = asyncio.create_task(receiver())
    try:
        done, pending = await asyncio.wait({send_task, recv_task}, return_when=asyncio.FIRST_COMPLETED)
        for task in pending:
            task.cancel()
        for task in done:
            exc = task.exception()
            if exc and not isinstance(exc, (WebSocketDisconnect, RuntimeError)):
                raise exc
    except WebSocketDisconnect:
        pass
    finally:
        for task in (send_task, recv_task):
            task.cancel()
