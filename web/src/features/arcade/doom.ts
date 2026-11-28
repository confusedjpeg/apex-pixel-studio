import { HEIGHT, WIDTH, setPixel, type RGB } from "../../lib/frame";
import { drawMiniText, drawRectOutline, fillRect, type ArcadeGame, type GameHud } from "./pixelDraw";

// 0 = empty, 1 = red brick, 2 = steel blue, 3 = emerald tech, 4 = amber gold
const MAP = [
  [1, 1, 1, 1, 1, 1, 1, 1, 1, 1],
  [1, 0, 0, 0, 0, 0, 0, 0, 4, 1],
  [1, 0, 2, 2, 0, 0, 3, 0, 0, 1],
  [1, 0, 2, 0, 0, 0, 3, 0, 0, 1],
  [1, 0, 0, 0, 0, 0, 0, 0, 0, 1],
  [1, 0, 0, 0, 3, 3, 0, 2, 0, 1],
  [1, 0, 1, 0, 0, 0, 0, 2, 0, 1],
  [1, 0, 1, 0, 0, 0, 0, 0, 0, 1],
  [1, 4, 0, 0, 0, 0, 0, 0, 0, 1],
  [1, 1, 1, 1, 1, 1, 1, 1, 1, 1],
];

const WALL_COLORS: Record<number, RGB> = {
  1: [220, 60, 60],
  2: [65, 135, 255],
  3: [40, 210, 120],
  4: [255, 185, 20],
};

interface Imp {
  x: number;
  y: number;
  hp: number;
}

export class MiniDoomGame implements ArcadeGame {
  readonly id = "doom" as const;
  readonly title = "MINI-DOOM 32";
  readonly subtitle = "True 2.5D DDA raycaster rendered directly to the 32×32 LED grid";
  readonly controls = "↑/↓ Walk · ←/→ Turn · Space Shoot";

  px = 1.5;
  py = 1.5;
  angle = 0.4;
  hp = 100;
  kills = 0;
  muzzleFlash = 0;
  gameOver = false;
  imps: Imp[] = [];

  private fireCooldown = 0;
  private zBuffer = new Float32Array(WIDTH);

  constructor() {
    this.reset();
  }

  reset(): void {
    this.px = 1.5;
    this.py = 1.5;
    this.angle = 0.4;
    this.hp = 100;
    this.kills = 0;
    this.muzzleFlash = 0;
    this.fireCooldown = 0;
    this.gameOver = false;
    this.imps = [
      { x: 4.5, y: 2.5, hp: 2 },
      { x: 7.5, y: 4.5, hp: 2 },
      { x: 5.5, y: 7.5, hp: 2 },
      { x: 8.2, y: 8.2, hp: 2 },
    ];
  }

  private isWall(x: number, y: number): boolean {
    const mx = Math.floor(x);
    const my = Math.floor(y);
    if (my < 0 || my >= MAP.length || mx < 0 || mx >= MAP[0].length) return true;
    return MAP[my][mx] !== 0;
  }

  shoot(): boolean {
    if (this.gameOver || this.fireCooldown > 0) return false;
    this.fireCooldown = 0.3;
    this.muzzleFlash = 0.14;

    // Hitscan check against imps near center crosshair
    let bestIdx = -1;
    let bestDist = 99;
    const dx = Math.cos(this.angle);
    const dy = Math.sin(this.angle);
    for (let i = 0; i < this.imps.length; i++) {
      const imp = this.imps[i];
      const vx = imp.x - this.px;
      const vy = imp.y - this.py;
      const dist = Math.hypot(vx, vy);
      if (dist > 6.5 || dist >= bestDist) continue;
      const dot = (vx * dx + vy * dy) / (dist || 1);
      if (dot > 0.94 && this.hasLineOfSight(imp.x, imp.y)) {
        bestDist = dist;
        bestIdx = i;
      }
    }
    if (bestIdx >= 0) {
      this.imps[bestIdx].hp -= 1;
      if (this.imps[bestIdx].hp <= 0) {
        this.imps.splice(bestIdx, 1);
        this.kills += 1;
      }
      return true;
    }
    return false;
  }

  private hasLineOfSight(tx: number, ty: number): boolean {
    const steps = 20;
    for (let i = 1; i < steps; i++) {
      const f = i / steps;
      if (this.isWall(this.px + (tx - this.px) * f, this.py + (ty - this.py) * f)) return false;
    }
    return true;
  }

  onKeyDown(code: string): void {
    if (this.gameOver) {
      if (code === "Space" || code === "Enter") this.reset();
      return;
    }
    if (code === "Space") this.shoot();
  }

  step(dt: number, held: ReadonlySet<string>): void {
    if (this.gameOver) return;
    this.fireCooldown = Math.max(0, this.fireCooldown - dt);
    this.muzzleFlash = Math.max(0, this.muzzleFlash - dt);

    const turnSpeed = 2.4;
    const moveSpeed = 2.5;
    if (held.has("ArrowLeft") || held.has("KeyA")) this.angle -= turnSpeed * dt;
    if (held.has("ArrowRight") || held.has("KeyD")) this.angle += turnSpeed * dt;

    let fwd = 0;
    if (held.has("ArrowUp") || held.has("KeyW")) fwd += 1;
    if (held.has("ArrowDown") || held.has("KeyS")) fwd -= 1;
    if (fwd !== 0) {
      const nx = this.px + Math.cos(this.angle) * fwd * moveSpeed * dt;
      const ny = this.py + Math.sin(this.angle) * fwd * moveSpeed * dt;
      if (!this.isWall(nx, this.py)) this.px = nx;
      if (!this.isWall(this.px, ny)) this.py = ny;
    }

    // Imps slowly stalk player when nearby
    for (const imp of this.imps) {
      const vx = this.px - imp.x;
      const vy = this.py - imp.y;
      const dist = Math.hypot(vx, vy);
      if (dist > 0.65 && dist < 5.5) {
        const nx = imp.x + (vx / dist) * 0.55 * dt;
        const ny = imp.y + (vy / dist) * 0.55 * dt;
        if (!this.isWall(nx, imp.y)) imp.x = nx;
        if (!this.isWall(imp.x, ny)) imp.y = ny;
      } else if (dist <= 0.65) {
        this.hp = Math.max(0, this.hp - 25 * dt);
        if (this.hp <= 0) this.gameOver = true;
      }
    }
  }

  render(frame: Uint8Array): void {
    const fov = Math.PI / 3;
    const halfH = HEIGHT / 2;

    // 1. Ceiling + Floor gradient
    for (let y = 0; y < HEIGHT; y++) {
      for (let x = 0; x < WIDTH; x++) {
        if (y < halfH) {
          const v = Math.round(12 + (1 - y / halfH) * 14);
          setPixel(frame, x, y, [v, v + 3, v + 10]);
        } else {
          const d = (y - halfH) / halfH;
          setPixel(frame, x, y, [Math.round(18 + d * 34), Math.round(15 + d * 24), Math.round(14 + d * 18)]);
        }
      }
    }

    // 2. DDA Raycast per column
    for (let x = 0; x < WIDTH; x++) {
      const rayAngle = this.angle - fov / 2 + (x / WIDTH) * fov;
      const rayDx = Math.cos(rayAngle);
      const rayDy = Math.sin(rayAngle);

      let mapX = Math.floor(this.px);
      let mapY = Math.floor(this.py);
      const deltaDistX = Math.abs(1 / (rayDx || 1e-6));
      const deltaDistY = Math.abs(1 / (rayDy || 1e-6));

      let stepX = 1;
      let sideDistX = (mapX + 1.0 - this.px) * deltaDistX;
      if (rayDx < 0) {
        stepX = -1;
        sideDistX = (this.px - mapX) * deltaDistX;
      }
      let stepY = 1;
      let sideDistY = (mapY + 1.0 - this.py) * deltaDistY;
      if (rayDy < 0) {
        stepY = -1;
        sideDistY = (this.py - mapY) * deltaDistY;
      }

      let hit = 0;
      let side = 0;
      for (let i = 0; i < 24 && hit === 0; i++) {
        if (sideDistX < sideDistY) {
          sideDistX += deltaDistX;
          mapX += stepX;
          side = 0;
        } else {
          sideDistY += deltaDistY;
          mapY += stepY;
          side = 1;
        }
        if (mapY >= 0 && mapY < MAP.length && mapX >= 0 && mapX < MAP[0].length) {
          hit = MAP[mapY][mapX];
        } else {
          hit = 1;
        }
      }

      const rawDist = side === 0 ? sideDistX - deltaDistX : sideDistY - deltaDistY;
      const perpDist = Math.max(0.15, rawDist * Math.cos(rayAngle - this.angle));
      this.zBuffer[x] = perpDist;

      const lineH = Math.min(HEIGHT * 2, Math.floor(HEIGHT / perpDist));
      const drawStart = Math.max(2, Math.floor(-lineH / 2 + halfH));
      const drawEnd = Math.min(HEIGHT - 1, Math.floor(lineH / 2 + halfH));

      const base = WALL_COLORS[hit] ?? [200, 200, 200];
      const fog = Math.max(0.18, Math.min(1.0, 1.35 / (perpDist + 0.35)));
      const shade = (side === 1 ? 0.68 : 1.0) * fog;
      const rgb: RGB = [Math.round(base[0] * shade), Math.round(base[1] * shade), Math.round(base[2] * shade)];

      for (let y = drawStart; y <= drawEnd; y++) {
        setPixel(frame, x, y, rgb);
      }
    }

    // 3. Billboarded enemy sprites (sorted far -> near)
    const sorted = [...this.imps]
      .map((imp) => ({ imp, dist: Math.hypot(imp.x - this.px, imp.y - this.py) }))
      .sort((a, b) => b.dist - a.dist);

    for (const { imp, dist } of sorted) {
      if (dist < 0.25) continue;
      let relAngle = Math.atan2(imp.y - this.py, imp.x - this.px) - this.angle;
      while (relAngle < -Math.PI) relAngle += Math.PI * 2;
      while (relAngle > Math.PI) relAngle -= Math.PI * 2;
      if (Math.abs(relAngle) > fov * 0.7) continue;

      const screenX = Math.floor((0.5 + relAngle / fov) * WIDTH);
      const spriteSize = Math.max(2, Math.min(20, Math.floor((HEIGHT * 0.72) / dist)));
      const startX = screenX - Math.floor(spriteSize / 2);
      const startY = Math.floor(halfH - spriteSize / 2) + 1;

      for (let sx = 0; sx < spriteSize; sx++) {
        const col = startX + sx;
        if (col < 0 || col >= WIDTH || dist >= this.zBuffer[col]) continue;
        for (let sy = 0; sy < spriteSize; sy++) {
          const row = startY + sy;
          if (row < 2 || row >= HEIGHT) continue;
          const isEye = sy === Math.floor(spriteSize * 0.3) && (sx === Math.floor(spriteSize * 0.3) || sx === Math.floor(spriteSize * 0.7));
          setPixel(frame, col, row, isEye ? [255, 255, 100] : [255, 95, 20]);
        }
      }
    }

    // 4. Weapon & muzzle flash
    fillRect(frame, 14, 27, 4, 5, [110, 118, 132]);
    fillRect(frame, 15, 25, 2, 3, [170, 178, 192]);
    if (this.muzzleFlash > 0) {
      fillRect(frame, 14, 21, 4, 4, [255, 220, 60]);
      setPixel(frame, 15, 22, [255, 255, 255]);
      setPixel(frame, 16, 22, [255, 255, 255]);
    }

    // 5. Top HUD: Health bar (green/red) + remaining imps (amber)
    fillRect(frame, 0, 0, WIDTH, 2, [10, 10, 14]);
    const hpW = Math.max(0, Math.round((this.hp / 100) * 16));
    fillRect(frame, 1, 0, hpW, 2, this.hp > 35 ? [54, 226, 123] : [255, 60, 80]);
    for (let i = 0; i < this.imps.length; i++) {
      fillRect(frame, WIDTH - 2 - i * 3, 0, 2, 2, [255, 176, 0]);
    }

    if (this.imps.length === 0) {
      fillRect(frame, 4, 12, 24, 9, [10, 35, 20]);
      drawRectOutline(frame, 4, 12, 24, 9, [54, 226, 123]);
      drawMiniText(frame, "WIN!", 8, 14, [54, 226, 123]);
    } else if (this.gameOver) {
      fillRect(frame, 4, 12, 24, 9, [40, 0, 10]);
      drawRectOutline(frame, 4, 12, 24, 9, [255, 60, 80]);
      drawMiniText(frame, "GO!", 10, 14, [255, 90, 100]);
    }
  }

  hud(): GameHud {
    return {
      score: this.kills * 100,
      label1: "Health",
      value1: `${Math.ceil(this.hp)}%`,
      label2: "Imps Left",
      value2: String(this.imps.length),
      gameOver: this.gameOver || this.imps.length === 0,
    };
  }
}
