"""The link to a display. Implementations: `BleTransport` (real panel) and `RecordingTransport` (tests)."""

from __future__ import annotations

from abc import ABC, abstractmethod
from typing import Callable, Sequence


class TransportError(Exception):
    """The device could not be reached, rejected a command, or did not acknowledge an upload."""


class DisplayTransport(ABC):
    def __init__(self) -> None:
        self._on_disconnect: Callable[[], None] | None = None

    def set_disconnect_callback(self, callback: Callable[[], None] | None) -> None:
        """Called (on the event loop) when the link drops unexpectedly."""
        self._on_disconnect = callback

    @property
    @abstractmethod
    def address(self) -> str: ...

    @property
    @abstractmethod
    def is_connected(self) -> bool: ...

    @abstractmethod
    async def connect(self) -> None: ...

    @abstractmethod
    async def disconnect(self) -> None: ...

    @abstractmethod
    async def send(self, data: bytes, *, expect_ack: bool | None = None, response: bool = True) -> None:
        """Sends one command (split into BLE writes as needed). `expect_ack=None` decides by opcode."""

    @abstractmethod
    async def upload(self, chunks: Sequence[bytes]) -> None:
        """Sends 4096-byte upload chunks, waiting for the device's acknowledgement after each."""
