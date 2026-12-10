"""In-memory transport that records everything it is asked to send. Used by tests."""

from __future__ import annotations

import asyncio
from typing import Sequence

from .base import DisplayTransport, TransportError


class RecordingTransport(DisplayTransport):
    def __init__(self, address: str = "00:00:00:00:00:00", *, upload_delay: float = 0.0, fail: bool = False) -> None:
        super().__init__()
        self._address = address
        self._connected = False
        self.upload_delay = upload_delay
        self.fail = fail
        self.sent: list[bytes] = []
        self.sent_responses: list[bool] = []
        self.uploads: list[list[bytes]] = []

    @property
    def address(self) -> str:
        return self._address

    @property
    def is_connected(self) -> bool:
        return self._connected

    async def connect(self) -> None:
        if self.fail:
            raise TransportError("simulated connection failure")
        self._connected = True

    async def disconnect(self) -> None:
        self._connected = False

    async def send(self, data: bytes, *, expect_ack: bool | None = None, response: bool = True) -> None:
        if self.fail or not self._connected:
            raise TransportError("not connected")
        self.sent.append(bytes(data))
        self.sent_responses.append(response)

    async def upload(self, chunks: Sequence[bytes]) -> None:
        if self.fail or not self._connected:
            raise TransportError("not connected")
        if self.upload_delay:
            await asyncio.sleep(self.upload_delay)
        self.uploads.append([bytes(c) for c in chunks])

    def simulate_drop(self) -> None:
        self._connected = False
        if self._on_disconnect:
            self._on_disconnect()
