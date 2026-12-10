import { useEffect, useRef, useState } from "react";
import { api, type DisplayStatus, type StreamEncoding } from "../../lib/api";
import { HEIGHT, WIDTH, createBlankFrame } from "../../lib/frame";
import { BreakoutGame } from "./breakout";
import { MiniDoomGame } from "./doom";
import type { ArcadeGame, GameHud, GameId } from "./pixelDraw";
import { PongGame } from "./pong";
import { SpaceShooterGame } from "./shooter";
import { SnakeGame } from "./snake";
import { TetrisGame } from "./tetris";
import { GamepadTracker, type GamepadSnapshot } from "./useGamepad";

interface Props {
  status: DisplayStatus | null;
  wsConnected: boolean;
  sendFrame: (frame: Uint8Array) => boolean;
  onStatus: (s: DisplayStatus) => void;
  onError: (msg: string | null) => void;
}

const GAME_LIST: { id: GameId; label: string }[] = [
  { id: "tetris", label: "Tetris" },
  { id: "snake", label: "Snake" },
  { id: "pong", label: "Pong" },
  { id: "breakout", label: "Breakout" },
  { id: "shooter", label: "Star Blaster" },
  { id: "doom", label: "Mini-Doom" },
];

const CAPTURED_KEYS = new Set([
  "ArrowUp",
  "ArrowDown",
  "ArrowLeft",
  "ArrowRight",
  "Space",
  "KeyW",
  "KeyA",
  "KeyS",
  "KeyD",
  "KeyX",
  "Enter",
]);

function makeGame(id: GameId, pongAi: boolean): ArcadeGame {
  if (id === "snake") return new SnakeGame();
  if (id === "pong") return new PongGame(pongAi);
  if (id === "breakout") return new BreakoutGame();
  if (id === "shooter") return new SpaceShooterGame();
  if (id === "doom") return new MiniDoomGame();
  return new TetrisGame();
}

export function ArcadePanel({ status, wsConnected, sendFrame, onStatus, onError }: Props) {
  const [gameId, setGameId] = useState<GameId>("tetris");
  const [pongAi, setPongAi] = useState(true);
  const [playing, setPlaying] = useState(false);
  const [streamToPanel, setStreamToPanel] = useState(true);
  const [streamFps, setStreamFps] = useState(15);
  const [padInfo, setPadInfo] = useState<GamepadSnapshot>({
    connected: false,
    id: "",
    activeButtons: [],
    pressedCodes: new Set(),
    startPressed: false,
  });

  const gameRef = useRef<ArcadeGame>(makeGame("tetris", true));
  const frameRef = useRef<Uint8Array>(createBlankFrame());
  const heldRef = useRef<Set<string>>(new Set());
  const padTrackerRef = useRef(new GamepadTracker());
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [hud, setHud] = useState<GameHud>(() => gameRef.current.hud());

  const drawCanvas = (frame: Uint8Array) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const scale = canvas.width / WIDTH;
    for (let y = 0; y < HEIGHT; y++) {
      for (let x = 0; x < WIDTH; x++) {
        const i = (y * WIDTH + x) * 3;
        ctx.fillStyle = `rgb(${frame[i]},${frame[i + 1]},${frame[i + 2]})`;
        ctx.fillRect(x * scale, y * scale, scale, scale);
      }
    }
  };

  const selectGame = (nextId: GameId) => {
    setPlaying(false);
    heldRef.current.clear();
    setGameId(nextId);
    const g = makeGame(nextId, pongAi);
    gameRef.current = g;
    g.render(frameRef.current);
    drawCanvas(frameRef.current);
    setHud(g.hud());
  };

  const togglePongAi = (ai: boolean) => {
    setPongAi(ai);
    if (gameRef.current instanceof PongGame) {
      gameRef.current.setAiEnabled(ai);
      gameRef.current.reset();
      gameRef.current.render(frameRef.current);
      drawCanvas(frameRef.current);
      setHud(gameRef.current.hud());
    }
  };

  const restartGame = () => {
    heldRef.current.clear();
    gameRef.current.reset();
    gameRef.current.render(frameRef.current);
    drawCanvas(frameRef.current);
    setHud(gameRef.current.hud());
    if (streamToPanel && wsConnected) sendFrame(frameRef.current);
  };

  // Initial render on mount + passive gamepad status / Start-button polling while paused
  useEffect(() => {
    gameRef.current.render(frameRef.current);
    drawCanvas(frameRef.current);
    setHud(gameRef.current.hud());
  }, []);

  useEffect(() => {
    if (playing) return;
    const id = window.setInterval(() => {
      const snap = padTrackerRef.current.poll(
        performance.now(),
        () => {},
        () => setPlaying(true),
      );
      setPadInfo((prev) =>
        prev.connected === snap.connected &&
        prev.id === snap.id &&
        prev.activeButtons.join(",") === snap.activeButtons.join(",")
          ? prev
          : snap,
      );
    }, 120);
    return () => window.clearInterval(id);
  }, [playing]);

  // Keyboard listener active while playing
  useEffect(() => {
    if (!playing) {
      heldRef.current.clear();
      return;
    }

    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      if (!CAPTURED_KEYS.has(e.code)) return;

      if (e.code.startsWith("Arrow") || e.code === "Space") {
        e.preventDefault();
      }
      if (!e.repeat) {
        gameRef.current.onKeyDown(e.code);
      }
      heldRef.current.add(e.code);
    };

    const onKeyUp = (e: KeyboardEvent) => {
      heldRef.current.delete(e.code);
    };

    const onBlur = () => heldRef.current.clear();

    window.addEventListener("keydown", onKeyDown, { passive: false });
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", onBlur);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", onBlur);
    };
  }, [playing]);

  // 60 FPS local game loop + gamepad polling + throttled WebSocket frame streaming
  useEffect(() => {
    if (!playing) return;
    let rafId = 0;
    let lastTime = performance.now();
    let lastSend = 0;
    let lastHud = 0;
    let lastPadUi = 0;

    const tick = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;

      const game = gameRef.current;
      const snap = padTrackerRef.current.poll(
        now,
        (code) => game.onKeyDown(code),
        () => setPlaying(false),
      );
      const combinedHeld = new Set<string>(heldRef.current);
      for (const code of snap.pressedCodes) combinedHeld.add(code);

      game.step(dt, combinedHeld);
      game.render(frameRef.current);
      drawCanvas(frameRef.current);

      if (now - lastHud >= 80) {
        lastHud = now;
        setHud(game.hud());
      }

      if (now - lastPadUi >= 150) {
        lastPadUi = now;
        setPadInfo((prev) =>
          prev.connected === snap.connected &&
          prev.id === snap.id &&
          prev.activeButtons.join(",") === snap.activeButtons.join(",")
            ? prev
            : snap,
        );
      }

      if (streamToPanel && wsConnected && now - lastSend >= 1000 / streamFps) {
        lastSend = now;
        sendFrame(frameRef.current);
      }

      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [playing, streamToPanel, streamFps, wsConnected, sendFrame]);

  const pressKey = (code: string) => {
    gameRef.current.onKeyDown(code);
    heldRef.current.add(code);
    if (!playing) {
      gameRef.current.render(frameRef.current);
      drawCanvas(frameRef.current);
      setHud(gameRef.current.hud());
      if (streamToPanel && wsConnected) sendFrame(frameRef.current);
    }
  };

  const releaseKey = (code: string) => {
    heldRef.current.delete(code);
  };

  const g = gameRef.current;
  const stats = status?.stream;
  const encoding = status?.frame_encoding ?? "delta";

  const setBleMode = async (mode: StreamEncoding) => {
    onError(null);
    try {
      onStatus(await api.streamMode(mode));
    } catch (e) {
      onError(e instanceof Error ? e.message : "Could not change stream mode");
    }
  };

  const spaceLabel =
    gameId === "tetris" ? "Drop" : gameId === "breakout" ? "Launch" : gameId === "pong" ? "Serve" : "Fire";

  return (
    <div className="stack">
      <div className="row" style={{ justifyContent: "space-between" }}>
        <div className="segmented" style={{ flexWrap: "wrap" }}>
          {GAME_LIST.map((item) => (
            <button
              key={item.id}
              className={gameId === item.id ? "active" : ""}
              onClick={() => selectGame(item.id)}
            >
              {item.label}
            </button>
          ))}
        </div>

        <div className="row">
          {gameId === "pong" && (
            <div className="segmented">
              <button className={pongAi ? "active" : ""} onClick={() => togglePongAi(true)}>
                1P vs AI
              </button>
              <button className={!pongAi ? "active" : ""} onClick={() => togglePongAi(false)}>
                2P Local
              </button>
            </div>
          )}
          <button
            className={playing ? "btn btn-danger" : "btn btn-primary"}
            onClick={() => setPlaying((p) => !p)}
          >
            {playing ? "Pause" : "Play"}
          </button>
          <button className="btn btn-ghost" onClick={restartGame}>
            Restart
          </button>
        </div>
      </div>

      <div>
        <div className="card-title">{g.title}</div>
        <div className="card-sub">{g.subtitle}</div>
      </div>

      <div className="arcade-stage">
        <canvas ref={canvasRef} width={256} height={256} className="arcade-canvas" />

        <div className="stack" style={{ flex: 1, minWidth: 200 }}>
          <div className="arcade-hud">
            <div className="telemetry-cell">
              <span>Score</span>
              <strong>{hud.score}</strong>
            </div>
            <div className="telemetry-cell">
              <span>{hud.label1}</span>
              <strong>{hud.value1}</strong>
            </div>
            <div className="telemetry-cell">
              <span>{hud.label2}</span>
              <strong>{hud.value2}</strong>
            </div>
            <div className="telemetry-cell">
              <span>BLE FPS</span>
              <strong>{stats ? stats.fps.toFixed(1) : "—"}</strong>
            </div>
          </div>

          <div className="timeline-box stack">
            <div className="card-sub">
              <strong>Controls:</strong> {g.controls}
            </div>
            <div className="dpad-row">
              {(
                [
                  ["ArrowLeft", "◀"],
                  ["ArrowUp", "▲"],
                  ["ArrowDown", "▼"],
                  ["ArrowRight", "▶"],
                  ["Space", spaceLabel],
                ] as const
              ).map(([code, label]) => (
                <button
                  key={code}
                  type="button"
                  className={code === "Space" ? "btn btn-accent" : "btn btn-ghost"}
                  onPointerDown={() => pressKey(code)}
                  onPointerUp={() => releaseKey(code)}
                  onPointerLeave={() => releaseKey(code)}
                  onPointerCancel={() => releaseKey(code)}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {/* ASUS / HTML5 Gamepad status & live diagnostic */}
          <div className="kv-strip" style={{ marginTop: 0 }}>
            <span>
              {padInfo.connected
                ? `Gamepad: ${padInfo.id.slice(0, 34)}${padInfo.id.length > 34 ? "…" : ""}`
                : "Gamepad: None (connect BT/USB & press a button)"}
            </span>
            <span className={`pill ${padInfo.connected ? "pill-live" : ""}`}>
              {padInfo.connected
                ? padInfo.activeButtons.length
                  ? `Btn ${padInfo.activeButtons.join(",")}`
                  : "Ready"
                : "Idle"}
            </span>
          </div>

          <label className="row" style={{ cursor: "pointer" }}>
            <input
              type="checkbox"
              checked={streamToPanel}
              onChange={(e) => setStreamToPanel(e.target.checked)}
            />
            <span>Stream frames to physical panel ({wsConnected ? "WS Live" : "WS Offline"})</span>
          </label>

          {streamToPanel && (
            <div className="stack">
              <div className="row" style={{ justifyContent: "space-between" }}>
                <span className="card-sub">BLE Mode</span>
                <div className="segmented">
                  {(["delta", "diy", "png"] as const).map((m) => (
                    <button key={m} className={encoding === m ? "active" : ""} onClick={() => void setBleMode(m)}>
                      {m.toUpperCase()}
                    </button>
                  ))}
                </div>
              </div>

              <div className="field">
                <label htmlFor="arcade-fps">
                  <span>Panel Stream Cap</span>
                  <strong>
                    {streamFps} FPS {stats?.latency_ms != null ? `· ${stats.latency_ms}ms` : ""}
                    {stats?.delta_frames ? ` · ${stats.delta_frames}Δ` : ""}
                  </strong>
                </label>
                <input
                  id="arcade-fps"
                  type="range"
                  min={4}
                  max={25}
                  value={streamFps}
                  onChange={(e) => setStreamFps(Number(e.target.value))}
                />
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
