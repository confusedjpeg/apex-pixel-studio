import { useCallback, useEffect, useRef, useState } from "react";
import { api, type DisplayStatus } from "../../lib/api";
import {
  HEIGHT,
  WIDTH,
  cloneFrame,
  createBlankFrame,
  floodFill,
  frameToBase64,
  getPixel,
  hexToRgb,
  rgbToHex,
  setPixel,
} from "../../lib/frame";

type Tool = "pencil" | "eraser" | "fill" | "eyedropper";

const PALETTES: Record<string, string[]> = {
  "PICO-8": [
    "#000000", "#1d2b53", "#7e2553", "#008751",
    "#ab5236", "#5f574f", "#c2c3c7", "#fff1e8",
    "#ff004d", "#ffa300", "#ffec27", "#00e436",
    "#29adff", "#83769c", "#ff77a8", "#ffccaa",
  ],
  "Neon LED": [
    "#000000", "#ffffff", "#ffb000", "#ff4f5e",
    "#36e27b", "#52a8ff", "#c084fc", "#00f5d4",
    "#ff007f", "#f9c74f", "#f3722c", "#43aa8b",
  ],
};

export interface LoadedEditorProject {
  name: string;
  frames: Uint8Array[];
  frameMs: number;
  nonce: number;
}

interface Props {
  loadedProject: LoadedEditorProject | null;
  sendFrame: (frame: Uint8Array) => boolean;
  onStatus: (s: DisplayStatus) => void;
  onError: (msg: string | null) => void;
  onLibraryChanged: () => void;
}

export function PixelEditor({ loadedProject, sendFrame, onStatus, onError, onLibraryChanged }: Props) {
  const [frames, setFrames] = useState<Uint8Array[]>(() => [createBlankFrame()]);
  const [activeIdx, setActiveIdx] = useState(0);
  const [history, setHistory] = useState<Uint8Array[][]>([]);
  const [future, setFuture] = useState<Uint8Array[][]>([]);

  const [tool, setTool] = useState<Tool>("pencil");
  const [color, setColor] = useState("#ffb000");
  const [paletteName, setPaletteName] = useState("PICO-8");
  const [mirrorX, setMirrorX] = useState(false);
  const [showGrid, setShowGrid] = useState(true);
  const [onionSkin, setOnionSkin] = useState(true);
  const [liveMirror, setLiveMirror] = useState(false);

  const [frameMs, setFrameMs] = useState(150);
  const [playing, setPlaying] = useState(false);
  const [name, setName] = useState("Pixel Art");
  const [busy, setBusy] = useState(false);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawingRef = useRef(false);
  const snapshotRef = useRef<Uint8Array[] | null>(null);

  // Load an asset from the Library into the editor when requested
  useEffect(() => {
    if (!loadedProject) return;
    setFrames(loadedProject.frames.map(cloneFrame));
    setActiveIdx(0);
    setFrameMs(loadedProject.frameMs || 150);
    setName(loadedProject.name);
    setHistory([]);
    setFuture([]);
    setPlaying(false);
  }, [loadedProject]);

  // Playback loop for multi-frame animations
  useEffect(() => {
    if (!playing || frames.length <= 1) return;
    const id = window.setInterval(() => {
      setActiveIdx((i) => (i + 1) % frames.length);
    }, frameMs);
    return () => window.clearInterval(id);
  }, [playing, frames.length, frameMs]);

  const activeFrame = frames[Math.min(activeIdx, frames.length - 1)] ?? frames[0];

  // Live mirror to hardware over WebSocket if toggled on
  useEffect(() => {
    if (liveMirror && activeFrame) {
      sendFrame(activeFrame);
    }
  }, [liveMirror, activeFrame, sendFrame]);

  // Render editor canvas (384x384 -> 12px per pixel)
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !activeFrame) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const size = canvas.width;
    const cell = size / WIDTH;
    ctx.fillStyle = "#08090c";
    ctx.fillRect(0, 0, size, size);

    // Onion skin of previous frame
    const prevFrame = onionSkin && activeIdx > 0 && !playing ? frames[activeIdx - 1] : null;
    if (prevFrame) {
      for (let y = 0; y < HEIGHT; y++) {
        for (let x = 0; x < WIDTH; x++) {
          const [r, g, b] = getPixel(prevFrame, x, y);
          if (r + g + b > 0) {
            ctx.fillStyle = `rgba(${r},${g},${b},0.22)`;
            ctx.fillRect(x * cell, y * cell, cell, cell);
          }
        }
      }
    }

    // Active frame pixels
    for (let y = 0; y < HEIGHT; y++) {
      for (let x = 0; x < WIDTH; x++) {
        const [r, g, b] = getPixel(activeFrame, x, y);
        if (r + g + b > 0) {
          ctx.fillStyle = `rgb(${r},${g},${b})`;
          ctx.fillRect(x * cell, y * cell, cell, cell);
        }
      }
    }

    if (showGrid) {
      ctx.strokeStyle = "rgba(255,255,255,0.08)";
      ctx.lineWidth = 1;
      for (let i = 1; i < WIDTH; i++) {
        const pos = Math.round(i * cell) + 0.5;
        ctx.beginPath();
        ctx.moveTo(pos, 0);
        ctx.lineTo(pos, size);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(0, pos);
        ctx.lineTo(size, pos);
        ctx.stroke();
      }
      if (mirrorX) {
        ctx.strokeStyle = "rgba(255,176,0,0.45)";
        ctx.beginPath();
        ctx.moveTo(size / 2 + 0.5, 0);
        ctx.lineTo(size / 2 + 0.5, size);
        ctx.stroke();
      }
    }
  }, [activeFrame, activeIdx, frames, onionSkin, playing, showGrid, mirrorX]);

  const pushHistory = useCallback((prev: Uint8Array[]) => {
    setHistory((h) => [...h.slice(-29), prev.map(cloneFrame)]);
    setFuture([]);
  }, []);

  const getCell = (e: React.PointerEvent<HTMLCanvasElement>): [number, number] => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = Math.floor(((e.clientX - rect.left) / rect.width) * WIDTH);
    const y = Math.floor(((e.clientY - rect.top) / rect.height) * HEIGHT);
    return [Math.max(0, Math.min(WIDTH - 1, x)), Math.max(0, Math.min(HEIGHT - 1, y))];
  };

  const applyAt = (x: number, y: number, isClick: boolean) => {
    if (tool === "eyedropper") {
      const picked = getPixel(activeFrame, x, y);
      setColor(rgbToHex(picked));
      setTool("pencil");
      return;
    }

    const rgb = tool === "eraser" ? ([0, 0, 0] as [number, number, number]) : hexToRgb(color);
    setFrames((curr) => {
      const copy = [...curr];
      let nextFrame = cloneFrame(copy[activeIdx]);
      if (tool === "fill" && isClick) {
        nextFrame = floodFill(nextFrame, x, y, rgb);
      } else {
        setPixel(nextFrame, x, y, rgb);
        if (mirrorX) setPixel(nextFrame, WIDTH - 1 - x, y, rgb);
      }
      copy[activeIdx] = nextFrame;
      return copy;
    });
  };

  const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    drawingRef.current = true;
    snapshotRef.current = frames.map(cloneFrame);
    const [x, y] = getCell(e);
    applyAt(x, y, true);
  };

  const onPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current || tool === "fill" || tool === "eyedropper") return;
    const [x, y] = getCell(e);
    applyAt(x, y, false);
  };

  const onPointerUp = () => {
    if (drawingRef.current && snapshotRef.current) {
      pushHistory(snapshotRef.current);
    }
    drawingRef.current = false;
    snapshotRef.current = null;
  };

  const undo = () => {
    if (history.length === 0) return;
    const prev = history[history.length - 1];
    setFuture((f) => [frames.map(cloneFrame), ...f.slice(0, 29)]);
    setHistory((h) => h.slice(0, -1));
    setFrames(prev);
    setActiveIdx((i) => Math.min(i, prev.length - 1));
  };

  const redo = () => {
    if (future.length === 0) return;
    const next = future[0];
    setHistory((h) => [...h, frames.map(cloneFrame)]);
    setFuture((f) => f.slice(1));
    setFrames(next);
    setActiveIdx((i) => Math.min(i, next.length - 1));
  };

  const addFrame = (duplicate: boolean) => {
    pushHistory(frames);
    const created = duplicate ? cloneFrame(activeFrame) : createBlankFrame();
    const next = [...frames.slice(0, activeIdx + 1), created, ...frames.slice(activeIdx + 1)];
    setFrames(next);
    setActiveIdx(activeIdx + 1);
  };

  const deleteFrame = () => {
    if (frames.length <= 1) {
      pushHistory(frames);
      setFrames([createBlankFrame()]);
      return;
    }
    pushHistory(frames);
    const next = frames.filter((_, i) => i !== activeIdx);
    setFrames(next);
    setActiveIdx(Math.max(0, activeIdx - 1));
  };

  const clearFrame = () => {
    pushHistory(frames);
    setFrames((curr) => curr.map((f, i) => (i === activeIdx ? createBlankFrame() : f)));
  };

  const submit = async (push: boolean, save: boolean) => {
    setBusy(true);
    onError(null);
    try {
      const res = await api.studioFrames({
        name: name.trim() || "Pixel Art",
        frames_b64: frames.map(frameToBase64),
        frame_ms: frameMs,
        push,
        save,
      });
      onStatus(res.status);
      if (save) onLibraryChanged();
    } catch (e) {
      onError(e instanceof Error ? e.message : "Failed to export frames");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="stack">
      <div className="editor-toolbar">
        <div className="segmented">
          {(["pencil", "eraser", "fill", "eyedropper"] as Tool[]).map((t) => (
            <button key={t} className={tool === t ? "active" : ""} onClick={() => setTool(t)}>
              {t}
            </button>
          ))}
        </div>

        <div className="row">
          <button className={mirrorX ? "btn btn-accent" : "btn btn-ghost"} onClick={() => setMirrorX((v) => !v)}>
            Mirror X
          </button>
          <button className={showGrid ? "btn btn-accent" : "btn btn-ghost"} onClick={() => setShowGrid((v) => !v)}>
            Grid
          </button>
          <button className="btn btn-ghost" onClick={undo} disabled={history.length === 0}>
            Undo
          </button>
          <button className="btn btn-ghost" onClick={redo} disabled={future.length === 0}>
            Redo
          </button>
          <button className="btn btn-danger" onClick={clearFrame}>
            Clear
          </button>
        </div>
      </div>

      <div className="editor-workspace">
        <div className="editor-canvas-wrap">
          <canvas
            ref={canvasRef}
            width={384}
            height={384}
            className="editor-canvas"
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerUp}
          />
        </div>

        <div className="stack" style={{ flex: 1, minWidth: 180 }}>
          <div className="field">
            <label>Active Color</label>
            <div className="row">
              <input type="color" value={color} onChange={(e) => setColor(e.target.value)} />
              <code>{color}</code>
            </div>
          </div>

          <div className="field">
            <label>Palette</label>
            <select className="select" value={paletteName} onChange={(e) => setPaletteName(e.target.value)}>
              {Object.keys(PALETTES).map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>
            <div className="swatches" style={{ marginTop: 6 }}>
              {PALETTES[paletteName].map((hex) => (
                <button
                  key={hex}
                  type="button"
                  className={color.toLowerCase() === hex ? "swatch swatch-active" : "swatch"}
                  style={{ background: hex }}
                  title={hex}
                  onClick={() => {
                    setColor(hex);
                    if (tool === "eraser") setTool("pencil");
                  }}
                />
              ))}
            </div>
          </div>

          <label className="row" style={{ cursor: "pointer" }}>
            <input type="checkbox" checked={onionSkin} onChange={(e) => setOnionSkin(e.target.checked)} />
            <span>Onion skin (prev frame)</span>
          </label>
          <label className="row" style={{ cursor: "pointer" }}>
            <input type="checkbox" checked={liveMirror} onChange={(e) => setLiveMirror(e.target.checked)} />
            <span>Live mirror while drawing</span>
          </label>
        </div>
      </div>

      {/* Multi-frame animation timeline */}
      <div className="timeline-box stack">
        <div className="row" style={{ justifyContent: "space-between" }}>
          <span className="card-title">
            Timeline ({activeIdx + 1}/{frames.length} {frames.length === 1 ? "frame" : "frames"})
          </span>
          <div className="row">
            <button className="btn btn-ghost" onClick={() => addFrame(false)} disabled={frames.length >= 60}>
              + Blank
            </button>
            <button className="btn btn-ghost" onClick={() => addFrame(true)} disabled={frames.length >= 60}>
              + Duplicate
            </button>
            <button className="btn btn-danger" onClick={deleteFrame}>
              Remove
            </button>
            {frames.length > 1 && (
              <button
                className={playing ? "btn btn-danger" : "btn btn-accent"}
                onClick={() => setPlaying((p) => !p)}
              >
                {playing ? "Pause" : "Play"}
              </button>
            )}
          </div>
        </div>

        <div className="timeline-strip">
          {frames.map((_, idx) => (
            <button
              key={idx}
              type="button"
              className={idx === activeIdx ? "frame-chip active" : "frame-chip"}
              onClick={() => {
                setPlaying(false);
                setActiveIdx(idx);
              }}
            >
              #{idx + 1}
            </button>
          ))}
        </div>

        {frames.length > 1 && (
          <div className="field">
            <label htmlFor="frame-ms">
              <span>Frame Delay</span>
              <strong>
                {frameMs} ms ({(1000 / frameMs).toFixed(1)} FPS)
              </strong>
            </label>
            <input
              id="frame-ms"
              type="range"
              min={40}
              max={1000}
              step={10}
              value={frameMs}
              onChange={(e) => setFrameMs(Number(e.target.value))}
            />
          </div>
        )}
      </div>

      {/* Export / Save bar */}
      <div className="row">
        <input
          className="input"
          value={name}
          maxLength={64}
          onChange={(e) => setName(e.target.value)}
          placeholder="Artwork name…"
        />
        <button className="btn btn-primary" disabled={busy} onClick={() => void submit(true, false)}>
          {busy ? "Sending…" : frames.length > 1 ? "Push GIF to Panel" : "Push to Panel"}
        </button>
        <button className="btn btn-accent" disabled={busy} onClick={() => void submit(true, true)}>
          Save & Push
        </button>
        <button className="btn btn-ghost" disabled={busy} onClick={() => void submit(false, true)}>
          Save Only
        </button>
      </div>
    </div>
  );
}
