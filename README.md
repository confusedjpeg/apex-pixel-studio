# Apex Pixel Studio

A local-first web platform for controlling, customizing, scheduling, and playing retro games on the **Apex Pixel Display 32×32** (iDotMatrix-compatible Bluetooth LED matrix).

> Built to replace the closed mobile app with an intuitive desktop/web studio, higher-quality pixel art & GIF processing, reliable background scheduling, and a real-time 32×32 arcade engine.

## Features (Planned & In Progress)

- **Live 32×32 Virtual Display** — Mirror your physical display in the browser or develop/test completely offline without hardware attached.
- **Core Productivity Modes** — Power, brightness, orientation, customizable clocks, countdown/stopwatch timers, scoreboards, and scrolling text.
- **Art & Animation Lab** — Browser pixel editor plus a high-quality image/GIF importer with LED-calibrated gamma correction, nearest-neighbor scaling, and Floyd-Steinberg dithering.
- **Visual Scheduler & Alarms** — Intuitive timeline UI for recurring daily routines and visual alarms, executed reliably in the background by the local daemon even when the browser tab is closed.
- **32×32 Arcade Engine** — Play keyboard-controlled retro games directly on the LED matrix over a low-latency WebSocket-to-BLE pipeline:
  - **Tetris**
  - **Retro Space Shooter**
  - **Mini-Doom** (experimental 32×32 raycaster)

## Architecture at a Glance

```text
Web Studio (React + Vite + TypeScript)
   ├── REST (/api)         → device config, assets, schedules
   └── WebSocket (/ws)     → live 32×32 preview & game frame streaming
          │
          ▼
Local Daemon (Python + FastAPI + bleak)
   ├── DisplayTransport    → IDotMatrixBLETransport | VirtualTransport
   ├── Protocol Layer      → pure iDotMatrix BLE packet encoders
   ├── Media Pipeline      → Pillow LED gamma, dithering, GIF optimization
   └── Scheduler Engine    → persistent background routine & alarm runner
          │
          ▼  (Bluetooth Low Energy — IDM-*)
Apex Pixel Display 32×32
```

For the complete mental model, protocol notes, and data-flow design, see [`ARCHITECTURE.md`](ARCHITECTURE.md) and the formal spec in [`docs/superpowers/specs/2026-11-27-apex-pixel-studio-design.md`](docs/superpowers/specs/2026-11-27-apex-pixel-studio-design.md).

## Getting Started (Windows)

**Prerequisites:** Python 3.11+ and Node.js 20+.

### Option A — One-Click Launch (Recommended)
Double-click **`Launch Apex Studio.bat`** in the project folder! It automatically:
- Stops any stale server on port `8765`,
- Runs first-time setup if needed,
- Starts the auto-reloading local daemon + Web UI at `http://127.0.0.1:8765`, and
- Opens your browser automatically.

Want a Desktop icon too? Run `.\scripts\create-shortcut.ps1` once in PowerShell.

### Option B — Dev Mode (Vite Hot-Reload)
```powershell
# 1. One-time setup (creates server/.venv and installs web dependencies)
.\scripts\setup.ps1

# 2. Launch auto-reloading BLE daemon (8765) + Vite Web Studio (auto-opens http://localhost:5173)
.\scripts\dev.ps1
```

You can also scan for nearby `IDM-*` panels from the CLI:

```powershell
.\server\.venv\Scripts\python.exe -m apex_studio scan
```

### Phase 1 Hardware Test Checklist
1. Power on your Apex Pixel Display 32×32 and **force-close the iDotMatrix mobile app** (BLE allows only one active connection).
2. Open `http://localhost:5173` and click **Scan Nearby** → **Connect** on your `IDM-*` panel.
3. Verify **Power**, **Brightness** (5–100%), **Flip 180°**, and **Sync Time**.
4. Test each tab: **Clock**, **Text**, **Timers** (Countdown + Stopwatch), **Score**, and **Image & Color**.
5. Open **Stream Lab** and click **Start Live Stream** to measure your panel's live BLE FPS & latency (used by Phase 4 games).

## Hardware Notes

- **Protocol:** Targets iDotMatrix-compatible 32×32 BLE displays (typically advertising as `IDM-…`).
- **USB vs. Bluetooth:** On most Apex 32×32 panels, the USB-C port is **power-only**; control happens over Bluetooth Low Energy (BLE). The transport layer is abstracted so USB-Serial can be added cleanly if a data-capable controller is used in the future.
- **Single BLE Connection:** BLE panels accept only one active connection at a time. Disconnect or close the mobile app before connecting from your laptop.

## Roadmap

See [`ROADMAP.md`](ROADMAP.md) for the full phased implementation plan:

- **Phase 0:** Repository setup, architecture, mental model, and design spec *(Complete)*
- **Phase 1:** Foundation, BLE bridge, iDotMatrix protocol, Virtual 32×32 simulator, core controls
- **Phase 2:** Art & Animation Lab (pixel editor, LED-calibrated image/GIF pipeline, asset library)
- **Phase 3:** Visual Scheduler & Alarms (timeline UI + persistent background runner)
- **Phase 4:** 32×32 Arcade Engine (Tetris, Retro Shooter, Mini-Doom raycaster)

## Repository Structure

```text
apex-pixel-studio/
├── README.md
├── ARCHITECTURE.md           # Deep mental model, protocol & data-flow notes
├── ROADMAP.md                # Phased milestones & plan items
├── CONTRIBUTING.md           # Workflow, style, and testing conventions
├── LICENSE                   # MIT
├── docs/
│   └── superpowers/specs/    # Validated design specifications
├── server/                   # Python FastAPI + bleak local daemon (Phase 1)
├── web/                      # React + Vite + TypeScript web studio (Phase 1)
└── assets/                   # Sample 32×32 pixel art, fonts, and palettes
```

## License

MIT — see [`LICENSE`](LICENSE).
