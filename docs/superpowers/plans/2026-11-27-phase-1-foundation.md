# Phase 1 — Foundation & Hardware Link Implementation Plan

> **For agentic workers:** Execute task-by-task (superpowers:executing-plans). Steps use checkbox (`- [ ]`) syntax for tracking. Commit after each task.

**Goal:** Control the Apex Pixel 32×32 (iDotMatrix BLE) from a local web studio with a live 32×32 preview, reaching parity with the stock app's core utilities (power, brightness, flip, time sync, clock, countdown, stopwatch, scoreboard, solid color, scrolling text, image upload) plus a latest-frame-wins frame streaming path that Phase 4 games will reuse.

**Architecture:** A Python daemon (`server/apex_studio`) owns the BLE link. Pure protocol encoders produce bytes; a `DisplayTransport` sends them (`BleTransport` via `bleak`, or `RecordingTransport` for tests / no hardware). A `DisplaySimulator` renders what the panel should be showing so the browser preview works with or without hardware. `DisplayService` coordinates both and is exposed through FastAPI REST (`/api/v1/*`) and one WebSocket (`/ws/stream`) that pushes preview frames down and accepts streamed frames up.

**Tech Stack:** Python 3.12, FastAPI, uvicorn, bleak, Pillow, pytest (+ pytest-asyncio, httpx). React 18 + Vite + TypeScript, vitest.

---

## Protocol reference (verified against `markusressel/idotmatrix-api-client` 1.1.0)

| Item | Value |
| --- | --- |
| Advertised name | `IDM-*` |
| Write characteristic | `0000fa02-0000-1000-8000-00805f9b34fb` |
| Notify characteristic | `0000fa03-0000-1000-8000-00805f9b34fb` |
| Command frame | `[len_lo, len_hi, opcode, sub, *payload]`, `len = 4 + len(payload)` |
| Command ack | notification `05 00 <opcode> <sub> <status>` (status 0 = rejected) |
| Power | `(7, 1)` + `[0/1]` |
| Brightness | `(4, 0x80)` + `[5..100]` |
| Flip | `(6, 0x80)` + `[0/1]` |
| Set time | `(1, 0x80)` + `[yy, mm, dd, weekday(1-7), hh, mi, ss]` |
| Clock | `(6, 1)` + `[style \| 0x80 if date \| 0x40 if 24h, r, g, b]`, style 0–7 |
| Countdown | `(8, 0x80)` + `[mode 0-3, minutes, seconds]` |
| Chronograph | `(9, 0x80)` + `[mode 0-3]` |
| Scoreboard | `(10, 0x80)` + `[a_lo, a_hi, b_lo, b_hi]` (0–999) |
| Fullscreen color | `(2, 2)` + `[r, g, b]` |
| Graffiti pixels | `(5, 1)` + `[0, r, g, b, x1, y1, …]` (≤255 points) |
| DIY mode | `05 00 04 01 <mode>` |
| Static image upload | 4096-byte chunks, 16-byte header: `len16, 0x02, 0x00, first?0:2, total_len32, crc32, display_time16 (5), index (13 = show now)`; PNG payload allowed |
| Text | 16-byte header `len16, 03 00 00, packet_len32, crc32, 00 00 0C` + metadata `n_chars16, 00 01, mode, speed, color_mode, r,g,b, bg_mode, r,g,b` + per char `sep + bitmap` (8×16 sep `02 ff ff ff`, 16×32 sep `05 ff ff ff`) |
| Upload ack | `05 00 <type> 00 <status>`; image/gif: 1 = next, 3 = finished, 0/2 = error |
| Pacing | BLE packets ≤ MTU (≈509), 20 ms apart; wait for upload ack per 4K chunk (5 s timeout) |

---

## File structure

```text
server/
  pyproject.toml
  apex_studio/
    __init__.py, __main__.py, config.py
    framebuffer.py              # Frame: 32×32 RGB bytes, PIL/PNG helpers
    pixelfont.py                # 3×5 digits font for the simulator
    protocol/
      __init__.py
      commands.py               # build_command + all simple commands
      uploads.py                # static image + DIY image chunk builders
      text.py                   # text bitmap rendering + packet
      acks.py                   # notification parsing
    transport/
      __init__.py
      base.py                   # DisplayTransport ABC, errors
      recording.py              # in-memory transport (tests / no hardware)
      ble.py                    # bleak transport + scan()
    simulator.py                # DisplaySimulator: renders current mode → Frame
    media.py                    # uploaded image bytes → Frame
    service.py                  # DisplayService: state, transport, streaming
    api/
      __init__.py
      app.py                    # FastAPI factory, lifespan
      models.py                 # pydantic request bodies
      routes.py                 # REST routes
      ws.py                     # /ws/stream
  tests/
    test_commands.py, test_uploads.py, test_text.py, test_acks.py,
    test_framebuffer.py, test_simulator.py, test_service.py, test_api.py
web/
  package.json, vite.config.ts, tsconfig*.json, index.html
  src/
    main.tsx, App.tsx, styles.css
    lib/api.ts, lib/frame.ts, lib/useDisplayStream.ts
    components/MatrixPreview.tsx, DevicePanel.tsx, Panel.tsx
    features/controls/*.tsx
    lib/frame.test.ts
scripts/
  setup.ps1, dev.ps1
```

---

## Tasks

### Task 1: Backend scaffold
- [ ] `server/pyproject.toml` (deps + pytest config with `asyncio_mode = "auto"`), package skeleton, `config.py` (env: `APEX_HOST`, `APEX_PORT`, `APEX_DEVICE_ADDRESS`, `APEX_FRAME_ENCODING`).
- [ ] Create venv `server/.venv`, `pip install -e .[dev]`, `pytest` runs (0 tests).
- [ ] Commit `chore(server): scaffold python package`.

### Task 2: Protocol encoders (TDD)
- [ ] Tests first for every command in the table above, byte-for-byte; `pytest` fails.
- [ ] Implement `protocol/commands.py`, `protocol/acks.py`; tests pass.
- [ ] Tests for `static_image_chunks` (single + multi chunk, header fields, crc) and `diy_image_chunks`; implement `protocol/uploads.py`.
- [ ] Tests for text packet header/metadata/crc and bitmap cell selection; implement `protocol/text.py`.
- [ ] Commit `feat(protocol): iDotMatrix command, upload and text encoders`.

### Task 3: Frame + simulator
- [ ] Tests: `Frame` size validation, `from_image`, `to_png` round trip, `scaled(brightness)`.
- [ ] Tests: simulator renders black when off, solid color, image, scoreboard digits non-empty, clock changes with time.
- [ ] Implement `framebuffer.py`, `pixelfont.py`, `simulator.py`, `media.py`.
- [ ] Commit `feat(core): framebuffer and display simulator`.

### Task 4: Transports
- [ ] `transport/base.py` ABC (`connect`, `disconnect`, `is_connected`, `send(data, expect_ack)`, `upload(chunks)`), `TransportError`.
- [ ] `RecordingTransport` with tests.
- [ ] `BleTransport` (bleak): connect + notify subscribe, MTU detection, paced writes, command-ack wait (1 s, non-fatal), upload-ack wait (5 s, fatal), disconnect callback; `scan()` filters `IDM-` names. Manually verified on hardware during hand-off.
- [ ] Commit `feat(transport): bleak BLE transport and recording transport`.

### Task 5: DisplayService
- [ ] Tests with `RecordingTransport`: each action updates simulator state and sends the expected bytes; no transport → simulator only; `submit_frame` keeps only the latest pending frame.
- [ ] Implement `service.py` (async lock around transport I/O, frame streaming worker, status snapshot, listeners).
- [ ] Commit `feat(service): display service with latest-frame-wins streaming`.

### Task 6: API + WebSocket
- [ ] Tests with FastAPI `TestClient`: status, each control endpoint, image upload, ws receives a 3072-byte frame, ws accepts a streamed frame.
- [ ] Implement `api/*`, `__main__.py` (`python -m apex_studio`).
- [ ] Commit `feat(api): REST and websocket endpoints`.

### Task 7: Web studio
- [ ] Vite React TS scaffold, proxy `/api` + `/ws` → `127.0.0.1:8765`.
- [ ] `lib/frame.ts` (+ vitest), `useDisplayStream`, `MatrixPreview` (LED canvas), `DevicePanel`, control panels (power/brightness/flip, clock, timers, scoreboard, color, text, image).
- [ ] `npm run test` and `npm run build` pass.
- [ ] Commit `feat(web): studio shell, live preview and core controls`.

### Task 8: Dev tooling + docs
- [ ] `scripts/setup.ps1`, `scripts/dev.ps1`; README "Getting started" + hardware test checklist; ROADMAP Phase 1 checkboxes.
- [ ] Commit `docs: getting started and hardware test checklist`, push.

### Task 9: Hardware hand-off
- [ ] User runs the hardware checklist (scan → connect → each control → image → stream test); fix issues found.
