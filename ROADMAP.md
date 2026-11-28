# Roadmap & Plan Items

A phased build plan for **Apex Pixel Studio**. Each phase delivers a usable milestone and is designed to be verified on both the **Virtual 32×32 Display** and physical **Apex Pixel 32×32** hardware.

---

## Phase 0 — Project Foundation & Mental Model *(Complete)*
- [x] Research Apex Pixel Display 32×32 hardware & iDotMatrix BLE protocol viability
- [x] Decide architecture: Hybrid React/Vite (TypeScript) Studio + Python (`FastAPI` + `bleak`) BLE daemon
- [x] Create `apex-pixel-studio` repository with base conventional files (`README.md`, `ARCHITECTURE.md`, `ROADMAP.md`, `CONTRIBUTING.md`, `LICENSE`, `.gitignore`, `.editorconfig`)
- [x] Write validated design specification in `docs/superpowers/specs/`

---

## Phase 1 — Foundation, Hardware Link & Core Productivity *(Complete)*
**Goal:** Connect to the Apex Pixel 32×32 from the local web app (or Virtual Display) and reach feature parity with the stock app's core utilities.

- [x] **Backend scaffold (`server/`):** FastAPI app, config, structured logging, pytest setup
- [x] **Transport abstraction:** `DisplayTransport` interface + `RecordingTransport` + `DisplaySimulator` (in-memory 32×32 framebuffer)
- [x] **iDotMatrix protocol layer (`server/apex_studio/protocol/`):** Pure, unit-tested byte encoders for:
  - [x] Power on/off & brightness (5–100%)
  - [x] Screen orientation / flip
  - [x] Time sync & built-in clock styles
  - [x] Countdown, stopwatch, and scoreboard modes
  - [x] Scrolling text & color/speed options
  - [x] DIY single-pixel draw & full 32×32 PNG/frame upload
- [x] **BLE transport (`BleTransport`):** Device discovery (`IDM-*`), connect/disconnect, ACK pacing, single-connection error messaging
- [x] **Frontend scaffold (`web/`):** React + Vite + TypeScript UI shell + live **32×32 Virtual Matrix Preview** over WebSocket
- [x] **Core Controls UI:** Device picker/status bar, power/brightness, clock/timer/scoreboard, text sender, image/color uploader, and Stream Lab telemetry
- [x] **One-command dev launcher:** `scripts/setup.ps1` and `scripts/dev.ps1` to start both `server/` and `web/` together locally
- [x] **Hardware verification:** Confirmed on physical Apex Pixel 32×32 (`5.5 FPS`, `172 ms` full-frame latency, 300/300 frames zero errors)

---

## Phase 2 — Art & Animation Lab (Quality Upgrade) *(Complete)*
**Goal:** Make creating, importing, and displaying pixel art & animations significantly better than the stock mobile app.

- [x] **LED-Calibrated Media Pipeline (`server/apex_studio/media.py`):**
  - [x] Resizing modes: Nearest-neighbor (pixel art), Lanczos (photos), aspect-ratio fit/fill/stretch
  - [x] Dithering algorithms: None, Floyd-Steinberg, Ordered (Bayer 4×4)
  - [x] LED gamma correction, contrast, saturation, and palette color sliders with live preview
  - [x] GIF optimizer: frame-rate cap, consecutive frame deduplication, BLE size-safe chunking (`TYPE_GIF = 1`)
- [x] **Browser Pixel Art Editor (`web/src/features/studio/PixelEditor.tsx`):**
  - [x] 32×32 interactive canvas (pencil, eraser, fill bucket, eyedropper, horizontal mirror, grid, undo/redo)
  - [x] Curated LED-friendly color palettes (PICO-8, Neon LED)
  - [x] Multi-frame animation timeline with onion-skinning, playback, live mirror to panel, and GIF export
- [x] **Local Asset Library (`server/apex_studio/library.py` & `LibraryPanel.tsx`):** Save, preview, load back into editor, delete, and one-click push artworks and animations locally

---

## Phase 3 — Intuitive Visual Scheduler & Alarms *(Complete)*
**Goal:** Replace clunky mobile scheduling with a clean, visual timeline that runs reliably in the background.

- [x] **Persistent Schedule Engine (`server/apex_studio/scheduler.py`):**
  - [x] SQLite storage (`data/studio.db`) for routines, time blocks, and alarms + `last_device.json` auto-reconnect
  - [x] Background `asyncio` loop that runs even when the browser tab is closed
  - [x] Priority rules (alarms override ambient modes and restore previous mode on dismiss)
- [x] **Visual Schedule Builder UI (`web/src/features/scheduler/SchedulerPanel.tsx`):**
  - [x] 24-hour visual timeline with live current-time needle and routine/alarm markers
  - [x] Quick templates (`Workday Preset`, `Sleep Dim Preset`)
- [x] **Alarms & Visual Notifications:**
  - [x] Recurring & one-shot alarms with custom visual animations (`Sunrise Warm Fade`, `Flash Alert`, `Neon Pulse`) + optional laptop Web Audio chime
  - [x] Live ringing banner with **Snooze 5m** and **Dismiss** from the web UI

---

## Phase 4 — 32×32 Arcade & Retro Games *(Complete)*
**Goal:** Turn the Apex Pixel Display into a playable desk arcade controlled from the laptop keyboard.

- [x] **Arcade Engine Foundation (`web/src/features/arcade/`):**
  - [x] Browser 60 FPS game loop + keyboard input handler (arrow keys / WASD / Space) + on-screen D-Pad
  - [x] Low-latency binary WebSocket frame streamer (`32×32×3` RGB) with configurable FPS cap
  - [x] Backend latest-frame-wins queue so BLE latency never buffers stale inputs
  - [x] Live Score / HUD + BLE FPS & latency telemetry in the web UI
- [x] **Game 1 — Tetris (`tetris.ts`):**
  - [x] 10×20 playfield + next-piece preview + ghost shadow + compact pixel score & level readout
  - [x] Classic wall-kick rotation, soft/hard drop, and line-clear scoring
- [x] **Game 2 — Retro Space Shooter (`shooter.ts`):**
  - [x] Smooth 32×32 arcade shmup (player ship, escalating enemy waves, bullets, explosions, lives/wave HUD)
  - [x] Tuned for high contrast and readability on physical 32×32 LEDs
- [x] **Game 3 — Mini-Doom (`doom.ts`):**
  - [x] 2.5D DDA raycaster rendered directly to a 32×32 buffer
  - [x] Color-coded wall shading with distance fog, weapon & muzzle flash, stalking Imp sprites & hitscan shooting

---

## Stretch / Future Ideas
- [ ] **Live Desktop Widgets:** Spotify/Now-Playing album art, Pomodoro timer, GitHub/build status, CPU/GPU telemetry, weather icons
- [ ] **Audio Reactive Visualizer:** Local microphone / loopback FFT spectrum streamed to the 32×32 grid
- [ ] **USB-Serial Transport:** Support for custom-flashed ESP32/RP2040 matrices if ever wired over USB data
- [ ] **Gamepad Support:** HTML5 Gamepad API so you can play 32×32 arcade games with an Xbox/PS controller
