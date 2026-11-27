import { useState } from "react";
import { api, type DisplayStatus } from "../../lib/api";

const CLOCK_STYLES = [
  "0 · RGB Swipe Outline",
  "1 · Christmas Tree",
  "2 · Checkers",
  "3 · Solid Color",
  "4 · Hourglass",
  "5 · Alarm Clock",
  "6 · Outlines",
  "7 · RGB Corners",
];

const SWATCHES = ["#ffffff", "#ffb000", "#36e27b", "#52a8ff", "#ff4f5e", "#c084fc"];

interface Props {
  onStatus: (s: DisplayStatus) => void;
  onError: (msg: string | null) => void;
}

export function ClockPanel({ onStatus, onError }: Props) {
  const [style, setStyle] = useState(0);
  const [showDate, setShowDate] = useState(true);
  const [hour24, setHour24] = useState(true);
  const [color, setColor] = useState("#ffb000");
  const [busy, setBusy] = useState(false);

  const apply = async (override?: Partial<{ style: number; showDate: boolean; hour24: boolean; color: string }>) => {
    setBusy(true);
    onError(null);
    try {
      const next = {
        style: override?.style ?? style,
        show_date: override?.showDate ?? showDate,
        hour24: override?.hour24 ?? hour24,
        color: override?.color ?? color,
      };
      onStatus(await api.clock(next));
    } catch (e) {
      onError(e instanceof Error ? e.message : "Failed to set clock");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="stack">
      <div className="field">
        <label htmlFor="clock-style">Clock Style</label>
        <select
          id="clock-style"
          className="select"
          value={style}
          onChange={(e) => setStyle(Number(e.target.value))}
        >
          {CLOCK_STYLES.map((label, idx) => (
            <option key={label} value={idx}>
              {label}
            </option>
          ))}
        </select>
      </div>

      <div className="row">
        <label className="row" style={{ cursor: "pointer" }}>
          <input type="checkbox" checked={showDate} onChange={(e) => setShowDate(e.target.checked)} />
          <span>Show Date</span>
        </label>
        <label className="row" style={{ cursor: "pointer", marginLeft: 12 }}>
          <input type="checkbox" checked={hour24} onChange={(e) => setHour24(e.target.checked)} />
          <span>24-Hour Format</span>
        </label>
      </div>

      <div className="field">
        <label>Accent Color</label>
        <div className="row">
          <input type="color" value={color} onChange={(e) => setColor(e.target.value)} />
          <div className="swatches">
            {SWATCHES.map((hex) => (
              <button
                key={hex}
                type="button"
                className="swatch"
                style={{ background: hex }}
                title={hex}
                onClick={() => setColor(hex)}
              />
            ))}
          </div>
        </div>
      </div>

      <div className="row">
        <button className="btn btn-primary" disabled={busy} onClick={() => void apply()}>
          {busy ? "Sending…" : "Apply Clock"}
        </button>
      </div>
    </div>
  );
}
