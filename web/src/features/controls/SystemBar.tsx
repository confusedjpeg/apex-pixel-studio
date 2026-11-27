import { useEffect, useState } from "react";
import { api, type DisplayStatus } from "../../lib/api";

interface SystemBarProps {
  status: DisplayStatus | null;
  onStatus: (s: DisplayStatus) => void;
  onError: (msg: string | null) => void;
}

export function SystemBar({ status, onStatus, onError }: SystemBarProps) {
  const [brightness, setBrightness] = useState(status?.brightness ?? 80);

  useEffect(() => {
    if (status?.brightness !== undefined) {
      setBrightness(status.brightness);
    }
  }, [status?.brightness]);

  const run = async (fn: () => Promise<DisplayStatus>) => {
    onError(null);
    try {
      onStatus(await fn());
    } catch (e) {
      onError(e instanceof Error ? e.message : "Command failed");
    }
  };

  const powerOn = status?.power ?? true;
  const flipped = status?.flipped ?? false;

  return (
    <section className="card stack">
      <div className="row" style={{ justifyContent: "space-between" }}>
        <button
          className={powerOn ? "btn btn-primary" : "btn btn-danger"}
          onClick={() => void run(() => api.power(!powerOn))}
        >
          {powerOn ? "Power: ON" : "Power: OFF"}
        </button>
        <div className="row">
          <button
            className={flipped ? "btn btn-accent" : "btn btn-ghost"}
            onClick={() => void run(() => api.flip(!flipped))}
          >
            Flip 180°
          </button>
          <button className="btn btn-ghost" onClick={() => void run(() => api.syncTime())}>
            Sync Time
          </button>
        </div>
      </div>

      <div className="field">
        <label htmlFor="brightness-slider">
          <span>Brightness</span>
          <strong>{brightness}%</strong>
        </label>
        <input
          id="brightness-slider"
          type="range"
          min={5}
          max={100}
          value={brightness}
          onChange={(e) => setBrightness(Number(e.target.value))}
          onMouseUp={() => void run(() => api.brightness(brightness))}
          onTouchEnd={() => void run(() => api.brightness(brightness))}
          onKeyUp={() => void run(() => api.brightness(brightness))}
        />
      </div>
    </section>
  );
}
