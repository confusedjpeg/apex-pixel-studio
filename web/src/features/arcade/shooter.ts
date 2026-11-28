import { HEIGHT, WIDTH, setPixel, type RGB } from "../../lib/frame";
import { clearFrame, drawMiniText, drawRectOutline, fillRect, type ArcadeGame, type GameHud } from "./pixelDraw";

interface Bullet {
  x: number;
  y: number;
}

interface Enemy {
  x: number;
  y: number;
  vx: number;
  vy: number;
  hp: number;
  color: RGB;
}

interface Spark {
  x: number;
  y: number;
  ttl: number;
  color: RGB;
}

export class SpaceShooterGame implements ArcadeGame {
  readonly id = "shooter" as const;
  readonly title = "STAR BLASTER";
  readonly subtitle = "Retro 32×32 vertical arcade shooter with enemy waves";
  readonly controls = "←/→/↑/↓ Move · Space Fire";

  playerX = 15;
  playerY = 27;
  bullets: Bullet[] = [];
  enemies: Enemy[] = [];
  sparks: Spark[] = [];
  score = 0;
  lives = 3;
  wave = 1;
  gameOver = false;

  private fireCooldown = 0;
  private spawnAccum = 0;
  private starScroll = 0;
  private invuln = 0;

  constructor() {
    this.reset();
  }

  reset(): void {
    this.playerX = 15;
    this.playerY = 27;
    this.bullets = [];
    this.enemies = [];
    this.sparks = [];
    this.score = 0;
    this.lives = 3;
    this.wave = 1;
    this.gameOver = false;
    this.fireCooldown = 0;
    this.spawnAccum = 0.6;
    this.invuln = 0;
  }

  fire(): void {
    if (this.gameOver || this.fireCooldown > 0) return;
    this.bullets.push({ x: Math.round(this.playerX), y: Math.round(this.playerY) - 2 });
    this.fireCooldown = 0.22;
  }

  onKeyDown(code: string): void {
    if (this.gameOver) {
      if (code === "Space" || code === "Enter") this.reset();
      return;
    }
    if (code === "Space") this.fire();
  }

  step(dt: number, held: ReadonlySet<string>): void {
    if (this.gameOver) return;
    this.starScroll += dt * 10;
    this.fireCooldown = Math.max(0, this.fireCooldown - dt);
    this.invuln = Math.max(0, this.invuln - dt);

    const speed = 22;
    if (held.has("ArrowLeft") || held.has("KeyA")) this.playerX -= speed * dt;
    if (held.has("ArrowRight") || held.has("KeyD")) this.playerX += speed * dt;
    if (held.has("ArrowUp") || held.has("KeyW")) this.playerY -= speed * dt;
    if (held.has("ArrowDown") || held.has("KeyS")) this.playerY += speed * dt;
    this.playerX = Math.max(2, Math.min(WIDTH - 3, this.playerX));
    this.playerY = Math.max(14, Math.min(HEIGHT - 3, this.playerY));

    if (held.has("Space")) this.fire();

    // Update bullets
    for (const b of this.bullets) b.y -= 42 * dt;
    this.bullets = this.bullets.filter((b) => b.y >= 4);

    // Spawn enemies
    this.wave = Math.floor(this.score / 150) + 1;
    const spawnInterval = Math.max(0.45, 1.35 - this.wave * 0.1);
    this.spawnAccum -= dt;
    if (this.spawnAccum <= 0) {
      this.spawnAccum = spawnInterval;
      const tough = Math.random() < Math.min(0.45, 0.12 + this.wave * 0.05);
      this.enemies.push({
        x: 3 + Math.random() * (WIDTH - 6),
        y: 5,
        vx: (Math.random() - 0.5) * (6 + this.wave * 2),
        vy: 6.5 + this.wave * 1.1,
        hp: tough ? 2 : 1,
        color: tough ? [192, 90, 255] : [255, 70, 90],
      });
    }

    // Update enemies + collisions
    for (const e of this.enemies) {
      e.x += e.vx * dt;
      e.y += e.vy * dt;
      if (e.x < 2 || e.x > WIDTH - 3) e.vx = -e.vx;
    }

    // Bullet vs enemy
    for (let bi = this.bullets.length - 1; bi >= 0; bi--) {
      const b = this.bullets[bi];
      for (let ei = this.enemies.length - 1; ei >= 0; ei--) {
        const e = this.enemies[ei];
        if (Math.abs(b.x - e.x) <= 1.6 && Math.abs(b.y - e.y) <= 1.6) {
          this.bullets.splice(bi, 1);
          e.hp -= 1;
          this.sparks.push({ x: e.x, y: e.y, ttl: 0.22, color: [255, 220, 80] });
          if (e.hp <= 0) {
            this.enemies.splice(ei, 1);
            this.score += 25;
          }
          break;
        }
      }
    }

    // Enemy vs player or bottom escape
    for (let ei = this.enemies.length - 1; ei >= 0; ei--) {
      const e = this.enemies[ei];
      if (this.invuln <= 0 && Math.abs(e.x - this.playerX) <= 2 && Math.abs(e.y - this.playerY) <= 2) {
        this.enemies.splice(ei, 1);
        this.lives -= 1;
        this.invuln = 1.0;
        this.sparks.push({ x: this.playerX, y: this.playerY, ttl: 0.35, color: [255, 80, 60] });
        if (this.lives <= 0) this.gameOver = true;
      } else if (e.y >= HEIGHT) {
        this.enemies.splice(ei, 1);
      }
    }

    for (const s of this.sparks) s.ttl -= dt;
    this.sparks = this.sparks.filter((s) => s.ttl > 0);
  }

  render(frame: Uint8Array): void {
    clearFrame(frame, [2, 4, 10]);

    // Dim scrolling starfield
    for (let i = 0; i < 12; i++) {
      const sx = (i * 17 + 5) % WIDTH;
      const sy = Math.floor((i * 11 + this.starScroll) % (HEIGHT - 4)) + 4;
      setPixel(frame, sx, sy, [28, 34, 54]);
    }

    // Top HUD: lives (left) + wave bar (right)
    for (let i = 0; i < this.lives; i++) {
      fillRect(frame, 1 + i * 4, 1, 3, 2, [54, 226, 123]);
    }
    fillRect(frame, 16, 1, Math.min(15, this.wave * 2), 2, [255, 176, 0]);

    // Enemies (3x2 ships)
    for (const e of this.enemies) {
      const ex = Math.round(e.x);
      const ey = Math.round(e.y);
      setPixel(frame, ex - 1, ey, e.color);
      setPixel(frame, ex, ey, [255, 255, 255]);
      setPixel(frame, ex + 1, ey, e.color);
      setPixel(frame, ex, ey + 1, e.color);
    }

    // Bullets
    for (const b of this.bullets) {
      setPixel(frame, Math.round(b.x), Math.round(b.y), [255, 235, 80]);
      setPixel(frame, Math.round(b.x), Math.round(b.y) + 1, [255, 150, 0]);
    }

    // Explosions
    for (const s of this.sparks) {
      const sx = Math.round(s.x);
      const sy = Math.round(s.y);
      setPixel(frame, sx, sy, s.color);
      setPixel(frame, sx - 1, sy, [255, 120, 0]);
      setPixel(frame, sx + 1, sy, [255, 120, 0]);
      setPixel(frame, sx, sy - 1, [255, 120, 0]);
      setPixel(frame, sx, sy + 1, [255, 120, 0]);
    }

    // Player ship (blink when invulnerable)
    if (this.invuln <= 0 || Math.floor(this.invuln * 12) % 2 === 0) {
      const px = Math.round(this.playerX);
      const py = Math.round(this.playerY);
      setPixel(frame, px, py - 1, [0, 235, 255]);
      setPixel(frame, px - 1, py, [82, 168, 255]);
      setPixel(frame, px, py, [255, 255, 255]);
      setPixel(frame, px + 1, py, [82, 168, 255]);
      setPixel(frame, px - 2, py + 1, [40, 100, 220]);
      setPixel(frame, px + 2, py + 1, [40, 100, 220]);
    }

    if (this.gameOver) {
      fillRect(frame, 4, 12, 24, 9, [40, 0, 10]);
      drawRectOutline(frame, 4, 12, 24, 9, [255, 60, 80]);
      drawMiniText(frame, "GO!", 10, 14, [255, 90, 100]);
    }
  }

  hud(): GameHud {
    return {
      score: this.score,
      label1: "Lives",
      value1: String(this.lives),
      label2: "Wave",
      value2: String(this.wave),
      gameOver: this.gameOver,
    };
  }
}
