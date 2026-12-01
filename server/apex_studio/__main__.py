"""`python -m apex_studio` starts the local daemon."""

from __future__ import annotations

import argparse
import asyncio
import logging
from pathlib import Path

import uvicorn

from .api import create_app
from .config import Settings


def main() -> None:
    parser = argparse.ArgumentParser(prog="apex_studio", description="Apex Pixel Studio daemon")
    parser.add_argument("--reload", action="store_true", help="auto-reload server on Python file changes")
    sub = parser.add_subparsers(dest="cmd")
    serve_p = sub.add_parser("serve", help="run the web API (default)")
    serve_p.add_argument("--reload", action="store_true", help="auto-reload server on Python file changes")
    scan_p = sub.add_parser("scan", help="list nearby iDotMatrix panels")
    scan_p.add_argument("--timeout", type=float, default=6.0)
    scan_p.add_argument("--all", action="store_true", help="show every BLE device, not only IDM-*")
    args = parser.parse_args()

    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")

    if args.cmd == "scan":
        from .transport.ble import scan

        devices = asyncio.run(scan(args.timeout, include_all=args.all))
        if not devices:
            print("No panels found. Is the display on, and the phone app closed?")
        for d in devices:
            print(f"{d.name:24} {d.address}  rssi={d.rssi}")
        return

    settings = Settings.from_env()
    if args.reload:
        pkg_dir = str(Path(__file__).resolve().parent)
        uvicorn.run(
            "apex_studio.api.app:create_app",
            factory=True,
            host=settings.host,
            port=settings.port,
            reload=True,
            reload_dirs=[pkg_dir],
            log_level="info",
        )
    else:
        uvicorn.run(create_app(settings=settings), host=settings.host, port=settings.port, log_level="info")


if __name__ == "__main__":
    main()
