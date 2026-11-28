import { useEffect, useRef, useState } from "react";
import { api, type DisplayStatus, type MediaPreviewResult, type MediaTuning } from "../../lib/api";

const PRESET_COLORS = ["#ffb000", "#ff4f5e", "#36e27b", "#52a8ff", "#c084fc", "#ffffff", "#000000"];

interface Props {
  onStatus: (s: DisplayStatus) => void;
  onError: (msg: string | null) => void;
  onLibraryChanged: () => void;
}

export function MediaPanel({ onStatus, onError, onLibraryChanged }: Props) {
  const [file, setFile] = useState<File | null>(null);
  const [resize, setResize] = useState<"fit" | "fill" | "stretch">("fit");
  const [pixelArt, setPixelArt] = useState(false);
  const [dither, setDither] = useState<"none" | "floyd_steinberg" | "bayer">("floyd_steinberg");
  const [gamma, setGamma] = useState(1.6);
  const [contrast, setContrast] = useState(1.1);
  const [saturation, setSaturation] = useState(1.15);
  const [colors, setColors] = useState(64);
  const [maxFrames, setMaxFrames] = useState(32);
  const [saveName, setSaveName] = useState("");

  const [preview, setPreview] = useState<MediaPreviewResult | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [solidColor, setSolidColor] = useState("#ffb000");
  const fileRef = useRef<HTMLInputElement | null>(null);

  const tuning: MediaTuning = {
    resize,
    pixelArt,
    dither,
    gamma,
    contrast,
    saturation,
    colors,
    maxFrames,
    saveName: saveName.trim() || undefined,
  };

  // Debounced live 32x32 preview whenever file or tuning sliders change
  useEffect(() => {
    if (!file) {
      setPreview(null);
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      setPreviewing(true);
      try {
        const res = await api.mediaPreview(file, tuning);
        if (!cancelled) setPreview(res);
      } catch (e) {
        if (!cancelled) onError(e instanceof Error ? e.message : "Preview failed");
      } finally {
        if (!cancelled) setPreviewing(false);
      }
    }, 180);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [file, resize, pixelArt, dither, gamma, contrast, saturation, colors, maxFrames]);

  const selectFile = (f: File) => {
    setFile(f);
    setSaveName(f.name.replace(/\.[^.]+$/, ""));
    onError(null);
  };

  const pushToPanel = async (save: boolean) => {
    if (!file) return;
    setUploading(true);
    onError(null);
    try {
      const next = await api.image(file, {
        ...tuning,
        saveName: save ? saveName.trim() || file.name.replace(/\.[^.]+$/, "") : undefined,
      });
      onStatus(next);
      if (save) onLibraryChanged();
    } catch (e) {
      onError(e instanceof Error ? e.message : "Upload failed");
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
        <div className="row" style={{ justifyContent: "space-between" }}>
          <h3 className="card-title">LED Image &amp; GIF Lab</h3>
          <button
            className="btn btn-ghost"
            style={{ padding: "4px 9px", fontSize: 11 }}
            onClick={() => {
              setGamma(1.6);
              setContrast(1.1);
              setSaturation(1.15);
              setDither("floyd_steinberg");
              setColors(64);
              setPixelArt(false);
            }}
          >
            Reset LED Preset
          </button>
        </div>

        <div
          className="dropzone"
          onClick={() => fileRef.current?.click()}
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            const f = e.dataTransfer.files[0];
            if (f) selectFile(f);
          }}
        >
          <input
            ref={fileRef}
            type="file"
            accept="image/*,.gif"
            style={{ display: "none" }}
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) selectFile(f);
            }}
          />
          <div>{file ? `Selected: ${file.name}` : "Drop an image or animated GIF here (or click to browse)"}</div>
          <div className="card-sub">PNG, JPG, WebP, or Animated GIF — tuned live for 32×32 LEDs</div>
        </div>

        {file && (
          <div className="media-preview-row">
            <div className="media-preview-box">
              {preview ? (
                <img
                  src={`data:${preview.mime};base64,${preview.preview_b64}`}
                  alt="32x32 LED preview"
                  className="media-preview-img"
                />
              ) : (
                <div className="card-sub">{previewing ? "Processing…" : "No preview"}</div>
              )}
              {preview && (
                <div className="card-sub" style={{ marginTop: 6 }}>
                  {preview.kind === "animation" ? `GIF · ${preview.frame_count} frames` : "Static PNG"} ·{" "}
                  {(preview.size_bytes / 1024).toFixed(1)} KB
                </div>
              )}
            </div>

            <div className="stack" style={{ flex: 1 }}>
              <div className="grid-2">
                <div className="field">
                  <label>Resize</label>
                  <select
                    className="select"
                    value={resize}
                    onChange={(e) => setResize(e.target.value as "fit" | "fill" | "stretch")}
                  >
                    <option value="fit">Fit (letterbox)</option>
                    <option value="fill">Fill (crop)</option>
                    <option value="stretch">Stretch</option>
                  </select>
                </div>

                <div className="field">
                  <label>Dithering</label>
                  <select
                    className="select"
                    value={dither}
                    onChange={(e) => setDither(e.target.value as "none" | "floyd_steinberg" | "bayer")}
                  >
                    <option value="none">None</option>
                    <option value="floyd_steinberg">Floyd-Steinberg</option>
                    <option value="bayer">Ordered Bayer 4×4</option>
                  </select>
                </div>
              </div>

              <label className="row" style={{ cursor: "pointer" }}>
                <input type="checkbox" checked={pixelArt} onChange={(e) => setPixelArt(e.target.checked)} />
                <span>Pixel Art mode (nearest-neighbor, crisp edges)</span>
              </label>

              <div className="grid-2">
                <div className="field">
                  <label>
                    <span>LED Gamma</span>
                    <strong>{gamma.toFixed(1)}</strong>
                  </label>
                  <input
                    type="range"
                    min={0.5}
                    max={2.8}
                    step={0.1}
                    value={gamma}
                    onChange={(e) => setGamma(Number(e.target.value))}
                  />
                </div>

                <div className="field">
                  <label>
                    <span>Palette Colors</span>
                    <strong>{colors}</strong>
                  </label>
                  <input
                    type="range"
                    min={4}
                    max={256}
                    step={4}
                    value={colors}
                    onChange={(e) => setColors(Number(e.target.value))}
                  />
                </div>
              </div>

              <div className="grid-2">
                <div className="field">
                  <label>
                    <span>Contrast</span>
                    <strong>{contrast.toFixed(2)}×</strong>
                  </label>
                  <input
                    type="range"
                    min={0.5}
                    max={2.0}
                    step={0.05}
                    value={contrast}
                    onChange={(e) => setContrast(Number(e.target.value))}
                  />
                </div>

                <div className="field">
                  <label>
                    <span>Saturation</span>
                    <strong>{saturation.toFixed(2)}×</strong>
                  </label>
                  <input
                    type="range"
                    min={0.0}
                    max={2.0}
                    step={0.05}
                    value={saturation}
                    onChange={(e) => setSaturation(Number(e.target.value))}
                  />
                </div>
              </div>

              {preview?.kind === "animation" && (
                <div className="field">
                  <label>
                    <span>Max GIF Frames</span>
                    <strong>{maxFrames}</strong>
                  </label>
                  <input
                    type="range"
                    min={4}
                    max={60}
                    step={2}
                    value={maxFrames}
                    onChange={(e) => setMaxFrames(Number(e.target.value))}
                  />
                </div>
              )}

              <div className="row">
                <input
                  className="input"
                  value={saveName}
                  onChange={(e) => setSaveName(e.target.value)}
                  placeholder="Library name…"
                />
                <button className="btn btn-primary" disabled={uploading} onClick={() => void pushToPanel(false)}>
                  {uploading ? "Uploading…" : "Push to Panel"}
                </button>
                <button className="btn btn-accent" disabled={uploading} onClick={() => void pushToPanel(true)}>
                  Save &amp; Push
                </button>
              </div>
            </div>
          </div>
        )}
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
