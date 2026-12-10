/** HTML5 Gamepad API reader tailored for Bluetooth/USB controllers (e.g., ASUS / Xbox standard mapping). */

export interface GamepadSnapshot {
  connected: boolean;
  id: string;
  activeButtons: number[];
  pressedCodes: Set<string>;
  startPressed: boolean;
}

const DIRECTION_REPEAT_MS = 145;

export function readFirstGamepad(deadzone = 0.35): GamepadSnapshot {
  if (typeof navigator === "undefined" || typeof navigator.getGamepads !== "function") {
    return { connected: false, id: "", activeButtons: [], pressedCodes: new Set(), startPressed: false };
  }
  const pads = navigator.getGamepads();
  const pad = Array.from(pads).find((p): p is Gamepad => p !== null && p.connected);
  if (!pad) {
    return { connected: false, id: "", activeButtons: [], pressedCodes: new Set(), startPressed: false };
  }

  const activeButtons: number[] = [];
  pad.buttons.forEach((b, idx) => {
    if (b.pressed || b.value > 0.5) activeButtons.push(idx);
  });

  const pressedCodes = new Set<string>();
  const ax0 = pad.axes[0] ?? 0;
  const ax1 = pad.axes[1] ?? 0;

  if (pad.buttons[12]?.pressed || ax1 < -deadzone) pressedCodes.add("ArrowUp");
  if (pad.buttons[13]?.pressed || ax1 > deadzone) pressedCodes.add("ArrowDown");
  if (pad.buttons[14]?.pressed || ax0 < -deadzone) pressedCodes.add("ArrowLeft");
  if (pad.buttons[15]?.pressed || ax0 > deadzone) pressedCodes.add("ArrowRight");

  // A / RB / RT -> primary action (Space: Drop / Fire / Shoot / Serve / Launch)
  if (pad.buttons[0]?.pressed || pad.buttons[5]?.pressed || pad.buttons[7]?.pressed) {
    pressedCodes.add("Space");
  }
  // B / X / Y -> secondary action (ArrowUp: Rotate in Tetris)
  if (pad.buttons[1]?.pressed || pad.buttons[2]?.pressed || pad.buttons[3]?.pressed) {
    pressedCodes.add("ArrowUp");
  }

  return {
    connected: true,
    id: pad.id,
    activeButtons,
    pressedCodes,
    startPressed: Boolean(pad.buttons[9]?.pressed),
  };
}

export class GamepadTracker {
  private prevCodes = new Set<string>();
  private prevStart = false;
  private lastRepeat: Record<string, number> = {};

  poll(nowMs: number, onKeyDown: (code: string) => void, onStartToggle: () => void): GamepadSnapshot {
    const snap = readFirstGamepad();
    if (!snap.connected) {
      this.prevCodes.clear();
      this.prevStart = false;
      return snap;
    }

    if (snap.startPressed && !this.prevStart) {
      onStartToggle();
    }
    this.prevStart = snap.startPressed;

    for (const code of snap.pressedCodes) {
      const isDir = code === "ArrowLeft" || code === "ArrowRight" || code === "ArrowDown" || code === "ArrowUp";
      if (!this.prevCodes.has(code)) {
        onKeyDown(code);
        this.lastRepeat[code] = nowMs;
      } else if (isDir && nowMs - (this.lastRepeat[code] ?? 0) >= DIRECTION_REPEAT_MS) {
        onKeyDown(code);
        this.lastRepeat[code] = nowMs;
      }
    }

    this.prevCodes = new Set(snap.pressedCodes);
    return snap;
  }
}
