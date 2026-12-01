import { useEffect, useState } from "react";
import { api, type DisplayStatus, type StreamEncoding } from "../../lib/api";
import { renderBounceFrame, renderPlasmaFrame } from "../../lib/frame";

interface Props {
  status: DisplayStatus | null;
  wsConnected: boolean;
  sendFrame: (frame: Uint8Array) => boolean;
  onStatus: (s: DisplayStatus) => void;
  onError: (msg: string | null) => void;
}

export function StreamPanel({ status, wsConnected, sendFrame, onStatus, onError }: Props) {
  const [running, setRunning] = useState(false);
  const [pattern, setPattern] = useState<"plasma" | "bounce">("bounce");
  const [targetFps, setTargetFps] = useState(15);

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
  const encoding = status?.frame_encoding ?? "delta";

  const setBleMode = async (mode: StreamEncoding) => {
    onError(null);
    try {
      onStatus(await api.streamMode(mode));
    } catch (e) {
      onError(e instanceof Error ? e.message : "Could not change stream mode");
    }
  };

  return (
    <div className="stack">
      <p className="card-sub" style={{ margin: 0 }}>
        Tests the real-time WebSocket → BLE frame pipeline. <strong>DELTA</strong> sends only changed pixels (~2–3× faster
        for games like Tetris &amp; Bounce); <strong>DIY</strong> sends raw RGB; <strong>PNG</strong> sends compressed full frames.
      </p>

      <div className="row" style={{ justifyContent: "space-between" }}>
        <div className="segmented">
          <button className={pattern === "bounce" ? "active" : ""} onClick={() => setPattern("bounce")}>
            Bounce Sprite
          </button>
          <button className={pattern === "plasma" ? "active" : ""} onClick={() => setPattern("plasma")}>
            Plasma Wave
          </button>
        </div>

        <div className="segmented" aria-label="Stream encoding">
          {(["delta", "diy", "png"] as const).map((m) => (
            <button key={m} className={encoding === m ? "active" : ""} onClick={() => void setBleMode(m)}>
              {m.toUpperCase()}
            </button>
          ))}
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
          <span>Delta / Full</span>
          <strong>
            {stats?.delta_frames ?? 0} / {stats?.full_frames ?? 0}
          </strong>
        </div>
        <div className="telemetry-cell">
          <span>Dropped / Skip</span>
          <strong>
            {stats?.dropped ?? 0} / {stats?.skipped_frames ?? 0}
          </strong>
        </div>
      </div>
    </div>
  );
}
