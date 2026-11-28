import { useCallback, useEffect, useRef, useState } from "react";
import type { DisplayStatus } from "./api";
import { FRAME_BYTES, createBlankFrame } from "./frame";

export interface StreamHook {
  frame: Uint8Array;
  status: DisplayStatus | null;
  wsConnected: boolean;
  sendFrame: (frame: Uint8Array) => boolean;
  setStatus: (status: DisplayStatus) => void;
}

export function useDisplayStream(): StreamHook {
  const [frame, setFrame] = useState<Uint8Array>(() => createBlankFrame());
  const [status, setStatus] = useState<DisplayStatus | null>(null);
  const [wsConnected, setWsConnected] = useState(false);
  const wsRef = useRef<WebSocket | null>(null);

  useEffect(() => {
    let closed = false;
    let timer: number | undefined;

    const open = () => {
      if (closed) return;
      const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
      const ws = new WebSocket(`${proto}//${window.location.host}/ws/stream`);
      ws.binaryType = "arraybuffer";
      wsRef.current = ws;

      ws.onopen = () => {
        if (closed || wsRef.current !== ws) return;
        setWsConnected(true);
      };
      ws.onclose = () => {
        if (wsRef.current === ws) {
          wsRef.current = null;
          setWsConnected(false);
        }
        if (!closed) {
          timer = window.setTimeout(open, 1200);
        }
      };
      ws.onmessage = (ev) => {
        if (closed || wsRef.current !== ws) return;
        if (typeof ev.data === "string") {
          try {
            const msg = JSON.parse(ev.data) as { type: string; status?: DisplayStatus };
            if (msg.type === "status" && msg.status) {
              setStatus(msg.status);
            }
          } catch {
            // ignore malformed JSON
          }
        } else if (ev.data instanceof ArrayBuffer && ev.data.byteLength === FRAME_BYTES) {
          setFrame(new Uint8Array(ev.data));
        }
      };
    };

    open();
    return () => {
      closed = true;
      if (timer) window.clearTimeout(timer);
      const current = wsRef.current;
      if (current) {
        current.onopen = null;
        current.onclose = null;
        current.onmessage = null;
        current.close();
        wsRef.current = null;
      }
    };
  }, []);

  const sendFrame = useCallback((next: Uint8Array): boolean => {
    const ws = wsRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN || next.byteLength !== FRAME_BYTES) {
      return false;
    }
    ws.send(next);
    return true;
  }, []);

  return { frame, status, wsConnected, sendFrame, setStatus };
}
