import { describe, expect, it } from "vitest";
import { FRAME_BYTES, createBlankFrame } from "../../lib/frame";
import {
  VisualizerRenderer,
  extractBands,
  generateDemoSpectrum,
  type VizStyle,
  type VizTheme,
} from "./visualizerEngine";

describe("visualizerEngine", () => {
  it("extracts normalized frequency bands scaled by gain", () => {
    const raw = new Uint8Array(128).fill(128);
    const lowGain = extractBands(raw, 32, 0.5);
    const highGain = extractBands(raw, 32, 2.5);
    expect(lowGain.length).toBe(32);
    expect(lowGain[0]).toBeCloseTo(0.25, 1);
    expect(highGain[0]).toBe(1);
  });

  it("generates dynamic demo beat spectrums", () => {
    const a = generateDemoSpectrum(0.05, 32);
    const b = generateDemoSpectrum(0.35, 32);
    expect(a.length).toBe(32);
    expect(a.every((v) => v >= 0 && v <= 1)).toBe(true);
    expect(a).not.toEqual(b);
  });

  it("renders all 4 visualizer styles and themes into 3072-byte frames within 5 unique colors", () => {
    const renderer = new VisualizerRenderer();
    const frame = createBlankFrame();
    const bands = generateDemoSpectrum(0.1, 32);
    const styles: VizStyle[] = ["bars", "mirror", "pulse", "matrix"];
    const themes: VizTheme[] = ["amber", "cyber", "emerald", "fire"];

    for (const style of styles) {
      for (const theme of themes) {
        const levels = renderer.render(frame, bands, { style, theme, dt: 0.016, time: 0.5 });
        expect(frame.length).toBe(FRAME_BYTES);
        expect(frame.some((v) => v > 15)).toBe(true);
        expect(levels.bass).toBeGreaterThanOrEqual(0);

        const colors = new Set<string>();
        for (let i = 0; i < frame.length; i += 3) {
          colors.add(`${frame[i]},${frame[i + 1]},${frame[i + 2]}`);
        }
        expect(colors.size).toBeLessThanOrEqual(5);
      }
    }
  });

  it("keeps consecutive frames at 15 FPS within BLE delta budget (<=180 changed px)", () => {
    const styles: VizStyle[] = ["bars", "mirror", "pulse", "matrix"];
    const dt = 1 / 15;
    for (const style of styles) {
      const renderer = new VisualizerRenderer();
      const prev = createBlankFrame();
      const curr = createBlankFrame();
      let fallbacks = 0;
      const totalTransitions = 30;

      renderer.render(prev, generateDemoSpectrum(0, 32), { style, theme: "amber", dt, time: 0 });
      for (let step = 1; step <= totalTransitions; step++) {
        const t = step * dt;
        renderer.render(curr, generateDemoSpectrum(t, 32), { style, theme: "amber", dt, time: t });
        let changed = 0;
        for (let p = 0; p < FRAME_BYTES; p += 3) {
          if (prev[p] !== curr[p] || prev[p + 1] !== curr[p + 1] || prev[p + 2] !== curr[p + 2]) {
            changed++;
          }
        }
        if (changed > 180) fallbacks++;
        prev.set(curr);
      }
      expect(fallbacks / totalTransitions).toBeLessThanOrEqual(0.1);
    }
  });
});
