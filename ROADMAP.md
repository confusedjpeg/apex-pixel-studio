# Roadmap & Plan Items

A phased build plan for **Apex Pixel Studio**. Each phase delivers a usable milestone and is designed to be verified on both the **Virtual 32×32 Display** and physical **Apex Pixel 32×32** hardware.

---

## Phase 0 — Project Foundation & Mental Model *(Complete)*
- [x] Research Apex Pixel Display 32×32 hardware & iDotMatrix BLE protocol viability
- [x] Decide architecture: Hybrid React/Vite (TypeScript) Studio + Python (`FastAPI` + `bleak`) BLE daemon
- [x] Create `apex-pixel-studio` repository with base conventional files (`README.md`, `ARCHITECTURE.md`, `ROADMAP.md`, `CONTRIBUTING.md`, `LICENSE`, `.gitignore`, `.editorconfig`)
- [x] Write validated design specification in `docs/superpowers/specs/`

---

## Phase 1 — Foundation, Hardware Link & Core Productivity *(Implemented — Pending Hardware Verification)*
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
- [ ] **Hardware verification:** Confirm all Phase 1 controls and live stream FPS on physical Apex Pixel 32×32 panel

---

## Phase 2 — Art & Animation Lab (Quality Upgrade)
**Goal:** Make creating, importing, and displaying pixel art & animations significantly better than the stock mobile app.

- [ ] **LED-Calibrated Media Pipeline (`server/media/`):**
  - [ ] Resizing modes: Nearest-neighbor (pixel art), Lanczos (photos), aspect-ratio crop/fit
  - [ ] Dithering algorithms: None, Floyd-Steinberg, Ordered (Bayer)
  - [ ] LED gamma correction, brightness/contrast, and saturation sliders with live side-by-side preview
  - [ ] GIF optimizer: frame-rate normalization, frame deduplication, size-safe chunking for BLE
- [ ] **Browser Pixel Art Editor:**
  - [ ] 32×32 interactive canvas (pencil, eraser, fill bucket, eyedropper, mirror symmetry, undo/redo)
  - [ ] Curated LED-friendly color palettes (e.g., PICO-8, Endesga 32, high-contrast neon)
  - [ ] Multi-frame animation timeline with onion-skinning & live preview on the physical display
- [ ] **Local Asset Library:** Save, tag, organize, and one-click push artworks and animations locally

---

## Phase 3 — Intuitive Visual Scheduler & Alarms
**Goal:** Replace clunky mobile scheduling with a clean, visual timeline that runs reliably in the background.

- [ ] **Persistent Schedule Engine (`server/scheduler/`):**
  - [ ] SQLite/JSON storage for routines, time blocks, and alarms
  - [ ] Background `asyncio` loop that runs even when the browser tab is closed
  - [ ] Priority rules (e.g., alarms override ambient art, then restore previous mode)
- [ ] **Visual Schedule Builder UI:**
  - [ ] Intuitive daily/weekly timeline (e.g., Morning Clock → Focus/Pomodoro → Ambient Art → Night Dim/Off)
  - [ ] Quick templates (Workday, Weekend, Sleep dim)
- [ ] **Alarms & Visual Notifications:**
  - [ ] Recurring/one-shot alarms with custom visual animations (sunrise fade, flashing icon, scrolling message) + optional laptop audio chime
  - [ ] Snooze / dismiss from the web UI

---

## Phase 4 — 32×32 Arcade & Retro Games
**Goal:** Turn the Apex Pixel Display into a playable desk arcade controlled from the laptop keyboard.

- [ ] **Arcade Engine Foundation:**
  - [ ] Browser 60 FPS game loop + keyboard input handler (arrow keys / WASD / Space)
  - [ ] Low-latency binary WebSocket frame streamer (`32×32×3` RGB)
  - [ ] Backend latest-frame-wins queue + adaptive dirty-pixel vs. full-frame BLE pacing
  - [ ] Live FPS / BLE latency telemetry HUD in the web UI
- [ ] **Game 1 — Tetris:**
  - [ ] 10×20 playfield + next-piece preview + compact pixel score readout on the 32×32 grid
  - [ ] Classic piece rotation, soft/hard drop, line-clear flash animation
- [ ] **Game 2 — Retro Space Shooter:**
  - [ ] Smooth 32×32 arcade shmup (player ship, enemy waves, bullets, explosions, score/lives HUD)
  - [ ] Tuned for high contrast and readability at ~10–15 FPS on LEDs
- [ ] **Game 3 — Mini-Doom (32×32 Raycaster):**
  - [ ] Wolfenstein/Doom-style DDA raycaster rendered directly to a 32×32 buffer
  - [ ] Distinct color-coded wall shading (distance fog), mini weapon sprite, simple enemy sprites & shooting

---

## Stretch / Future Ideas
- [ ] **Live Desktop Widgets:** Spotify/Now-Playing album art, Pomodoro timer, GitHub/build status, CPU/GPU telemetry, weather icons
- [ ] **Audio Reactive Visualizer:** Local microphone / loopback FFT spectrum streamed to the 32×32 grid
- [ ] **USB-Serial Transport:** Support for custom-flashed ESP32/RP2040 matrices if ever wired over USB data
- [ ] **Gamepad Support:** HTML5 Gamepad API so you can play 32×32 arcade games with an Xbox/PS controller
