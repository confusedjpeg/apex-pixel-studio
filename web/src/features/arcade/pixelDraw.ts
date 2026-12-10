import { HEIGHT, WIDTH, setPixel, type RGB } from "../../lib/frame";

export type GameId = "tetris" | "snake" | "pong" | "breakout" | "shooter" | "doom";

export interface GameHud {
  score: number;
  label1: string;
  value1: string;
  label2: string;
  value2: string;
  gameOver: boolean;
}

export interface ArcadeGame {
  id: GameId;
  title: string;
  subtitle: string;
  controls: string;
  reset(): void;
  onKeyDown(code: string): void;
  step(dt: number, heldKeys: ReadonlySet<string>): void;
  render(frame: Uint8Array): void;
  hud(): GameHud;
}

const FONT_3X5: Record<string, string[]> = {
  "0": ["###", "#.#", "#.#", "#.#", "###"],
  "1": [".#.", "##.", ".#.", ".#.", "###"],
  "2": ["###", "..#", "###", "#..", "###"],
  "3": ["###", "..#", "###", "..#", "###"],
  "4": ["#.#", "#.#", "###", "..#", "..#"],
  "5": ["###", "#..", "###", "..#", "###"],
  "6": ["###", "#..", "###", "#.#", "###"],
  "7": ["###", "..#", "..#", ".#.", ".#."],
  "8": ["###", "#.#", "###", "#.#", "###"],
  "9": ["###", "#.#", "###", "..#", "###"],
  "G": ["###", "#..", "#.#", "#.#", "###"],
  "O": ["###", "#.#", "#.#", "#.#", "###"],
  "W": ["#.#", "#.#", "###", "###", "#.#"],
  "I": ["###", ".#.", ".#.", ".#.", "###"],
  "N": ["###", "#.#", "#.#", "#.#", "#.#"],
  "!": [".#.", ".#.", ".#.", "...", ".#."],
  "-": ["...", "...", "###", "...", "..."],
};

export function fillRect(frame: Uint8Array, x: number, y: number, w: number, h: number, rgb: RGB): void {
  for (let dy = 0; dy < h; dy++) {
    for (let dx = 0; dx < w; dx++) {
      setPixel(frame, x + dx, y + dy, rgb);
    }
  }
}

export function drawRectOutline(frame: Uint8Array, x: number, y: number, w: number, h: number, rgb: RGB): void {
  for (let dx = 0; dx < w; dx++) {
    setPixel(frame, x + dx, y, rgb);
    setPixel(frame, x + dx, y + h - 1, rgb);
  }
  for (let dy = 0; dy < h; dy++) {
    setPixel(frame, x, y + dy, rgb);
    setPixel(frame, x + w - 1, y + dy, rgb);
  }
}

export function drawMiniText(frame: Uint8Array, text: string, x: number, y: number, rgb: RGB): void {
  let cx = x;
  for (const ch of text.toUpperCase()) {
    const glyph = FONT_3X5[ch];
    if (glyph) {
      for (let row = 0; row < glyph.length; row++) {
        for (let col = 0; col < glyph[row].length; col++) {
          if (glyph[row][col] === "#") {
            setPixel(frame, cx + col, y + row, rgb);
          }
        }
      }
      cx += 4;
    } else {
      cx += 3;
    }
  }
}

export function clearFrame(frame: Uint8Array, rgb: RGB = [0, 0, 0]): void {
  for (let y = 0; y < HEIGHT; y++) {
    for (let x = 0; x < WIDTH; x++) {
      setPixel(frame, x, y, rgb);
    }
  }
}
