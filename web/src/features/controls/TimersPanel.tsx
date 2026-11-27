import { useState } from "react";
import { api, type DisplayStatus } from "../../lib/api";

interface Props {
  onStatus: (s: DisplayStatus) => void;
  onError: (msg: string | null) => void;
}

export function TimersPanel({ onStatus, onError }: Props) {
  const [minutes, setMinutes] = useState(5);
  const [seconds, setSeconds] = useState(0);

  const run = async (fn: () => Promise<DisplayStatus>) => {
    onError(null);
    try {
      onStatus(await fn());
    } catch (e) {
      onError(e instanceof Error ? e.message : "Timer command failed");
    }
  };

  return (
    <div className="stack">
      <div className="stack">
        <h3 className="card-title">Countdown</h3>
        <div className="grid-2">
          <div className="field">
            <label htmlFor="cd-min">Minutes (0–59)</label>
            <input
              id="cd-min"
              type="number"
              className="input"
              min={0}
              max={59}
              value={minutes}
              onChange={(e) => setMinutes(Math.max(0, Math.min(59, Number(e.target.value) || 0)))}
            />
          </div>
          <div className="field">
            <label htmlFor="cd-sec">Seconds (0–59)</label>
            <input
              id="cd-sec"
              type="number"
              className="input"
              min={0}
              max={59}
              value={seconds}
              onChange={(e) => setSeconds(Math.max(0, Math.min(59, Number(e.target.value) || 0)))}
            />
          </div>
        </div>

        <div className="row">
          {[1, 5, 15, 25].map((m) => (
            <button
              key={m}
              className="btn btn-ghost"
              onClick={() => {
                setMinutes(m);
                setSeconds(0);
              }}
            >
              {m}m
            </button>
          ))}
        </div>

        <div className="row">
          <button
            className="btn btn-primary"
            onClick={() => void run(() => api.countdown({ action: "start", minutes, seconds }))}
          >
            Start
          </button>
          <button className="btn btn-ghost" onClick={() => void run(() => api.countdown({ action: "pause" }))}>
            Pause
          </button>
          <button className="btn btn-ghost" onClick={() => void run(() => api.countdown({ action: "restart" }))}>
            Restart
          </button>
          <button className="btn btn-danger" onClick={() => void run(() => api.countdown({ action: "stop" }))}>
            Stop
          </button>
        </div>
      </div>

      <hr style={{ border: 0, borderTop: "1px solid var(--border)", margin: "6px 0" }} />

      <div className="stack">
        <h3 className="card-title">Stopwatch</h3>
        <div className="row">
          <button className="btn btn-primary" onClick={() => void run(() => api.stopwatch("start"))}>
            Start 00:00
          </button>
          <button className="btn btn-ghost" onClick={() => void run(() => api.stopwatch("pause"))}>
            Pause
          </button>
          <button className="btn btn-ghost" onClick={() => void run(() => api.stopwatch("resume"))}>
            Resume
          </button>
          <button className="btn btn-ghost" onClick={() => void run(() => api.stopwatch("reset"))}>
            Reset
          </button>
        </div>
      </div>
    </div>
  );
}
