import { HEIGHT, WIDTH, setPixel, type RGB } from "../../lib/frame";
import { clearFrame } from "../arcade/pixelDraw";

export type VizStyle = "bars" | "mirror" | "pulse" | "matrix";
export type VizTheme = "amber" | "cyber" | "emerald" | "fire";

export interface AudioLevels {
  bass: number;
  mid: number;
  treble: number;
}

function lerp(a: number, b: number, t: number): number {
  return Math.round(a + (b - a) * t);
}

function themeColor(theme: VizTheme, t: number): RGB {
  const c = Math.max(0, Math.min(1, t));
  if (theme === "cyber") {
    return c < 0.5
      ? [lerp(0, 140, c * 2), lerp(210, 90, c * 2), 255]
      : [lerp(140, 255, (c - 0.5) * 2), lerp(90, 50, (c - 0.5) * 2), lerp(255, 165, (c - 0.5) * 2)];
  }
  if (theme === "emerald") {
    return c < 0.6
      ? [lerp(10, 54, c / 0.6), lerp(140, 235, c / 0.6), lerp(90, 140, c / 0.6)]
      : [lerp(54, 240, (c - 0.6) / 0.4), 255, lerp(140, 210, (c - 0.6) / 0.4)];
  }
  if (theme === "fire") {
    return c < 0.55
      ? [255, lerp(25, 130, c / 0.55), 10]
      : [255, lerp(130, 245, (c - 0.55) / 0.45), lerp(10, 130, (c - 0.55) / 0.45)];
  }
  // amber
  return c < 0.6
    ? [lerp(255, 255, c), lerp(100, 185, c / 0.6), lerp(10, 0, c / 0.6)]
    : [255, lerp(185, 245, (c - 0.6) / 0.4), lerp(0, 140, (c - 0.6) / 0.4)];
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
  private peaks = new Float32Array(WIDTH);

  reset(): void {
    this.peaks.fill(0);
  }

  render(
    frame: Uint8Array,
    bands32: number[],
    opts: { style: VizStyle; theme: VizTheme; dt: number; time: number },
  ): AudioLevels {
    clearFrame(frame, [4, 5, 9]);

    const safeBands = new Array<number>(WIDTH);
    for (let i = 0; i < WIDTH; i++) {
      safeBands[i] = Math.max(0, Math.min(1, bands32[i] ?? 0));
    }

    const avg = (from: number, to: number) => {
      let s = 0;
      for (let i = from; i < to; i++) s += safeBands[i];
      return s / Math.max(1, to - from);
    };
    const bass = avg(0, 6);
    const mid = avg(6, 18);
    const treble = avg(18, 32);

    const decay = opts.dt * 1.45;
    for (let i = 0; i < WIDTH; i++) {
      if (safeBands[i] >= this.peaks[i]) {
        this.peaks[i] = safeBands[i];
      } else {
        this.peaks[i] = Math.max(safeBands[i], this.peaks[i] - decay);
      }
    }

    if (opts.style === "bars") {
      // 16 bars, 1px lit + 1px gap (x = 0,2,4..30) with falling peak cap
      for (let b = 0; b < 16; b++) {
        const val = (safeBands[b * 2] + safeBands[b * 2 + 1]) * 0.5;
        const peakVal = (this.peaks[b * 2] + this.peaks[b * 2 + 1]) * 0.5;
        const h = Math.round(val * (HEIGHT - 2));
        const x = b * 2;
        for (let dy = 0; dy < h; dy++) {
          const y = HEIGHT - 1 - dy;
          setPixel(frame, x, y, themeColor(opts.theme, dy / HEIGHT));
        }
        const py = Math.max(0, HEIGHT - 1 - Math.round(peakVal * (HEIGHT - 2)));
        if (peakVal > 0.04) {
          setPixel(frame, x, py, [240, 245, 255]);
        }
      }
    } else if (opts.style === "mirror") {
      // 32 symmetric bars radiating from horizontal centerline y = 15..16
      for (let x = 0; x < WIDTH; x++) {
        const halfH = Math.round(safeBands[x] * 15);
        for (let d = 0; d <= halfH; d++) {
          const col = themeColor(opts.theme, d / 15);
          setPixel(frame, x, 15 - d, col);
          setPixel(frame, x, 16 + d, col);
        }
      }
    } else if (opts.style === "pulse") {
      // Concentric bass-reactive rings + treble edge sparkles
      const cx = 15.5;
      const cy = 15.5;
      const maxR = 4 + bass * 13;
      for (let y = 0; y < HEIGHT; y++) {
        for (let x = 0; x < WIDTH; x++) {
          const dist = Math.hypot(x - cx, y - cy);
          if (dist <= maxR) {
            const norm = dist / Math.max(1, maxR);
            const ring = Math.abs(Math.sin((dist - opts.time * 9) * 0.75));
            const col = themeColor(opts.theme, 1 - norm);
            const scale = 0.25 + 0.75 * ring * (0.4 + bass * 0.6);
            setPixel(frame, x, y, [
              Math.round(col[0] * scale),
              Math.round(col[1] * scale),
              Math.round(col[2] * scale),
            ]);
          }
        }
      }
      if (treble > 0.25) {
        const count = Math.min(8, Math.floor(treble * 10));
        for (let k = 0; k < count; k++) {
          const ang = opts.time * 2.5 + (k * Math.PI * 2) / count;
          const sx = Math.round(cx + Math.cos(ang) * 14);
          const sy = Math.round(cy + Math.sin(ang) * 14);
          setPixel(frame, sx, sy, [245, 250, 255]);
        }
      }
    } else {
      // "matrix" — dense 32-band fine spectrum with peak dots
      for (let x = 0; x < WIDTH; x++) {
        const h = Math.round(safeBands[x] * (HEIGHT - 2));
        for (let dy = 0; dy < h; dy++) {
          setPixel(frame, x, HEIGHT - 1 - dy, themeColor(opts.theme, dy / HEIGHT));
        }
        const py = Math.max(0, HEIGHT - 1 - Math.round(this.peaks[x] * (HEIGHT - 2)));
        if (this.peaks[x] > 0.04) {
          setPixel(frame, x, py, [235, 240, 255]);
        }
      }
    }

    return { bass, mid, treble };
  }
}
