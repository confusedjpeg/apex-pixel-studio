import { describe, expect, it } from "vitest";
import {
  FRAME_BYTES,
  base64ToFrame,
  createBlankFrame,
  floodFill,
  frameToBase64,
  getPixel,
  hexToRgb,
  renderBounceFrame,
  renderPlasmaFrame,
  rgbToHex,
  setPixel,
} from "./frame";

describe("frame utilities", () => {
  it("creates a 3072-byte blank frame", () => {
    const f = createBlankFrame([10, 20, 30]);
    expect(f.length).toBe(FRAME_BYTES);
    expect(getPixel(f, 0, 0)).toEqual([10, 20, 30]);
    expect(getPixel(f, 31, 31)).toEqual([10, 20, 30]);
  });

  it("sets and reads pixels safely", () => {
    const f = createBlankFrame();
    setPixel(f, 5, 10, [255, 128, 0]);
    setPixel(f, -1, 0, [1, 2, 3]);
    setPixel(f, 32, 32, [1, 2, 3]);
    expect(getPixel(f, 5, 10)).toEqual([255, 128, 0]);
    expect(getPixel(f, 0, 0)).toEqual([0, 0, 0]);
  });

  it("parses hex colors", () => {
    expect(hexToRgb("#ffb000")).toEqual([255, 176, 0]);
    expect(hexToRgb("00ff88")).toEqual([0, 255, 136]);
  });

  it("renders valid 3072-byte test patterns", () => {
    const plasma = renderPlasmaFrame(1.2);
    const bounce = renderBounceFrame(0.5);
    expect(plasma.length).toBe(FRAME_BYTES);
    expect(bounce.length).toBe(FRAME_BYTES);
    expect(plasma.some((v) => v > 0)).toBe(true);
    expect(bounce.some((v) => v === 255)).toBe(true);
  });

  it("flood-fills bounded regions and round-trips base64", () => {
    const f = createBlankFrame();
    for (let x = 0; x < 32; x++) setPixel(f, x, 5, [255, 255, 255]);
    const filled = floodFill(f, 0, 0, [255, 176, 0]);
    expect(getPixel(filled, 10, 2)).toEqual([255, 176, 0]);
    expect(getPixel(filled, 10, 10)).toEqual([0, 0, 0]);
    expect(rgbToHex([255, 176, 0])).toBe("#ffb000");
    expect(base64ToFrame(frameToBase64(filled))).toEqual(filled);
  });
});
