import { setPixel } from "../../lib/frame";
import { clearFrame, drawMiniText, drawRectOutline, fillRect, type ArcadeGame, type GameHud } from "./pixelDraw";

const PLAY_X = 1;
const PLAY_Y = 7;
const PLAY_W = 30;
const PLAY_H = 24;

type Dir = [number, number];

export class SnakeGame implements ArcadeGame {
  readonly id = "snake" as const;
  readonly title = "SNAKE 32";
  readonly subtitle = "Classic growing snake with speed tiers and buffered turns";
  readonly controls = "←/→/↑/↓ or WASD Steer · Space Restart";

  segments: [number, number][] = [];
  dir: Dir = [1, 0];
  queuedDir: Dir = [1, 0];
  food: [number, number] = [20, 18];
  score = 0;
  best = 0;
  gameOver = false;

  private moveAccum = 0;
  private pulseTime = 0;
  private rngState = 1337;
  private fixedSeed: number | undefined;

  constructor(seed?: number) {
    this.fixedSeed = seed;
    this.rngState = (seed ?? Date.now()) >>> 0;
    this.reset();
  }

  private nextRand(): number {
    this.rngState = (this.rngState * 1664525 + 1013904223) >>> 0;
    return this.rngState / 0xffffffff;
  }

  reset(): void {
    this.segments = [
      [10, 18],
      [9, 18],
      [8, 18],
      [7, 18],
    ];
    this.dir = [1, 0];
    this.queuedDir = [1, 0];
    this.score = 0;
    this.gameOver = false;
    this.moveAccum = 0;
    this.pulseTime = 0;
    if (this.fixedSeed !== undefined) {
      this.rngState = this.fixedSeed >>> 0;
    }
    this.spawnFood();
  }

  spawnFood(): void {
    const occupied = new Set(this.segments.map(([x, y]) => `${x},${y}`));
    const free: [number, number][] = [];
    for (let y = PLAY_Y; y < PLAY_Y + PLAY_H; y++) {
      for (let x = PLAY_X; x < PLAY_X + PLAY_W; x++) {
        if (!occupied.has(`${x},${y}`)) free.push([x, y]);
      }
    }
    if (free.length === 0) {
      this.gameOver = true;
      return;
    }
    this.food = free[Math.floor(this.nextRand() * free.length)];
  }

  private queueTurn(next: Dir): void {
    // Reject 180-degree instant reversals
    if (next[0] === -this.dir[0] && next[1] === -this.dir[1]) return;
    this.queuedDir = next;
  }

  onKeyDown(code: string): void {
    if (this.gameOver) {
      if (code === "Space" || code === "Enter") this.reset();
      return;
    }
    if (code === "ArrowUp" || code === "KeyW") this.queueTurn([0, -1]);
    else if (code === "ArrowDown" || code === "KeyS") this.queueTurn([0, 1]);
    else if (code === "ArrowLeft" || code === "KeyA") this.queueTurn([-1, 0]);
    else if (code === "ArrowRight" || code === "KeyD") this.queueTurn([1, 0]);
  }

  advanceTick(): void {
    if (this.gameOver) return;
    this.dir = this.queuedDir;
    const [hx, hy] = this.segments[0];
    const nx = hx + this.dir[0];
    const ny = hy + this.dir[1];

    if (nx < PLAY_X || nx >= PLAY_X + PLAY_W || ny < PLAY_Y || ny >= PLAY_Y + PLAY_H) {
      this.gameOver = true;
      return;
    }

    const willEat = nx === this.food[0] && ny === this.food[1];
    const bodyLimit = willEat ? this.segments.length : this.segments.length - 1;
    for (let i = 0; i < bodyLimit; i++) {
      if (this.segments[i][0] === nx && this.segments[i][1] === ny) {
        this.gameOver = true;
        return;
      }
    }

    this.segments.unshift([nx, ny]);
    if (willEat) {
      this.score += 10;
      if (this.score > this.best) this.best = this.score;
      this.spawnFood();
    } else {
      this.segments.pop();
    }
  }

  step(dt: number, _held: ReadonlySet<string>): void {
    if (this.gameOver) return;
    this.pulseTime += dt;
    const interval = Math.max(0.065, 0.15 - Math.floor(this.score / 30) * 0.01);
    this.moveAccum += dt;
    while (this.moveAccum >= interval) {
      this.moveAccum -= interval;
      this.advanceTick();
      if (this.gameOver) break;
    }
  }

  render(frame: Uint8Array): void {
    clearFrame(frame, [4, 6, 10]);

    // Top score bar
    drawMiniText(frame, String(this.score).padStart(4, "0"), 1, 1, [255, 176, 0]);
    drawMiniText(frame, String(this.segments.length).padStart(2, "0"), 23, 1, [54, 226, 123]);

    // Playfield border
    drawRectOutline(frame, PLAY_X - 1, PLAY_Y - 1, PLAY_W + 2, PLAY_H + 2, [40, 50, 72]);

    // Pulsing apple
    const bright = Math.floor(this.pulseTime * 6) % 2 === 0 ? 255 : 195;
    setPixel(frame, this.food[0], this.food[1], [bright, 45, 70]);

    // Snake body (gradient from bright emerald head to darker tail)
    const len = this.segments.length;
    for (let i = len - 1; i >= 0; i--) {
      const [sx, sy] = this.segments[i];
      if (i === 0) {
        setPixel(frame, sx, sy, [140, 255, 170]);
      } else {
        const fade = Math.max(0.35, 1 - (i / Math.max(1, len)) * 0.6);
        setPixel(frame, sx, sy, [Math.round(30 * fade), Math.round(215 * fade), Math.round(105 * fade)]);
      }
    }

    if (this.gameOver) {
      fillRect(frame, 4, 14, 24, 9, [40, 0, 10]);
      drawRectOutline(frame, 4, 14, 24, 9, [255, 60, 80]);
      drawMiniText(frame, "GO!", 10, 16, [255, 90, 100]);
    }
  }

  hud(): GameHud {
    return {
      score: this.score,
      label1: "Length",
      value1: String(this.segments.length),
      label2: "Best",
      value2: String(this.best),
      gameOver: this.gameOver,
    };
  }
}
