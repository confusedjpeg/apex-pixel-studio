import { HEIGHT, WIDTH, setPixel, type RGB } from "../../lib/frame";
import { clearFrame, drawMiniText, drawRectOutline, fillRect, type ArcadeGame, type GameHud } from "./pixelDraw";

const BRICK_COLS = 7;
const BRICK_ROWS = 5;
const BRICK_W = 3;
const BRICK_GAP_X = 4; // 7 * 4 - 1 = 27px wide -> starts at x=2..28
const BRICK_X0 = 2;
const BRICK_Y0 = 7;
const PADDLE_Y = 29;
const PADDLE_W = 7;

const ROW_COLORS: RGB[] = [
  [210, 225, 245], // armored row (2 HP)
  [255, 75, 95],
  [255, 145, 30],
  [255, 215, 40],
  [54, 226, 123],
];

interface Brick {
  x: number;
  y: number;
  hp: number;
  color: RGB;
}

export class BreakoutGame implements ArcadeGame {
  readonly id = "breakout" as const;
  readonly title = "BREAKOUT 32";
  readonly subtitle = "Neon brick-breaker with armored bricks and angled paddle bounce";
  readonly controls = "←/→ or A/D Move Paddle · Space Launch / Restart";

  paddleX = 12;
  ballX = 15;
  ballY = PADDLE_Y - 1;
  vx = 14;
  vy = -18;
  attached = true;
  bricks: Brick[] = [];
  score = 0;
  lives = 3;
  level = 1;
  gameOver = false;

  constructor() {
    this.reset();
  }

  reset(): void {
    this.paddleX = 12;
    this.score = 0;
    this.lives = 3;
    this.level = 1;
    this.gameOver = false;
    this.buildBricks();
    this.attachBall();
  }

  private buildBricks(): void {
    this.bricks = [];
    for (let r = 0; r < BRICK_ROWS; r++) {
      for (let c = 0; c < BRICK_COLS; c++) {
        this.bricks.push({
          x: BRICK_X0 + c * BRICK_GAP_X,
          y: BRICK_Y0 + r * 2,
          hp: r === 0 ? 2 : 1,
          color: ROW_COLORS[r],
        });
      }
    }
  }

  private attachBall(): void {
    this.attached = true;
    this.ballX = this.paddleX + Math.floor(PADDLE_W / 2);
    this.ballY = PADDLE_Y - 1;
    const speedBoost = 1 + (this.level - 1) * 0.12;
    this.vx = 13 * speedBoost;
    this.vy = -18 * speedBoost;
  }

  launch(): void {
    if (!this.gameOver && this.attached) {
      this.attached = false;
    }
  }

  onKeyDown(code: string): void {
    if (this.gameOver) {
      if (code === "Space" || code === "Enter") this.reset();
      return;
    }
    if (code === "Space") this.launch();
  }

  step(dt: number, held: ReadonlySet<string>): void {
    if (this.gameOver) return;

    const speed = 28;
    if (held.has("ArrowLeft") || held.has("KeyA")) this.paddleX -= speed * dt;
    if (held.has("ArrowRight") || held.has("KeyD")) this.paddleX += speed * dt;
    this.paddleX = Math.max(1, Math.min(WIDTH - PADDLE_W - 1, this.paddleX));

    if (this.attached) {
      this.ballX = this.paddleX + PADDLE_W / 2;
      this.ballY = PADDLE_Y - 1;
      if (held.has("Space")) this.launch();
      return;
    }

    const nextX = this.ballX + this.vx * dt;
    const nextY = this.ballY + this.vy * dt;

    // Wall collisions
    if (nextX < 1) {
      this.ballX = 1;
      this.vx = Math.abs(this.vx);
    } else if (nextX > WIDTH - 2) {
      this.ballX = WIDTH - 2;
      this.vx = -Math.abs(this.vx);
    } else {
      this.ballX = nextX;
    }

    if (nextY < 6) {
      this.ballY = 6;
      this.vy = Math.abs(this.vy);
    } else {
      this.ballY = nextY;
    }

    // Paddle bounce
    if (this.vy > 0 && this.ballY >= PADDLE_Y - 0.6 && this.ballY <= PADDLE_Y + 0.8) {
      if (this.ballX >= this.paddleX - 0.7 && this.ballX <= this.paddleX + PADDLE_W + 0.7) {
        const hit = (this.ballX - (this.paddleX + PADDLE_W / 2)) / (PADDLE_W / 2);
        const speedMag = Math.hypot(this.vx, this.vy);
        this.vx = hit * speedMag * 0.85;
        this.vy = -Math.max(12, Math.sqrt(Math.max(100, speedMag * speedMag - this.vx * this.vx)));
        this.ballY = PADDLE_Y - 0.7;
      }
    }

    // Brick collisions
    for (let i = this.bricks.length - 1; i >= 0; i--) {
      const b = this.bricks[i];
      if (
        this.ballX >= b.x - 0.5 &&
        this.ballX <= b.x + BRICK_W - 0.5 &&
        this.ballY >= b.y - 0.5 &&
        this.ballY <= b.y + 1.2
      ) {
        this.vy = -this.vy;
        b.hp -= 1;
        this.score += 10;
        if (b.hp <= 0) {
          this.bricks.splice(i, 1);
          this.score += 10;
        } else {
          b.color = [255, 110, 180];
        }
        break;
      }
    }

    if (this.bricks.length === 0) {
      this.level += 1;
      this.buildBricks();
      this.attachBall();
      return;
    }

    // Bottom miss
    if (this.ballY >= HEIGHT) {
      this.lives -= 1;
      if (this.lives <= 0) {
        this.gameOver = true;
      } else {
        this.attachBall();
      }
    }
  }

  render(frame: Uint8Array): void {
    clearFrame(frame, [4, 6, 12]);

    // HUD: lives + score
    for (let i = 0; i < this.lives; i++) {
      fillRect(frame, 1 + i * 4, 1, 3, 2, [54, 226, 123]);
    }
    drawMiniText(frame, String(this.score).padStart(4, "0").slice(-4), 16, 1, [255, 176, 0]);
    fillRect(frame, 0, 5, WIDTH, 1, [35, 42, 60]);

    // Bricks
    for (const b of this.bricks) {
      fillRect(frame, b.x, b.y, BRICK_W, 1, b.color);
    }

    // Paddle
    const px = Math.round(this.paddleX);
    fillRect(frame, px, PADDLE_Y, PADDLE_W, 1, [0, 225, 255]);
    fillRect(frame, px + 1, PADDLE_Y, PADDLE_W - 2, 1, [220, 245, 255]);

    // Ball
    setPixel(frame, Math.round(this.ballX), Math.round(this.ballY), [255, 225, 60]);

    if (this.gameOver) {
      fillRect(frame, 4, 14, 24, 9, [40, 0, 10]);
      drawRectOutline(frame, 4, 14, 24, 9, [255, 60, 80]);
      drawMiniText(frame, "GO!", 10, 16, [255, 90, 100]);
    }
  }

  hud(): GameHud {
    return {
      score: this.score,
      label1: "Lives",
      value1: String(this.lives),
      label2: "Level",
      value2: String(this.level),
      gameOver: this.gameOver,
    };
  }
}
