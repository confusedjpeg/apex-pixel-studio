# Contributing to Apex Pixel Studio

Thanks for contributing! This project is structured so you can work on UI, protocol encoders, media pipelines, and games even without physical LED hardware connected.

## Development Principles

1. **Test on the Virtual Display first:** Every display feature must work against `VirtualTransport` before testing on physical BLE hardware.
2. **Keep protocol code pure:** Packet builders in `server/protocol/` must have zero Bluetooth/network I/O so they remain 100% unit-testable with `pytest`.
3. **Respect BLE limits:** Never block the FastAPI event loop, and always assume BLE writes can fail or disconnect unexpectedly (graceful reconnect + clear UI state).
4. **Design for 32×32 legibility:** High-contrast palettes and crisp silhouettes beat cluttered detail on a 32×32 LED grid.

## Branch & Commit Conventions

- Use short, descriptive branches: `feat/ble-scanner`, `feat/tetris-game`, `fix/gif-chunking`, `docs/protocol-notes`.
- Prefer Conventional Commits:
  - `feat: add iDotMatrix brightness and clock packet encoders`
  - `fix: handle BLE disconnect during GIF chunk upload`
  - `docs: update protocol packet notes`
  - `test: add unit tests for Floyd-Steinberg dithering`

## Running Tests (Starting in Phase 1)

- **Backend (`server/`):** `pytest`
- **Frontend (`web/`):** `npm run test` and `npm run build`
