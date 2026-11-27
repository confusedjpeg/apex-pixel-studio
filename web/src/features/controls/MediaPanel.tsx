import { useRef, useState } from "react";
import { api, type DisplayStatus } from "../../lib/api";

const PRESET_COLORS = ["#ffb000", "#ff4f5e", "#36e27b", "#52a8ff", "#c084fc", "#ffffff", "#000000"];

interface Props {
  onStatus: (s: DisplayStatus) => void;
  onError: (msg: string | null) => void;
}

export function MediaPanel({ onStatus, onError }: Props) {
  const [resize, setResize] = useState<"fit" | "fill" | "stretch">("fit");
  const [pixelArt, setPixelArt] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [fileName, setFileName] = useState<string | null>(null);
  const [solidColor, setSolidColor] = useState("#ffb000");
  const fileRef = useRef<HTMLInputElement | null>(null);

  const uploadFile = async (file: File) => {
    setUploading(true);
    setFileName(file.name);
    onError(null);
    try {
      onStatus(await api.image(file, resize, pixelArt));
    } catch (e) {
      onError(e instanceof Error ? e.message : "Image upload failed");
    } finally {
      setUploading(false);
    }
  };

  const applyColor = async (hex: string) => {
    setSolidColor(hex);
    onError(null);
    try {
      onStatus(await api.color(hex));
    } catch (e) {
      onError(e instanceof Error ? e.message : "Color update failed");
    }
  };

  return (
    <div className="stack">
      <div className="stack">
        <h3 className="card-title">Upload Image (32×32)</h3>
        <div className="row">
          <select
            className="select"
            value={resize}
            onChange={(e) => setResize(e.target.value as "fit" | "fill" | "stretch")}
          >
            <option value="fit">Fit (letterbox)</option>
            <option value="fill">Fill (center crop)</option>
            <option value="stretch">Stretch</option>
          </select>
          <label className="row" style={{ cursor: "pointer" }}>
            <input type="checkbox" checked={pixelArt} onChange={(e) => setPixelArt(e.target.checked)} />
            <span>Pixel Art (nearest)</span>
          </label>
        </div>

        <div
          className="dropzone"
          onClick={() => fileRef.current?.click()}
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            const f = e.dataTransfer.files[0];
            if (f) void uploadFile(f);
          }}
        >
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            style={{ display: "none" }}
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void uploadFile(f);
            }}
          />
          <div>{uploading ? "Uploading to panel…" : "Drop an image here or click to browse"}</div>
          <div className="card-sub">{fileName ? `Last file: ${fileName}` : "PNG, JPG, WebP, GIF (first frame)"}</div>
        </div>
      </div>

      <hr style={{ border: 0, borderTop: "1px solid var(--border)", margin: "6px 0" }} />

      <div className="stack">
        <h3 className="card-title">Fullscreen Color</h3>
        <div className="row">
          <input type="color" value={solidColor} onChange={(e) => setSolidColor(e.target.value)} />
          <button className="btn btn-primary" onClick={() => void applyColor(solidColor)}>
            Fill Screen
          </button>
        </div>
        <div className="swatches">
          {PRESET_COLORS.map((hex) => (
            <button
              key={hex}
              type="button"
              className="swatch"
              style={{ background: hex }}
              title={hex}
              onClick={() => void applyColor(hex)}
            />
          ))}
        </div>
      </div>
    </div>
  );
}
