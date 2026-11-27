import { useEffect, useRef } from "react";
import { HEIGHT, WIDTH } from "../lib/frame";

interface MatrixPreviewProps {
  frame: Uint8Array;
  ledStyle: "led" | "raw";
  size?: number;
}

export function MatrixPreview({ frame, ledStyle, size = 352 }: MatrixPreviewProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const pitch = size / WIDTH;
    ctx.fillStyle = "#060709";
    ctx.fillRect(0, 0, size, size);

    if (ledStyle === "raw") {
      for (let y = 0; y < HEIGHT; y++) {
        for (let x = 0; x < WIDTH; x++) {
          const i = (y * WIDTH + x) * 3;
          ctx.fillStyle = `rgb(${frame[i]},${frame[i + 1]},${frame[i + 2]})`;
          ctx.fillRect(x * pitch, y * pitch, Math.ceil(pitch), Math.ceil(pitch));
        }
      }
      return;
    }

    const radius = pitch * 0.38;
    for (let y = 0; y < HEIGHT; y++) {
      for (let x = 0; x < WIDTH; x++) {
        const i = (y * WIDTH + x) * 3;
        const r = frame[i];
        const g = frame[i + 1];
        const b = frame[i + 2];
        const cx = x * pitch + pitch * 0.5;
        const cy = y * pitch + pitch * 0.5;

        const lum = r + g + b;
        if (lum === 0) {
          ctx.fillStyle = "#12141a";
          ctx.beginPath();
          ctx.arc(cx, cy, radius * 0.88, 0, Math.PI * 2);
          ctx.fill();
          continue;
        }

        // soft LED bloom
        ctx.fillStyle = `rgba(${r},${g},${b},0.22)`;
        ctx.beginPath();
        ctx.arc(cx, cy, pitch * 0.52, 0, Math.PI * 2);
        ctx.fill();

        // bright diode core
        ctx.fillStyle = `rgb(${r},${g},${b})`;
        ctx.beginPath();
        ctx.arc(cx, cy, radius, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }, [frame, ledStyle, size]);

  return (
    <div className="matrix-bezel">
      <div className="matrix-screen">
        <canvas ref={canvasRef} width={size} height={size} className="matrix-canvas" />
      </div>
    </div>
  );
}
