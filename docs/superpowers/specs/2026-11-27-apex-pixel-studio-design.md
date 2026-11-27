# Apex Pixel Studio — Design Specification

- **Date:** 2026-11-27
- **Repository:** `github.com/confusedjpeg/apex-pixel-studio`
- **Target Hardware:** Apex Pixel Display 32×32 (iDotMatrix BLE protocol, `IDM-*`)
- **Status:** Approved Architecture & Roadmap Baseline

---

## 1. Problem & Goals

The Apex Pixel Display 32×32 ships with a closed mobile app (iDotMatrix) over Bluetooth Low Energy (BLE). It provides basic utilities (clock, images, animations, alarms) but lacks desktop/web access, high-quality 32×32 image/GIF downscaling, intuitive schedule/alarm UX, and interactive capabilities.

**Goals:**
1. **Local Web Platform:** Control every core feature of the 32×32 display from a local browser studio on a laptop.
2. **Higher Visual Quality:** Improve pixel art, photo, and GIF rendering with LED-calibrated gamma correction, dithering, and a dedicated 32×32 editor.
3. **Intuitive Scheduling & Alarms:** Provide a clean visual timeline UI backed by a local daemon that triggers routines and alarms even when the browser tab is closed.
4. **32×32 Retro Arcade:** Support keyboard-controlled games (Tetris, Retro Space Shooter, and an experimental 32×32 Mini-Doom raycaster) streamed to the display in real time.
5. **Hardware-Free Development:** Mirror every mode and frame onto a live 32×32 Virtual Display in the browser.

**Non-Goals (Initial Scope):**
- Cloud hosting or multi-user remote access (local-first only).
- Custom firmware flashing on the Apex display microcontroller.

---

## 2. Hardware Constraints & Viability

- **BLE-Only Control:** The USB-C port on standard Apex/iDotMatrix 32×32 displays provides power only. Control occurs over BLE using the reverse-engineered iDotMatrix GATT protocol (`IDM-*` advertising prefix). The transport interface remains abstracted so a USB-Serial transport can be added later if data-capable hardware is used.
- **Single Active BLE Connection:** The display accepts one BLE master at a time. The daemon detects connection contention and surfaces actionable status messages (e.g., prompting the user to close the mobile app).
- **Frame Rate Ceiling:** Full 32×32 frame uploads over BLE typically sustain ~8–15 FPS. Interactive games run at 60 FPS in the browser canvas and stream frames to the daemon using a latest-frame-wins queue and adaptive dirty-pixel vs. full-frame updates.

---

## 3. System Architecture

Hybrid local architecture:
- **Frontend (`web/`):** React + Vite + TypeScript single-page studio.
- **Backend (`server/`):** Python 3.11+ + FastAPI + `bleak` local daemon.
- **Transport Protocol (UI ↔ Daemon):**
  - REST JSON (`/api/v1/*`) for device discovery, connection state, mode commands, media processing, asset library, and schedule CRUD.
  - WebSocket (`/ws/stream`) for live 32×32 framebuffer mirroring (daemon → UI) and low-latency binary RGB frame streaming (`32×32×3 = 3,072` bytes/frame, UI → daemon) during art preview and arcade gameplay.

### Component Boundaries

1. **`server/protocol/` (Pure Packet Encoders)**
   - Converts typed Python command models into raw iDotMatrix BLE byte sequences (power, brightness, flip/orientation, time sync, clock styles, countdown/stopwatch, scoreboard, scrolling text, DIY pixel draw, PNG/GIF chunked payloads).
   - Zero I/O dependencies; 100% unit-testable.

2. **`server/transport/` (Hardware & Virtual Abstraction)**
   - `DisplayTransport` abstract interface (`connect`, `disconnect`, `status`, `send_command`, `push_frame`, `push_pixels`).
   - `IDotMatrixBLETransport`: Uses `bleak` for scanning `IDM-*` devices, managing GATT writes with ACK pacing, and automatic reconnection with exponential backoff.
   - `VirtualTransport`: Maintains an in-memory `32×32` RGB framebuffer and emits state updates over WebSocket. Used for offline development and automated tests.

3. **`server/media/` (LED-Calibrated Media Pipeline)**
   - Uses `Pillow` and `numpy` to convert arbitrary images and GIFs into crisp 32×32 assets.
   - Supports nearest-neighbor and Lanczos resizing, LED gamma correction (default configurable ~2.2), contrast/saturation controls, Floyd-Steinberg and Bayer ordered dithering, and GIF frame deduplication.

4. **`server/scheduler/` (Background Routine & Alarm Engine)**
   - Persists schedules and alarms in local SQLite (`data/studio.db`).
   - Runs an `asyncio` background tick loop inside the FastAPI lifespan so scheduled transitions and alarms fire reliably even when no browser tab is open.
   - Enforces priority semantics: active alarms override ambient modes and cleanly restore the previous state upon dismissal.

5. **`web/` (Studio UI & Arcade Runner)**
   - **Virtual Matrix Preview:** Persistent 32×32 LED canvas reflecting the active framebuffer.
   - **Controls:** Device scanner/status, power, brightness, orientation, clock, timers, scoreboard, scrolling text.
   - **Art & Animation Lab:** 32×32 canvas editor, multi-frame timeline, and live media importer with visual quality controls.
   - **Scheduler UI:** Visual daily/weekly timeline and alarm editor.
   - **Arcade Runner:** Fixed-timestep 60 FPS loop with keyboard input (`Arrow` / `WASD` / `Space`), rendering to a `32×32` buffer and streaming frames over `/ws/stream`.

---

## 4. Error Handling & Resilience

- **BLE Disconnects:** `IDotMatrixBLETransport` transitions to `reconnecting`, notifies the UI over WebSocket, and retries with bounded exponential backoff without crashing the daemon or losing scheduled jobs.
- **Game Frame Backpressure:** Incoming WebSocket frames overwrite a single-slot pending buffer (latest-frame-wins) so BLE latency never causes unbounded frame queues or sluggish controls.
- **Invalid Media / Oversized GIFs:** Media endpoints validate file types, frame counts, and BLE payload size limits before attempting upload, returning structured HTTP 400 errors with actionable suggestions (e.g., reduce FPS or frame count).

---

## 5. Testing Strategy

- **Protocol Unit Tests (`pytest`):** Byte-for-byte verification of every iDotMatrix packet encoder and chunking/checksum helper.
- **Transport & Scheduler Tests (`pytest`):** End-to-end API, WebSocket streaming, and scheduler trigger tests against `VirtualTransport` with mocked clocks.
- **Media Pipeline Tests (`pytest`):** Deterministic output dimensions, gamma curve application, and GIF frame optimization checks.
- **Frontend Tests (`vitest` / TypeScript build):** Game state logic (Tetris collision/line clear, shooter hitboxes, raycaster math) and WebSocket frame serialization verified without hardware.

---

## 6. Phased Delivery Plan

Because the platform spans four substantial subsystems, implementation is decomposed into four sequential phases (tracked in [`ROADMAP.md`](../../../ROADMAP.md)), each with its own focused implementation plan:

1. **Phase 1 — Foundation & Hardware Link:** Backend/frontend scaffolds, `VirtualTransport`, iDotMatrix protocol layer, `IDotMatrixBLETransport`, Virtual 32×32 preview, core productivity controls.
2. **Phase 2 — Art & Animation Lab:** LED-calibrated media pipeline, browser 32×32 pixel/animation editor, local asset library.
3. **Phase 3 — Visual Scheduler & Alarms:** Persistent SQLite scheduler engine, visual timeline UI, recurring routines, visual alarms.
4. **Phase 4 — 32×32 Arcade Engine:** Low-latency WS→BLE game streaming pipeline, Tetris, Retro Space Shooter, and 32×32 Mini-Doom raycaster.
