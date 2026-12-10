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

## Phase 5 — Faster Arcade FPS (BLE Delta Streaming) *(Complete)*
**Goal:** Push real-time Arcade & Stream Lab frame rates well past ~5.5 FPS by sending only changed pixels when possible.

- [x] **Pure Frame Diffing (`server/apex_studio/protocol/delta.py`):** Computes dirty-pixel coordinate batches (`graffiti` opcode) grouped by RGB color, falling back to full DIY frames above 180 changed pixels or 12 color groups
- [x] **No-Ack Intermediate Burst Pacing (`server/apex_studio/transport/ble.py` & `service.py`):** Intermediate delta packets use write-without-response with final-packet flow fence; identical consecutive frames are skipped with zero BLE traffic
- [x] **Runtime Stream Mode Switcher (`POST /api/v1/stream/mode`):** Live switch between `DELTA`, `DIY`, and `PNG` directly from **Arcade** and **Stream Lab**, with delta/full/skip telemetry

---

## Phase 6 — Live Desktop Widgets (Productivity & Ambient) *(Complete)*
**Goal:** Turn the 32×32 matrix into a living desk companion with real-time widgets.

- [x] **Spotify / Now Playing Widget (`server/apex_studio/now_playing.py`):** Reads Windows Media Controls (`winrt-Windows.Media.Control`) with zero API keys, quantizes live album art to 32×32, and animates `Full Cover` or `Cover + EQ Bars`
- [x] **Animated Weather Widget (`server/apex_studio/weather.py`):** Keyless Open-Meteo geocoding & live conditions with 6 animated 32×32 weather scenes (sun rays, moon & stars, clouds, rain, snow, storm lightning) + `°C`/`°F` readout
- [x] **Pomodoro Focus Overlay (`server/apex_studio/widgets.py` & `WidgetsPanel.tsx`):** Configurable Focus / Short Break / Long Break timer with 32×32 perimeter progress ring, session dots, and completion chime

---

## Phase 7 — Audio-Reactive Visualizer *(Complete)*
**Goal:** Stream live laptop audio / microphone FFT spectrum bars and beat pulses directly to the 32×32 grid.

- [x] **Local Audio Capture / Web Audio FFT (`VisualizerPanel.tsx` & `visualizerEngine.ts`):** System/Tab Audio (`getDisplayMedia`), Microphone (`getUserMedia`), and Demo Beat sources with 4 LED visualizer modes (`16-Band Bars`, `Mirror`, `Bass Pulse`, `32-Band`), 4 color themes, sensitivity/smoothing sliders, and live Bass/Mid/Treble meters

---

## Phase 8 — ASUS Gamepad Support + Classic Arcade Expansion *(Complete)*
**Goal:** Play all 32×32 games using a Bluetooth/USB gamepad (including ASUS controller mapping) and expand the game library.

- [x] **HTML5 Gamepad API Mapper (`useGamepad.ts`):** Live button/axis diagnostic strip & standard Bluetooth/USB mapping (D-Pad, Left Stick, A/RB/RT primary, B/X/Y secondary, Start toggle)
- [x] **Snake (`snake.ts`):** Classic 32×32 grid snake with buffered turns, pulsing apples, and speed tiers
- [x] **Pong (`pong.ts`):** Single-player vs adaptive AI opponent + local 2-player paddle mode (`W/S` vs `↑/↓`)
- [x] **Breakout (`breakout.ts`):** Brick-breaker with armored 2-HP row, neon bricks, angled paddle bounce, and levels

---

## Stretch / Future Ideas
- [ ] **USB-Serial Transport:** Support for custom-flashed ESP32/RP2040 matrices if ever wired over USB data
- [ ] **GitHub / Build Status Widget:** Live repo CI/PR status badge on the matrix
