"""Bluetooth LE transport for iDotMatrix panels (Apex Pixel 32x32), based on bleak.

Flow control mirrors the official app: upload chunks are written packet by packet with response and the device
acknowledges every 4096-byte chunk; simple commands are acknowledged with `05 00 <opcode> <sub> <status>`.
"""

from __future__ import annotations

import asyncio
import logging
from dataclasses import asdict, dataclass
from typing import Sequence

from bleak import BleakClient, BleakScanner
from bleak.exc import BleakError

from ..protocol.acks import UploadStatus, parse_command_ack, parse_upload_status
from ..protocol.commands import is_acknowledged
from .base import DisplayTransport, TransportError

log = logging.getLogger(__name__)

WRITE_UUID = "0000fa02-0000-1000-8000-00805f9b34fb"
NOTIFY_UUID = "0000fa03-0000-1000-8000-00805f9b34fb"
NAME_PREFIX = "IDM-"

MAX_PACKET_SIZE = 509  # what the official app uses when the MTU allows it
FALLBACK_PACKET_SIZE = 182
WRITE_INTERVAL = 0.02
COMMAND_ACK_TIMEOUT = 1.0
UPLOAD_ACK_TIMEOUT = 5.0
CONNECT_TIMEOUT = 15.0


@dataclass(frozen=True)
class DiscoveredDevice:
    name: str
    address: str
    rssi: int | None

    def to_dict(self) -> dict:
        return asdict(self)


async def scan(timeout: float = 5.0, include_all: bool = False) -> list[DiscoveredDevice]:
    """Finds nearby iDotMatrix panels (advertised as `IDM-...`)."""
    try:
        found = await BleakScanner.discover(timeout=timeout, return_adv=True)
    except (BleakError, OSError) as e:
        raise TransportError(f"Bluetooth scan failed: {e}. Is Bluetooth turned on?") from e
    devices = []
    for address, (device, adv) in found.items():
        name = adv.local_name or device.name or ""
        if include_all or name.startswith(NAME_PREFIX):
            devices.append(DiscoveredDevice(name=name or "(unnamed)", address=address, rssi=adv.rssi))
    devices.sort(key=lambda d: d.rssi if d.rssi is not None else -999, reverse=True)
    return devices


class BleTransport(DisplayTransport):
    def __init__(self, address: str) -> None:
        super().__init__()
        self._address = address
        self._client: BleakClient | None = None
        self._lock = asyncio.Lock()
        self._notifications: asyncio.Queue[bytes] = asyncio.Queue()
        self._notify_ok = False
        self._packet_size = FALLBACK_PACKET_SIZE
        self._closing = False

    @property
    def address(self) -> str:
        return self._address

    @property
    def is_connected(self) -> bool:
        return self._client is not None and self._client.is_connected

    async def connect(self) -> None:
        self._closing = False
        client = BleakClient(self._address, disconnected_callback=self._handle_disconnect, timeout=CONNECT_TIMEOUT)
        try:
            await client.connect()
        except (BleakError, OSError, asyncio.TimeoutError) as e:
            raise TransportError(
                f"Could not connect to {self._address}: {e or 'timeout'}. "
                "Make sure the panel is powered and the phone app is closed (only one connection is allowed)."
            ) from e
        self._client = client
        try:
            await client.start_notify(NOTIFY_UUID, self._handle_notification)
            self._notify_ok = True
        except (BleakError, OSError) as e:
            log.warning("notifications unavailable, uploads will not be flow controlled: %s", e)
            self._notify_ok = False
        self._packet_size = self._detect_packet_size()
        log.info("connected to %s (packet size %d, notifications %s)", self._address, self._packet_size, self._notify_ok)

    def _detect_packet_size(self) -> int:
        assert self._client is not None
        try:
            char = self._client.services.get_characteristic(WRITE_UUID)
            size = char.max_write_without_response_size if char else 0
        except Exception:  # noqa: BLE001 - backend specific
            size = 0
        if size > 20:
            return min(size, MAX_PACKET_SIZE)
        mtu = getattr(self._client, "mtu_size", 0) or 0
        if mtu > 23:
            return min(mtu - 3, MAX_PACKET_SIZE)
        return FALLBACK_PACKET_SIZE

    async def disconnect(self) -> None:
        self._closing = True
        if self._client is not None:
            try:
                await self._client.disconnect()
            except (BleakError, OSError) as e:
                log.debug("disconnect failed: %s", e)
        self._client = None

    def _handle_disconnect(self, _client: BleakClient) -> None:
        log.warning("device %s disconnected", self._address)
        if not self._closing and self._on_disconnect:
            self._on_disconnect()

    def _handle_notification(self, _char: object, data: bytearray) -> None:
        self._notifications.put_nowait(bytes(data))

    def _drain(self) -> None:
        while not self._notifications.empty():
            self._notifications.get_nowait()

    def _require_client(self) -> BleakClient:
        if not self.is_connected or self._client is None:
            raise TransportError("The panel is not connected")
        return self._client

    async def _write(self, client: BleakClient, data: bytes, response: bool) -> None:
        try:
            await client.write_gatt_char(WRITE_UUID, data, response=response)
        except (BleakError, OSError) as e:
            raise TransportError(f"Bluetooth write failed: {e}") from e

    async def send(self, data: bytes, *, expect_ack: bool | None = None, response: bool = True) -> None:
        async with self._lock:
            client = self._require_client()
            wait = (is_acknowledged(data) if expect_ack is None else expect_ack) and self._notify_ok and response
            self._drain()
            packets = [data[i : i + self._packet_size] for i in range(0, len(data), self._packet_size)]
            for i, packet in enumerate(packets):
                if i:
                    await asyncio.sleep(WRITE_INTERVAL)
                await self._write(client, packet, response=response and (i == len(packets) - 1))
            if wait:
                await self._wait_command_ack(data)

    async def _wait_command_ack(self, data: bytes) -> None:
        expected = (data[2], data[3])
        try:
            async with asyncio.timeout(COMMAND_ACK_TIMEOUT):
                while True:
                    parsed = parse_command_ack(await self._notifications.get())
                    if parsed and tuple(parsed[0]) == expected:
                        break
        except TimeoutError:
            log.debug("no ack for command %s (not fatal)", data[:4].hex())
            return
        if parsed[1] == 0:
            raise TransportError(f"The panel rejected the command {data[:5].hex()}")

    async def upload(self, chunks: Sequence[bytes]) -> None:
        async with self._lock:
            client = self._require_client()
            self._drain()
            loop = asyncio.get_running_loop()
            for i, chunk in enumerate(chunks):
                deadline = loop.time() + UPLOAD_ACK_TIMEOUT
                packets = [chunk[j : j + self._packet_size] for j in range(0, len(chunk), self._packet_size)]
                for k, packet in enumerate(packets):
                    if self._notify_ok:
                        await self._write(client, packet, response=True)
                    else:
                        if k:
                            await asyncio.sleep(WRITE_INTERVAL)
                        await self._write(client, packet, response=k == len(packets) - 1)
                if not self._notify_ok:
                    await asyncio.sleep(0.1)
                    continue
                status = await self._wait_upload_status(deadline)
                if status == UploadStatus.FINISHED and i < len(chunks) - 1:
                    return  # device already has this data

    async def _wait_upload_status(self, deadline: float) -> UploadStatus:
        try:
            async with asyncio.timeout_at(deadline):
                while True:
                    status = parse_upload_status(await self._notifications.get())
                    if status is not None:
                        break
        except TimeoutError:
            raise TransportError("The panel did not acknowledge the upload in time") from None
        if status == UploadStatus.ERROR:
            raise TransportError("The panel rejected the upload")
        return status
