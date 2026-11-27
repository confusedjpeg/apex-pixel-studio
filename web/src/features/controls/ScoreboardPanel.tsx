import { useState } from "react";
import { api, type DisplayStatus } from "../../lib/api";

interface Props {
  onStatus: (s: DisplayStatus) => void;
  onError: (msg: string | null) => void;
}

const clamp = (n: number) => Math.max(0, Math.min(999, n));

export function ScoreboardPanel({ onStatus, onError }: Props) {
  const [left, setLeft] = useState(0);
  const [right, setRight] = useState(0);

  const push = async (l: number, r: number) => {
    const nl = clamp(l);
    const nr = clamp(r);
    setLeft(nl);
    setRight(nr);
    onError(null);
    try {
      onStatus(await api.scoreboard(nl, nr));
    } catch (e) {
      onError(e instanceof Error ? e.message : "Scoreboard update failed");
    }
  };

  return (
    <div className="stack">
      <div className="grid-2">
        <div className="score-box score-left">
          <div className="card-sub">HOME / RED</div>
          <div className="score-val">{left}</div>
          <div className="row" style={{ justifyContent: "center" }}>
            <button className="btn btn-ghost" onClick={() => void push(left - 1, right)}>
              -1
            </button>
            <button className="btn btn-primary" onClick={() => void push(left + 1, right)}>
              +1
            </button>
            <button className="btn btn-accent" onClick={() => void push(left + 5, right)}>
              +5
            </button>
          </div>
        </div>

        <div className="score-box score-right">
          <div className="card-sub">AWAY / BLUE</div>
          <div className="score-val">{right}</div>
          <div className="row" style={{ justifyContent: "center" }}>
            <button className="btn btn-ghost" onClick={() => void push(left, right - 1)}>
              -1
            </button>
            <button className="btn btn-primary" onClick={() => void push(left, right + 1)}>
              +1
            </button>
            <button className="btn btn-accent" onClick={() => void push(left, right + 5)}>
              +5
            </button>
          </div>
        </div>
      </div>

      <div className="row">
        <button className="btn btn-ghost" onClick={() => void push(right, left)}>
          Swap Sides
        </button>
        <button className="btn btn-danger" onClick={() => void push(0, 0)}>
          Reset 0 – 0
        </button>
      </div>
    </div>
  );
}
