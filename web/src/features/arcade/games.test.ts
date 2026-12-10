import { describe, expect, it } from "vitest";
import { FRAME_BYTES, createBlankFrame } from "../../lib/frame";
import { MiniDoomGame } from "./doom";
import { SpaceShooterGame } from "./shooter";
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
