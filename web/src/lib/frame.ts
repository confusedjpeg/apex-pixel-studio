export const WIDTH = 32;
export const HEIGHT = 32;
export const FRAME_BYTES = WIDTH * HEIGHT * 3;

export type RGB = [number, number, number];

export function createBlankFrame(color: RGB = [0, 0, 0]): Uint8Array {
  const buf = new Uint8Array(FRAME_BYTES);
  const [r, g, b] = color;
  if (r === 0 && g === 0 && b === 0) return buf;
  for (let i = 0; i < FRAME_BYTES; i += 3) {
    buf[i] = r;
    buf[i + 1] = g;
    buf[i + 2] = b;
  }
  return buf;
}

export function setPixel(frame: Uint8Array, x: number, y: number, rgb: RGB): void {
  if (x < 0 || x >= WIDTH || y < 0 || y >= HEIGHT) return;
  const i = (y * WIDTH + x) * 3;
  frame[i] = rgb[0];
  frame[i + 1] = rgb[1];
  frame[i + 2] = rgb[2];
}

export function getPixel(frame: Uint8Array, x: number, y: number): RGB {
  const i = (y * WIDTH + x) * 3;
  return [frame[i] ?? 0, frame[i + 1] ?? 0, frame[i + 2] ?? 0];
}

export function hexToRgb(hex: string): RGB {
  const clean = hex.replace(/^#/, "");
  return [
    parseInt(clean.slice(0, 2), 16) || 0,
    parseInt(clean.slice(2, 4), 16) || 0,
    parseInt(clean.slice(4, 6), 16) || 0,
  ];
}

/** Animated diagonal plasma wave — used to test real-time WebSocket -> BLE streaming. */
export function renderPlasmaFrame(t: number): Uint8Array {
  const frame = new Uint8Array(FRAME_BYTES);
  for (let y = 0; y < HEIGHT; y++) {
    for (let x = 0; x < WIDTH; x++) {
      const v =
        Math.sin(x * 0.28 + t * 2.2) +
        Math.sin(y * 0.28 - t * 1.7) +
        Math.sin((x + y) * 0.2 + t * 1.4);
      const r = Math.round((Math.sin(v * 1.4) * 0.5 + 0.5) * 255);
      const g = Math.round((Math.sin(v * 1.4 + 2.1) * 0.5 + 0.5) * 255);
      const b = Math.round((Math.sin(v * 1.4 + 4.2) * 0.5 + 0.5) * 255);
      setPixel(frame, x, y, [r, g, b]);
    }
  }
  return frame;
}

/** Bouncing pixel sprite — low-motion test pattern for verifying frame latency. */
export function renderBounceFrame(t: number): Uint8Array {
  const frame = createBlankFrame([4, 6, 12]);
  // subtle border
  for (let i = 0; i < WIDTH; i++) {
    setPixel(frame, i, 0, [30, 36, 52]);
    setPixel(frame, i, HEIGHT - 1, [30, 36, 52]);
    setPixel(frame, 0, i, [30, 36, 52]);
    setPixel(frame, WIDTH - 1, i, [30, 36, 52]);
  }
  const px = Math.round(14 + Math.sin(t * 2.4) * 11);
  const py = Math.round(14 + Math.cos(t * 3.1) * 11);
  for (let dy = 0; dy < 4; dy++) {
    for (let dx = 0; dx < 4; dx++) {
      setPixel(frame, px + dx, py + dy, [255, 176, 0]);
    }
  }
  return frame;
}
