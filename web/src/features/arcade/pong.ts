import { HEIGHT, WIDTH, setPixel } from "../../lib/frame";
import { clearFrame, drawMiniText, drawRectOutline, fillRect, type ArcadeGame, type GameHud } from "./pixelDraw";

const COURT_TOP = 7;
const COURT_BOTTOM = HEIGHT - 1;
const PADDLE_H = 6;
const WIN_SCORE = 7;

export class PongGame implements ArcadeGame {
  readonly id = "pong" as const;
  readonly title = "PONG 32";
  readonly subtitle = "Classic paddle duel — play solo vs adaptive AI or 2P local";
  readonly controls = "1P: ↑/↓ or W/S · 2P: W/S (P1) vs ↑/↓ (P2) · Space Serve";

  aiEnabled = true;
  leftY = 16;
  rightY = 16;
  ballX = 16;
  ballY = 19;
  vx = 18;
  vy = 9;
  leftScore = 0;
  rightScore = 0;
  serving = true;
  gameOver = false;
  private rally = 0;

  constructor(aiEnabled = true) {
    this.aiEnabled = aiEnabled;
    this.reset();
  }

  setAiEnabled(enabled: boolean): void {
    this.aiEnabled = enabled;
  }

  reset(): void {
    this.leftY = 16;
    this.rightY = 16;
    this.leftScore = 0;
    this.rightScore = 0;
    this.gameOver = false;
    this.resetBall(1);
  }

  private resetBall(dir: number): void {
    this.ballX = 15.5;
    this.ballY = 19;
    this.vx = 18 * dir;
    this.vy = 8 * (dir > 0 ? 1 : -1);
    this.serving = true;
    this.rally = 0;
  }

  onKeyDown(code: string): void {
    if (this.gameOver) {
      if (code === "Space" || code === "Enter") this.reset();
      return;
    }
    if (code === "Space" && this.serving) {
      this.serving = false;
    }
  }

  step(dt: number, held: ReadonlySet<string>): void {
    if (this.gameOver) return;

    const paddleSpeed = 24;
    if (this.aiEnabled) {
      if (held.has("ArrowUp") || held.has("KeyW")) this.leftY -= paddleSpeed * dt;
      if (held.has("ArrowDown") || held.has("KeyS")) this.leftY += paddleSpeed * dt;

      // Adaptive AI tracks ball when moving toward right paddle
      const target = this.vx > 0 ? this.ballY - PADDLE_H / 2 : 16;
      const diff = target - this.rightY;
      const aiSpeed = Math.min(20, 15 + this.rally * 0.5);
      if (Math.abs(diff) > 0.35) {
        this.rightY += Math.sign(diff) * Math.min(Math.abs(diff), aiSpeed * dt);
      }
    } else {
      if (held.has("KeyW")) this.leftY -= paddleSpeed * dt;
      if (held.has("KeyS")) this.leftY += paddleSpeed * dt;
      if (held.has("ArrowUp")) this.rightY -= paddleSpeed * dt;
      if (held.has("ArrowDown")) this.rightY += paddleSpeed * dt;
    }

    const maxPaddleY = COURT_BOTTOM - PADDLE_H;
    this.leftY = Math.max(COURT_TOP, Math.min(maxPaddleY, this.leftY));
    this.rightY = Math.max(COURT_TOP, Math.min(maxPaddleY, this.rightY));

    if (this.serving) {
      if (
        held.has("ArrowUp") ||
        held.has("ArrowDown") ||
        held.has("KeyW") ||
        held.has("KeyS") ||
        held.has("Space")
      ) {
        this.serving = false;
      } else {
        return;
      }
    }

    this.ballX += this.vx * dt;
    this.ballY += this.vy * dt;

    // Top / bottom wall bounce
    if (this.ballY < COURT_TOP) {
      this.ballY = COURT_TOP;
      this.vy = Math.abs(this.vy);
    } else if (this.ballY >= COURT_BOTTOM) {
      this.ballY = COURT_BOTTOM - 0.1;
      this.vy = -Math.abs(this.vy);
    }

    // Left paddle collision (x = 1)
    if (this.vx < 0 && this.ballX <= 2.2 && this.ballX >= 0.8) {
      if (this.ballY >= this.leftY - 0.7 && this.ballY <= this.leftY + PADDLE_H + 0.7) {
        const hitOffset = (this.ballY - (this.leftY + PADDLE_H / 2)) / (PADDLE_H / 2);
        this.rally += 1;
        this.vx = Math.min(34, Math.abs(this.vx) * 1.05 + 0.4);
        this.vy = hitOffset * 20;
        this.ballX = 2.3;
      }
    }

    // Right paddle collision (x = 30)
    if (this.vx > 0 && this.ballX >= WIDTH - 2.3 && this.ballX <= WIDTH - 0.8) {
      if (this.ballY >= this.rightY - 0.7 && this.ballY <= this.rightY + PADDLE_H + 0.7) {
        const hitOffset = (this.ballY - (this.rightY + PADDLE_H / 2)) / (PADDLE_H / 2);
        this.rally += 1;
        this.vx = -Math.min(34, Math.abs(this.vx) * 1.05 + 0.4);
        this.vy = hitOffset * 20;
        this.ballX = WIDTH - 2.4;
      }
    }

    // Scoring
    if (this.ballX < 0) {
      this.rightScore += 1;
      if (this.rightScore >= WIN_SCORE) this.gameOver = true;
      else this.resetBall(1);
    } else if (this.ballX >= WIDTH) {
      this.leftScore += 1;
      if (this.leftScore >= WIN_SCORE) this.gameOver = true;
      else this.resetBall(-1);
    }
  }

  render(frame: Uint8Array): void {
    clearFrame(frame, [4, 6, 12]);

    // Score bar
    drawMiniText(frame, String(this.leftScore), 5, 1, [0, 220, 255]);
    drawMiniText(frame, "-", 14, 1, [90, 100, 120]);
    drawMiniText(frame, String(this.rightScore), 23, 1, [255, 95, 110]);

    // Top divider & dashed net
    fillRect(frame, 0, COURT_TOP - 1, WIDTH, 1, [40, 48, 68]);
    for (let y = COURT_TOP + 1; y < HEIGHT; y += 3) {
      setPixel(frame, 15, y, [38, 46, 64]);
    }

    // Paddles
    fillRect(frame, 1, Math.round(this.leftY), 1, PADDLE_H, [0, 225, 255]);
    fillRect(frame, WIDTH - 2, Math.round(this.rightY), 1, PADDLE_H, [255, 95, 110]);

    // Ball
    setPixel(frame, Math.round(this.ballX), Math.round(this.ballY), [255, 235, 120]);

    if (this.gameOver) {
      const p1Won = this.leftScore >= WIN_SCORE;
      fillRect(frame, 4, 14, 24, 9, p1Won ? [10, 35, 20] : [40, 0, 10]);
      drawRectOutline(frame, 4, 14, 24, 9, p1Won ? [54, 226, 123] : [255, 60, 80]);
      drawMiniText(frame, p1Won ? "WIN!" : "GO!", p1Won ? 8 : 10, 16, p1Won ? [54, 226, 123] : [255, 90, 100]);
    }
  }

  hud(): GameHud {
    return {
      score: this.leftScore,
      label1: this.aiEnabled ? "AI" : "P2",
      value1: String(this.rightScore),
      label2: "Mode",
      value2: this.aiEnabled ? "1P AI" : "2P",
      gameOver: this.gameOver,
    };
  }
}
