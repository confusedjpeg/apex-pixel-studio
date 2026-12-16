import { HEIGHT, WIDTH, setPixel, type RGB } from "../../lib/frame";
import { clearFrame } from "../arcade/pixelDraw";

export type VizStyle = "bars" | "mirror" | "pulse" | "matrix";
export type VizTheme = "amber" | "cyber" | "emerald" | "fire";

export interface AudioLevels {
  bass: number;
  mid: number;
  treble: number;
}

const BG_COLOR: RGB = [4, 5, 9];
const PEAK_COLOR: RGB = [240, 245, 255];

/**
 * Discrete 3-zone LED palettes (low, mid, peak-hot).
 * Keeping every frame within <= 5 total RGB colors ensures the backend BLE
 * delta encoder always uses fast graffiti patches instead of falling back to
 * slow 3 KB full-frame DIY uploads.
 */
const THEME_PALETTES: Record<VizTheme, readonly [RGB, RGB, RGB]> = {
  amber: [
    [255, 110, 10],
    [255, 185, 0],
    [255, 240, 130],
  ],
  cyber: [
    [0, 205, 255],
    [135, 90, 255],
    [255, 55, 175],
  ],
  emerald: [
    [16, 150, 95],
    [54, 235, 140],
    [215, 255, 200],
  ],
  fire: [
    [255, 35, 10],
    [255, 135, 10],
    [255, 240, 115],
  ],
};

function zoneColor(theme: VizTheme, norm: number): RGB {
  const palette = THEME_PALETTES[theme];
  if (norm < 0.45) return palette[0];
  if (norm < 0.78) return palette[1];
  return palette[2];
}

/** Logarithmically groups Web Audio Analyser frequency bytes into `numBands` normalized values (0..1). */
export function extractBands(freqBytes: Uint8Array, numBands: number, gain = 1.2): number[] {
  const out = new Array<number>(numBands).fill(0);
  const len = freqBytes.length;
  if (len === 0 || numBands <= 0) return out;

  const usable = Math.max(8, Math.floor(len * 0.72));
  for (let b = 0; b < numBands; b++) {
    const t0 = b / numBands;
    const t1 = (b + 1) / numBands;
    // Slight log curve so sub-bass doesn't swallow all bins
    const start = Math.floor(Math.pow(t0, 1.45) * usable);
    const end = Math.max(start + 1, Math.floor(Math.pow(t1, 1.45) * usable));
    let sum = 0;
    let count = 0;
    for (let i = start; i < Math.min(usable, end); i++) {
      sum += freqBytes[i];
      count++;
    }
    const norm = count > 0 ? sum / count / 255 : 0;
    out[b] = Math.max(0, Math.min(1, norm * gain));
  }
  return out;
}

/** Synthesizes a lively 124 BPM rhythmic beat spectrum when testing without mic/system audio. */
export function generateDemoSpectrum(tSec: number, numBands = 32): number[] {
  const out = new Array<number>(numBands);
  const beatPhase = (tSec * (124 / 60)) % 1;
  const kick = Math.exp(-beatPhase * 5.2);
  const snarePhase = (tSec * (124 / 60) + 0.5) % 1;
  const snare = Math.exp(-snarePhase * 7.5) * 0.7;

  for (let i = 0; i < numBands; i++) {
    const pos = i / Math.max(1, numBands - 1);
    const bassWeight = Math.exp(-pos * 4.5);
    const midWeight = Math.exp(-Math.pow((pos - 0.45) * 3.2, 2));
    const wave = 0.5 + 0.5 * Math.sin(tSec * 4.2 + i * 0.45);
    const sparkle = 0.5 + 0.5 * Math.sin(tSec * 11.0 - i * 0.9);
    const val =
      kick * 0.95 * bassWeight +
      snare * 0.75 * midWeight +
      wave * 0.35 * (1 - pos * 0.4) +
      sparkle * 0.25 * pos;
    out[i] = Math.max(0, Math.min(1, val));
  }
  return out;
}

export class VisualizerRenderer {
  private smoothed = new Float32Array(WIDTH);
  private peaks = new Float32Array(WIDTH);

  reset(): void {
    this.smoothed.fill(0);
    this.peaks.fill(0);
  }

  render(
    frame: Uint8Array,
    bands32: number[],
    opts: { style: VizStyle; theme: VizTheme; dt: number; time: number },
  ): AudioLevels {
    clearFrame(frame, BG_COLOR);

    const attackBlend = 1 - Math.exp(-opts.dt * 18);
    const envDecay = opts.dt * 2.2;
    const peakDecay = opts.dt * 1.35;

    for (let i = 0; i < WIDTH; i++) {
      const raw = Math.max(0, Math.min(1, bands32[i] ?? 0));
      if (raw >= this.smoothed[i]) {
        this.smoothed[i] = this.smoothed[i] + (raw - this.smoothed[i]) * attackBlend;
      } else {
        this.smoothed[i] = Math.max(raw, this.smoothed[i] - envDecay);
      }

      const val = this.smoothed[i];
      if (val >= this.peaks[i]) {
        this.peaks[i] = val;
      } else {
        this.peaks[i] = Math.max(val, this.peaks[i] - peakDecay);
      }
    }

    const avg = (from: number, to: number) => {
      let s = 0;
      for (let i = from; i < to; i++) s += this.smoothed[i];
      return s / Math.max(1, to - from);
    };
    const bass = avg(0, 6);
    const mid = avg(6, 18);
    const treble = avg(18, 32);

    if (opts.style === "bars") {
      // 16 bars (x = 0, 2, ..., 30) with discrete 3-zone color + falling peak cap
      for (let b = 0; b < 16; b++) {
        const val = (this.smoothed[b * 2] + this.smoothed[b * 2 + 1]) * 0.5;
        const peakVal = (this.peaks[b * 2] + this.peaks[b * 2 + 1]) * 0.5;
        const h = Math.round(val * (HEIGHT - 2));
        const x = b * 2;
        for (let dy = 0; dy < h; dy++) {
          setPixel(frame, x, HEIGHT - 1 - dy, zoneColor(opts.theme, dy / HEIGHT));
        }
        const py = Math.max(0, HEIGHT - 1 - Math.round(peakVal * (HEIGHT - 2)));
        if (peakVal > 0.04) {
          setPixel(frame, x, py, PEAK_COLOR);
        }
      }
    } else if (opts.style === "mirror") {
      // 16 symmetric bars radiating from horizontal centerline y = 15..16
      for (let b = 0; b < 16; b++) {
        const val = (this.smoothed[b * 2] + this.smoothed[b * 2 + 1]) * 0.5;
        const halfH = Math.round(val * 15);
        const x = b * 2;
        for (let d = 0; d <= halfH; d++) {
          const col = zoneColor(opts.theme, d / 15);
          setPixel(frame, x, 15 - d, col);
          setPixel(frame, x, 16 + d, col);
        }
      }
    } else if (opts.style === "pulse") {
      // Discrete concentric rings + core (<= 5 total colors for compact BLE delta diffs)
      const cx = 15.5;
      const cy = 15.5;
      const palette = THEME_PALETTES[opts.theme];
      const rOuter = Math.round((4.5 + bass * 9.5) * 2) / 2;
      const rMid = Math.round((2.5 + mid * 5.5) * 2) / 2;
      const rCore = 1.2 + treble * 2.0;

      for (let y = 0; y < HEIGHT; y++) {
        for (let x = 0; x < WIDTH; x++) {
          const dist = Math.hypot(x - cx, y - cy);
          if (Math.abs(dist - rOuter) <= 0.52) {
            setPixel(frame, x, y, palette[0]);
          } else if (Math.abs(dist - rMid) <= 0.52) {
            setPixel(frame, x, y, palette[1]);
          } else if (dist <= rCore) {
            setPixel(frame, x, y, palette[2]);
          }
        }
      }

      if (treble > 0.25) {
        const count = Math.min(4, Math.floor(treble * 6));
        for (let k = 0; k < count; k++) {
          const ang = opts.time * 2.2 + (k * Math.PI * 2) / count;
          const sx = Math.round(cx + Math.cos(ang) * 14);
          const sy = Math.round(cy + Math.sin(ang) * 14);
          setPixel(frame, sx, sy, PEAK_COLOR);
        }
      }
    } else {
      // "matrix" — 32-band equalizer quantized to 2px vertical steps with peak dots
      for (let x = 0; x < WIDTH; x++) {
        const h = Math.min(HEIGHT - 2, Math.round(this.smoothed[x] * 15) * 2);
        for (let dy = 0; dy < h; dy++) {
          setPixel(frame, x, HEIGHT - 1 - dy, zoneColor(opts.theme, dy / HEIGHT));
        }
        const py = Math.max(0, HEIGHT - 1 - Math.round(this.peaks[x] * 15) * 2);
        if (this.peaks[x] > 0.04) {
          setPixel(frame, x, py, PEAK_COLOR);
        }
      }
    }

    return { bass, mid, treble };
  }
}
