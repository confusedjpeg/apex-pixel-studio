import { setPixel, type RGB } from "../../lib/frame";
import { clearFrame, drawMiniText, drawRectOutline, fillRect, type ArcadeGame, type GameHud } from "./pixelDraw";

const BOARD_W = 10;
const BOARD_H = 20;
const BOARD_X = 3;
const BOARD_Y = 9;

interface PieceDef {
  color: RGB;
  cells: [number, number][];
}

const PIECES: PieceDef[] = [
  { color: [0, 230, 255], cells: [[0, 1], [1, 1], [2, 1], [3, 1]] }, // I
  { color: [255, 220, 0], cells: [[1, 0], [2, 0], [1, 1], [2, 1]] }, // O
  { color: [192, 90, 255], cells: [[1, 0], [0, 1], [1, 1], [2, 1]] }, // T
  { color: [54, 226, 123], cells: [[1, 0], [2, 0], [0, 1], [1, 1]] }, // S
  { color: [255, 70, 90], cells: [[0, 0], [1, 0], [1, 1], [2, 1]] }, // Z
  { color: [70, 140, 255], cells: [[0, 0], [0, 1], [1, 1], [2, 1]] }, // J
  { color: [255, 145, 0], cells: [[2, 0], [0, 1], [1, 1], [2, 1]] }, // L
];

export class TetrisGame implements ArcadeGame {
  readonly id = "tetris" as const;
  readonly title = "TETRIS 32";
  readonly subtitle = "Classic 10×20 falling blocks with ghost shadow & next preview";
  readonly controls = "←/→ Move · ↑ Rotate · ↓ Soft Drop · Space Hard Drop";

  board: (RGB | null)[][] = [];
  activeIdx = 0;
  nextIdx = 1;
  cells: [number, number][] = [];
  px = 3;
  py = 0;
  score = 0;
  lines = 0;
  level = 1;
  gameOver = false;
  private dropAccum = 0;
  private rngState = 1337;
  private fixedSeed: number | undefined;
  private bag: number[] = [];

  constructor(seed?: number) {
    this.fixedSeed = seed;
    this.rngState = (seed ?? Date.now()) >>> 0;
    this.reset();
  }

  private nextRand(): number {
    this.rngState = (this.rngState * 1664525 + 1013904223) >>> 0;
    return this.rngState / 0xffffffff;
  }

  private pickPiece(): number {
    if (this.bag.length === 0) {
      this.bag = [0, 1, 2, 3, 4, 5, 6];
      for (let i = this.bag.length - 1; i > 0; i--) {
        const j = Math.floor(this.nextRand() * (i + 1));
        [this.bag[i], this.bag[j]] = [this.bag[j], this.bag[i]];
      }
    }
    return this.bag.pop()!;
  }

  reset(): void {
    this.board = Array.from({ length: BOARD_H }, () => Array<RGB | null>(BOARD_W).fill(null));
    this.score = 0;
    this.lines = 0;
    this.level = 1;
    this.gameOver = false;
    this.dropAccum = 0;
    this.bag = [];
    if (this.fixedSeed !== undefined) {
      this.rngState = this.fixedSeed >>> 0;
    }
    this.nextIdx = this.pickPiece();
    this.spawn();
  }

  private spawn(): void {
    this.activeIdx = this.nextIdx;
    this.nextIdx = this.pickPiece();
    this.cells = PIECES[this.activeIdx].cells.map(([x, y]) => [x, y]);
    this.px = 3;
    this.py = 0;
    if (this.collides(this.px, this.py, this.cells)) {
      this.gameOver = true;
    }
  }

  collides(nx: number, ny: number, testCells: [number, number][]): boolean {
    for (const [cx, cy] of testCells) {
      const bx = nx + cx;
      const by = ny + cy;
      if (bx < 0 || bx >= BOARD_W || by >= BOARD_H) return true;
      if (by >= 0 && this.board[by][bx] !== null) return true;
    }
    return false;
  }

  move(dx: number, dy: number): boolean {
    if (this.gameOver) return false;
    if (!this.collides(this.px + dx, this.py + dy, this.cells)) {
      this.px += dx;
      this.py += dy;
      return true;
    }
    return false;
  }

  rotate(): void {
    if (this.gameOver || this.activeIdx === 1) return; // O piece does not rotate
    const size = this.activeIdx === 0 ? 4 : 3;
    const rotated: [number, number][] = this.cells.map(([x, y]) => [size - 1 - y, x]);
    for (const kick of [0, -1, 1, -2, 2]) {
      if (!this.collides(this.px + kick, this.py, rotated)) {
        this.px += kick;
        this.cells = rotated;
        return;
      }
    }
  }

  hardDrop(): void {
    if (this.gameOver) return;
    let dropped = 0;
    while (this.move(0, 1)) dropped++;
    this.score += dropped * 2;
    this.lock();
  }

  lock(): void {
    const color = PIECES[this.activeIdx].color;
    for (const [cx, cy] of this.cells) {
      const bx = this.px + cx;
      const by = this.py + cy;
      if (by >= 0 && by < BOARD_H && bx >= 0 && bx < BOARD_W) {
        this.board[by][bx] = color;
      }
    }
    let cleared = 0;
    for (let y = BOARD_H - 1; y >= 0; y--) {
      if (this.board[y].every((c) => c !== null)) {
        this.board.splice(y, 1);
        this.board.unshift(Array<RGB | null>(BOARD_W).fill(null));
        cleared++;
        y++;
      }
    }
    if (cleared > 0) {
      const pts = [0, 100, 300, 500, 800][cleared] ?? 800;
      this.score += pts * this.level;
      this.lines += cleared;
      this.level = Math.floor(this.lines / 10) + 1;
    }
    this.spawn();
  }

  onKeyDown(code: string): void {
    if (this.gameOver) {
      if (code === "Space" || code === "Enter") this.reset();
      return;
    }
    if (code === "ArrowLeft" || code === "KeyA") this.move(-1, 0);
    else if (code === "ArrowRight" || code === "KeyD") this.move(1, 0);
    else if (code === "ArrowDown" || code === "KeyS") {
      if (this.move(0, 1)) this.score += 1;
    } else if (code === "ArrowUp" || code === "KeyW" || code === "KeyX") this.rotate();
    else if (code === "Space") this.hardDrop();
  }

  step(dt: number, _held: ReadonlySet<string>): void {
    if (this.gameOver) return;
    const interval = Math.max(0.12, 0.72 - (this.level - 1) * 0.06);
    this.dropAccum += dt;
    while (this.dropAccum >= interval) {
      this.dropAccum -= interval;
      if (!this.move(0, 1)) {
        this.lock();
        break;
      }
    }
  }

  render(frame: Uint8Array): void {
    clearFrame(frame, [5, 7, 12]);

    // Score bar at top
    drawMiniText(frame, String(this.score).padStart(5, "0").slice(-5), 2, 1, [255, 176, 0]);

    // Board border
    drawRectOutline(frame, BOARD_X - 1, BOARD_Y - 1, BOARD_W + 2, BOARD_H + 2, [45, 55, 78]);
    fillRect(frame, BOARD_X, BOARD_Y, BOARD_W, BOARD_H, [0, 0, 0]);

    // Locked blocks
    for (let y = 0; y < BOARD_H; y++) {
      for (let x = 0; x < BOARD_W; x++) {
        const c = this.board[y][x];
        if (c) setPixel(frame, BOARD_X + x, BOARD_Y + y, c);
      }
    }

    // Ghost landing preview
    let ghostY = this.py;
    while (!this.collides(this.px, ghostY + 1, this.cells)) ghostY++;
    const pieceColor = PIECES[this.activeIdx].color;
    const ghostColor: RGB = [
      Math.round(pieceColor[0] * 0.2),
      Math.round(pieceColor[1] * 0.2),
      Math.round(pieceColor[2] * 0.2),
    ];
    for (const [cx, cy] of this.cells) {
      if (ghostY + cy >= 0) setPixel(frame, BOARD_X + this.px + cx, BOARD_Y + ghostY + cy, ghostColor);
    }

    // Active piece
    for (const [cx, cy] of this.cells) {
      if (this.py + cy >= 0) setPixel(frame, BOARD_X + this.px + cx, BOARD_Y + this.py + cy, pieceColor);
    }

    // Next piece preview box on the right
    drawRectOutline(frame, 17, 9, 12, 9, [45, 55, 78]);
    const nextDef = PIECES[this.nextIdx];
    for (const [cx, cy] of nextDef.cells) {
      fillRect(frame, 19 + cx * 2, 11 + cy * 2, 2, 2, nextDef.color);
    }

    // Level readout on lower right
    drawMiniText(frame, String(this.level).padStart(2, "0"), 19, 21, [82, 168, 255]);

    if (this.gameOver) {
      fillRect(frame, 4, 12, 24, 9, [40, 0, 10]);
      drawRectOutline(frame, 4, 12, 24, 9, [255, 60, 80]);
      drawMiniText(frame, "GO!", 10, 14, [255, 90, 100]);
    }
  }

  hud(): GameHud {
    return {
      score: this.score,
      label1: "Lines",
      value1: String(this.lines),
      label2: "Level",
      value2: String(this.level),
      gameOver: this.gameOver,
    };
  }
}
