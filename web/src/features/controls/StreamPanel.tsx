import { useEffect, useState } from "react";
import type { DisplayStatus } from "../../lib/api";
import { renderBounceFrame, renderPlasmaFrame } from "../../lib/frame";

interface Props {
  status: DisplayStatus | null;
  wsConnected: boolean;
  sendFrame: (frame: Uint8Array) => boolean;
}

export function StreamPanel({ status, wsConnected, sendFrame }: Props) {
  const [running, setRunning] = useState(false);
  const [pattern, setPattern] = useState<"plasma" | "bounce">("bounce");
  const [targetFps, setTargetFps] = useState(12);

  useEffect(() => {
    if (!running) return;
    const start = performance.now();
    const id = window.setInterval(() => {
      const t = (performance.now() - start) / 1000;
      const frame = pattern === "plasma" ? renderPlasmaFrame(t) : renderBounceFrame(t);
      sendFrame(frame);
    }, Math.round(1000 / targetFps));
    return () => window.clearInterval(id);
  }, [running, pattern, targetFps, sendFrame]);

  const stats = status?.stream;

  return (
    <div className="stack">
      <p className="card-sub" style={{ margin: 0 }}>
        Tests the real-time WebSocket → BLE frame pipeline (latest-frame-wins queue) that Phase 4 retro games will use.
      </p>

      <div className="row">
        <div className="segmented">
          <button className={pattern === "bounce" ? "active" : ""} onClick={() => setPattern("bounce")}>
            Bounce Sprite
          </button>
          <button className={pattern === "plasma" ? "active" : ""} onClick={() => setPattern("plasma")}>
            Plasma Wave
          </button>
        </div>

        <button
          className={running ? "btn btn-danger" : "btn btn-primary"}
          disabled={!wsConnected}
          onClick={() => setRunning((r) => !r)}
        >
          {running ? "Stop Stream" : "Start Live Stream"}
        </button>
      </div>

      <div className="field">
        <label htmlFor="stream-fps">
          <span>Target Submit Rate</span>
          <strong>{targetFps} FPS</strong>
        </label>
        <input
          id="stream-fps"
          type="range"
          min={2}
          max={30}
          value={targetFps}
          onChange={(e) => setTargetFps(Number(e.target.value))}
        />
      </div>

      <div className="telemetry-grid">
        <div className="telemetry-cell">
          <span>BLE FPS</span>
          <strong>{stats ? stats.fps.toFixed(1) : "—"}</strong>
        </div>
        <div className="telemetry-cell">
          <span>Latency</span>
          <strong>{stats?.latency_ms != null ? `${stats.latency_ms}ms` : "—"}</strong>
        </div>
        <div className="telemetry-cell">
          <span>Sent</span>
          <strong>{stats?.sent ?? 0}</strong>
        </div>
        <div className="telemetry-cell">
          <span>Dropped</span>
          <strong>{stats?.dropped ?? 0}</strong>
        </div>
      </div>
    </div>
  );
}
