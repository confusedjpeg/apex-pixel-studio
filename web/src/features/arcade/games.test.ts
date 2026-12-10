import { describe, expect, it } from "vitest";
import { FRAME_BYTES, createBlankFrame } from "../../lib/frame";
import { BreakoutGame } from "./breakout";
import { MiniDoomGame } from "./doom";
import { PongGame } from "./pong";
import { SpaceShooterGame } from "./shooter";
import { SnakeGame } from "./snake";
import { TetrisGame } from "./tetris";

describe("TetrisGame", () => {
  it("spawns, moves, rotates, hard-drops, and clears completed lines", () => {
    const g = new TetrisGame(42);
    const frame = createBlankFrame();
    g.render(frame);
    expect(frame.length).toBe(FRAME_BYTES);
    expect(frame.some((v) => v > 0)).toBe(true);

    const startX = g.px;
    g.move(-1, 0);
    expect(g.px).toBe(startX - 1);
    g.rotate();

    g.hardDrop();
    expect(g.score).toBeGreaterThan(0);

    // Fill bottom row completely except column 0..3, then lock a horizontal I-piece to clear it
    g.reset();
    for (let x = 4; x < 10; x++) {
      g.board[19][x] = [255, 255, 255];
    }
    g.activeIdx = 0; // I-piece
    g.cells = [[0, 0], [1, 0], [2, 0], [3, 0]];
    g.px = 0;
    g.py = 19;
    g.lock();
    expect(g.lines).toBe(1);
    expect(g.score).toBeGreaterThanOrEqual(100);
  });

  it("deals every piece including the I-piece fairly via 7-bag randomizer", () => {
    const g = new TetrisGame(99);
    const counts = new Array(7).fill(0);
    for (let i = 0; i < 14; i++) {
      counts[g.activeIdx]++;
      g.hardDrop();
      // Keep top rows clear so gameOver never interrupts 14 spawns
      for (let y = 0; y < 8; y++) {
        g.board[y].fill(null);
      }
    }
    expect(counts).toEqual([2, 2, 2, 2, 2, 2, 2]);
  });
});

describe("SpaceShooterGame", () => {
  it("fires bullets and destroys enemies to score points", () => {
    const g = new SpaceShooterGame();
    g.enemies = [{ x: 15, y: 20, vx: 0, vy: 0, hp: 1, color: [255, 0, 0] }];
    g.fire();
    expect(g.bullets.length).toBe(1);

    const held = new Set<string>();
    for (let i = 0; i < 15; i++) {
      g.step(0.02, held);
    }
    expect(g.score).toBe(25);
    expect(g.enemies.length).toBe(0);

    const frame = createBlankFrame();
    g.render(frame);
    expect(frame.length).toBe(FRAME_BYTES);
    expect(frame.some((v) => v > 0)).toBe(true);
  });
});

describe("MiniDoomGame", () => {
  it("renders a 2.5D raycasted scene, enforces wall collision, and shoots imps in sight", () => {
    const g = new MiniDoomGame();
    const frame = createBlankFrame();
    g.render(frame);
    expect(frame.length).toBe(FRAME_BYTES);
    expect(frame.some((v) => v > 50)).toBe(true);

    // Try walking straight back into outer wall (x=0..1, y=0..1)
    g.px = 1.2;
    g.py = 1.5;
    g.angle = Math.PI;
    g.step(0.5, new Set(["ArrowUp"]));
    expect(g.px).toBeGreaterThanOrEqual(1.0);

    // Place an imp directly ahead and shoot it twice to kill it
    g.px = 1.5;
    g.py = 1.5;
    g.angle = 0;
    g.imps = [{ x: 3.5, y: 1.5, hp: 2 }];
    expect(g.shoot()).toBe(true);
    g.step(0.35, new Set());
    expect(g.shoot()).toBe(true);
    expect(g.imps.length).toBe(0);
    expect(g.hud().score).toBe(100);
    expect(g.hud().gameOver).toBe(true);
  });
});

describe("SnakeGame", () => {
  it("eats food to grow & score, and ends on wall collision", () => {
    const g = new SnakeGame(12);
    const startLen = g.segments.length;
    const [hx, hy] = g.segments[0];
    g.food = [hx + 1, hy];
    g.advanceTick();
    expect(g.score).toBe(10);
    expect(g.segments.length).toBe(startLen + 1);

    const frame = createBlankFrame();
    g.render(frame);
    expect(frame.length).toBe(FRAME_BYTES);
    expect(frame.some((v) => v > 0)).toBe(true);

    // Move straight into right wall
    for (let i = 0; i < 40 && !g.gameOver; i++) g.advanceTick();
    expect(g.gameOver).toBe(true);
  });
});

describe("PongGame", () => {
  it("supports AI tracking, 2P mode, and scoring", () => {
    const g = new PongGame(true);
    g.serving = false;
    g.ballY = 8;
    g.vx = 18;
    const beforeAiY = g.rightY;
    g.step(0.2, new Set());
    expect(g.rightY).toBeLessThan(beforeAiY);

    // Ball passes right edge -> P1 scores
    g.ballX = 32.5;
    g.step(0.05, new Set());
    expect(g.leftScore).toBe(1);

    // 2P mode lets ArrowUp move right paddle
    g.setAiEnabled(false);
    const p2Before = g.rightY;
    g.step(0.2, new Set(["ArrowUp"]));
    expect(g.rightY).toBeLessThan(p2Before);

    const frame = createBlankFrame();
    g.render(frame);
    expect(frame.length).toBe(FRAME_BYTES);
  });
});

describe("BreakoutGame", () => {
  it("launches ball, breaks bricks for points, and loses lives on miss", () => {
    const g = new BreakoutGame();
    expect(g.attached).toBe(true);
    g.onKeyDown("Space");
    expect(g.attached).toBe(false);

    // Position ball directly on bottom emerald brick
    const target = g.bricks[g.bricks.length - 1];
    const startCount = g.bricks.length;
    g.ballX = target.x + 1;
    g.ballY = target.y;
    g.vy = -10;
    g.step(0.01, new Set());
    expect(g.bricks.length).toBe(startCount - 1);
    expect(g.score).toBeGreaterThan(0);

    // Miss past bottom
    g.ballY = 33;
    g.step(0.01, new Set());
    expect(g.lives).toBe(2);

    const frame = createBlankFrame();
    g.render(frame);
    expect(frame.length).toBe(FRAME_BYTES);
  });
});
