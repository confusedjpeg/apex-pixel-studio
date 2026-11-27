# Architecture & Mental Model

This document captures the technical mental model for **Apex Pixel Studio** — how the browser studio, local Python daemon, and Apex Pixel 32×32 LED matrix fit together, why key boundaries exist, and what hardware constraints shape the design.

---

## 1. Core Mental Model

Think of the entire platform around one unifying abstraction: **a `32×32` RGB framebuffer (`32 × 32 × 3 = 3,072 bytes`)**.

Whether the user is:
- sketching in the pixel editor,
- importing a GIF,
- previewing a scheduled routine, or
- playing Tetris or Mini-Doom at 60 FPS on their keyboard,

every visual source either emits a **native hardware command** (for built-in panel modes like hardware clock/brightness) or a **32×32 RGB frame** sent through the same transport pipeline. Because of this:
1. The **Virtual 32×32 Display** in the browser and the **physical LED panel** always stay in sync.
2. You can build and test every feature — including schedules and games — with zero hardware connected.

---

## 2. System Topology

```text
┌────────────────────────────────────────────────────────────────┐
│  Browser UI (web/ — React + Vite + TypeScript)                 │
│                                                                │
│  ┌──────────────────┐  ┌──────────────────┐  ┌──────────────┐  │
│  │ Virtual 32×32    │  │ Control & Art    │  │ Arcade Game  │  │
│  │ Canvas Simulator │  │ & Scheduler UIs  │  │ Loop (60fps) │  │
│  └────────┬─────────┘  └────────┬─────────┘  └──────┬───────┘  │
└───────────┼─────────────────────┼───────────────────┼──────────┘
            │ WebSocket           │ REST JSON         │ Binary WS
            │ (/ws/stream)        │ (/api/v1/*)       │ (/ws/stream)
┌───────────▼─────────────────────▼───────────────────▼──────────┐
│  Local Daemon (server/ — Python 3.11+ / FastAPI / bleak)       │
│                                                                │
│  ┌──────────────────────────────────────────────────────────┐  │
│  │ DisplayService (active mode, state, frame broadcaster)   │  │
│  └───────┬──────────────────────────┬───────────────────────┘  │
│          │                          │                          │
│  ┌───────▼──────────┐       ┌───────▼───────────────────────┐  │
│  │ Scheduler Engine │       │ Media Pipeline (Pillow)       │  │
│  │ (asyncio + JSON/ │       │ • LED gamma correction        │  │
│  │  SQLite store)   │       │ • Nearest / Lanczos resize    │  │
│  └──────────────────┘       │ • Floyd-Steinberg dithering   │  │
│                             │ • GIF frame dedup & timing    │  │
│  ┌──────────────────────────▼───────────────────────────────┐  │
│  │ DisplayTransport (Abstract Interface)                    │  │
│  │   ├── IDotMatrixBLETransport (bleak, auto-reconnect)     │  │
│  │   ├── VirtualTransport (in-memory framebuffer)           │  │
│  │   └── [Future] SerialTransport (USB-Serial if ever used) │  │
│  └──────────────────────────┬───────────────────────────────┘  │
│                             │                                  │
│  ┌──────────────────────────▼───────────────────────────────┐  │
│  │ Protocol Layer (pure functions → bytes, 100% testable)   │  │
│  └──────────────────────────┬───────────────────────────────┘  │
└─────────────────────────────┼──────────────────────────────────┘
                              │ BLE GATT (Windows WinRT via bleak)
                    ┌─────────▼─────────┐
                    │ Apex Pixel 32×32  │
                    │  (IDM-XXXXXXXX)   │
                    └───────────────────┘
```

---

## 3. Why Hybrid (React + Python `bleak`)?

1. **Background reliability:** Schedules and alarms must fire even if the browser tab is closed or suspended by the OS. The Python daemon owns the BLE connection and scheduler loop independently of the UI.
2. **Windows BLE stability:** Python's `bleak` talks natively to Windows WinRT Bluetooth APIs without C++ native-addon build failures and handles reconnects and GATT write pacing reliably.
3. **Media quality:** Python's `Pillow` + `numpy` stack makes LED-calibrated image processing (gamma curve adjustment, palette quantization, dithering, animated GIF chunking) fast and deterministic.

---

## 4. Hardware & Protocol Constraints (iDotMatrix)

| Constraint | Reality | How We Design Around It |
| --- | --- | --- |
| **USB-C Port** | Power-only on standard Apex/iDotMatrix units | Primary control is BLE (`bleak`), behind a `DisplayTransport` interface so USB-Serial remains pluggable later |
| **Single BLE Master** | Only one device can connect at a time | Daemon surfaces clear connection status & retry guidance if the phone app is holding the lock |
| **BLE Throughput / FPS** | Full 32×32 frame pushes over BLE top out around ~8–15 FPS depending on MTU & ACK latency | Games run locally at 60 FPS; the WS bridge drops stale frames (latest-frame-wins queue) and prefers dirty-pixel/DIY updates when fewer pixels change |
| **LED Color & Gamma** | Raw sRGB photos look washed out or overly bright on RGB LEDs | Media pipeline applies LED-tuned gamma correction (~2.2–2.6) and optional dithering/contrast boost before upload |
| **Packet Chunking & ACKs** | Images and GIFs require chunked writes with specific header framing and ACK waits | Isolated inside `server/protocol/` as pure, unit-tested packet builders + transport pacing |

---

## 5. Module Boundaries

### `server/` (Python FastAPI + `bleak`)
- `protocol/` — Pure functions converting high-level commands (power, brightness, clock, countdown, scoreboard, text, DIY pixel, PNG/GIF chunks) into raw byte packets. No I/O, fully unit-tested.
- `transport/` — `DisplayTransport` base class + `IDotMatrixBLETransport` (BLE scanning, connection lifecycle, auto-reconnect, paced writes) + `VirtualTransport` (in-memory 32×32 canvas).
- `media/` — Image/GIF loader, resizing, dithering, LED gamma correction, and palette quantization.
- `scheduler/` — Persistent schedule/alarm store and background `asyncio` evaluator that triggers display actions at configured times.
- `api/` — FastAPI REST routes (`/api/v1/*`) and WebSocket endpoint (`/ws/stream`) for live preview and game frame ingestion.

### `web/` (React + Vite + TypeScript)
- `components/MatrixPreview/` — Crisp 32×32 LED simulator canvas (with optional circular LED pitch/glow aesthetic) that subscribes to `/ws/stream`.
- `features/controls/` — Device scanner/connector, power, brightness, rotation, clock/timer/scoreboard/text controls.
- `features/studio/` — Pixel art canvas editor, layers/palette tools, image/GIF importer with live dithering & gamma sliders.
- `features/scheduler/` — Visual timeline/calendar editor for daily routines and alarms.
- `features/arcade/` — Shared 32×32 game runner (keyboard input capture, fixed-timestep loop, frame serializer) + individual games (Tetris, Space Shooter, Mini-Doom).

---

## 6. Real-Time Game Streaming Strategy

Games execute in TypeScript in the browser (instant 60 FPS input response on the Virtual Display) and stream frames to the daemon over WebSocket:

1. **Latest-Frame-Wins Queue:** The backend never buffers a backlog of old game frames. If BLE is still sending frame *N*, frame *N+1* is overwritten by *N+2* so input latency stays minimal.
2. **Adaptive Diffing (Optimization):** When a frame changes only a small number of pixels (e.g., a falling Tetris piece), the transport can send targeted DIY pixel updates rather than a full 32×32 image packet; when >threshold pixels change (e.g., Mini-Doom camera turn), it sends a full frame packet.
3. **32×32 Design Language:** Games use high-contrast palettes and bold silhouettes so they remain readable on a 32×32 physical LED grid.
