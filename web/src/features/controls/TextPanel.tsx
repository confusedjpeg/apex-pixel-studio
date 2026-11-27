import { useState } from "react";
import { api, type DisplayStatus } from "../../lib/api";

const TEXT_MODES = [
  "0 · Replace",
  "1 · Marquee (Left)",
  "2 · Reverse Marquee",
  "3 · Rising",
  "4 · Lowering",
  "5 · Blinking",
  "6 · Fading",
  "7 · Tetris",
  "8 · Filling",
];

const COLOR_MODES = [
  "0 · Pure White",
  "1 · Custom RGB",
  "2 · Rainbow 1",
  "3 · Rainbow 2",
  "4 · Rainbow 3",
  "5 · Rainbow 4",
];

interface Props {
  onStatus: (s: DisplayStatus) => void;
  onError: (msg: string | null) => void;
}

export function TextPanel({ onStatus, onError }: Props) {
  const [text, setText] = useState("APEX 32x32");
  const [mode, setMode] = useState(1);
  const [speed, setSpeed] = useState(80);
  const [colorMode, setColorMode] = useState(1);
  const [color, setColor] = useState("#ffb000");
  const [useBg, setUseBg] = useState(false);
  const [bgColor, setBgColor] = useState("#080c18");
  const [fontSize, setFontSize] = useState(16);
  const [busy, setBusy] = useState(false);

  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!text.trim()) return;
    setBusy(true);
    onError(null);
    try {
      onStatus(
        await api.text({
          text,
          mode,
          speed,
          color_mode: colorMode,
          color,
          background: useBg ? bgColor : null,
          font_size: fontSize,
        }),
      );
    } catch (err) {
      onError(err instanceof Error ? err.message : "Failed to send text");
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="stack" onSubmit={(e) => void send(e)}>
      <div className="field">
        <label htmlFor="text-msg">
          <span>Message</span>
          <span>{text.length}/120</span>
        </label>
        <input
          id="text-msg"
          className="input"
          maxLength={120}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Type message to scroll…"
        />
      </div>

      <div className="grid-2">
        <div className="field">
          <label htmlFor="text-mode">Animation</label>
          <select id="text-mode" className="select" value={mode} onChange={(e) => setMode(Number(e.target.value))}>
            {TEXT_MODES.map((m, i) => (
              <option key={m} value={i}>
                {m}
              </option>
            ))}
          </select>
        </div>

        <div className="field">
          <label htmlFor="text-color-mode">Color Style</label>
          <select
            id="text-color-mode"
            className="select"
            value={colorMode}
            onChange={(e) => setColorMode(Number(e.target.value))}
          >
            {COLOR_MODES.map((m, i) => (
              <option key={m} value={i}>
                {m}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="grid-2">
        <div className="field">
          <label htmlFor="text-speed">
            <span>Speed</span>
            <strong>{speed}</strong>
          </label>
          <input
            id="text-speed"
            type="range"
            min={1}
            max={100}
            value={speed}
            onChange={(e) => setSpeed(Number(e.target.value))}
          />
        </div>

        <div className="field">
          <label htmlFor="text-size">
            <span>Font Size</span>
            <strong>{fontSize}px</strong>
          </label>
          <input
            id="text-size"
            type="range"
            min={8}
            max={32}
            value={fontSize}
            onChange={(e) => setFontSize(Number(e.target.value))}
          />
        </div>
      </div>

      <div className="row" style={{ gap: 16 }}>
        <div className="row">
          <span style={{ color: "var(--muted)", fontSize: 11 }}>Text</span>
          <input type="color" value={color} onChange={(e) => setColor(e.target.value)} />
        </div>
        <label className="row" style={{ cursor: "pointer" }}>
          <input type="checkbox" checked={useBg} onChange={(e) => setUseBg(e.target.checked)} />
          <span style={{ fontSize: 11, color: "var(--muted)" }}>Background</span>
        </label>
        {useBg && <input type="color" value={bgColor} onChange={(e) => setBgColor(e.target.value)} />}
      </div>

      <div className="row">
        <button className="btn btn-primary" type="submit" disabled={busy || !text.trim()}>
          {busy ? "Sending…" : "Send Scrolling Text"}
        </button>
      </div>
    </form>
  );
}
