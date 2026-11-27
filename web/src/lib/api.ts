export interface StreamStats {
  submitted: number;
  sent: number;
  dropped: number;
  fps: number;
  latency_ms: number | null;
}

export interface DisplayStatus {
  connection: "disconnected" | "connecting" | "connected" | "lost";
  address: string | null;
  error: string | null;
  mode: string;
  power: boolean;
  brightness: number;
  flipped: boolean;
  frame_encoding: "png" | "diy";
  stream: StreamStats;
}

export interface DiscoveredDevice {
  name: string;
  address: string;
  rssi: number | null;
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, init);
  if (!res.ok) {
    let detail = res.statusText;
    try {
      const body = (await res.json()) as { detail?: string };
      if (body.detail) detail = body.detail;
    } catch {
      // ignore non-json error body
    }
    throw new Error(detail || `HTTP ${res.status}`);
  }
  return (await res.json()) as T;
}

function postJson<T>(path: string, body?: unknown): Promise<T> {
  return request<T>(path, {
    method: "POST",
    headers: body !== undefined ? { "Content-Type": "application/json" } : undefined,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
}

export const api = {
  status: () => request<DisplayStatus>("/api/v1/status"),
  scan: (timeout = 5) => request<{ devices: DiscoveredDevice[] }>(`/api/v1/devices/scan?timeout=${timeout}`),
  connect: (address: string) => postJson<DisplayStatus>("/api/v1/device/connect", { address }),
  disconnect: () => postJson<DisplayStatus>("/api/v1/device/disconnect"),

  power: (on: boolean) => postJson<DisplayStatus>("/api/v1/display/power", { on }),
  brightness: (value: number) => postJson<DisplayStatus>("/api/v1/display/brightness", { value }),
  flip: (flipped: boolean) => postJson<DisplayStatus>("/api/v1/display/flip", { flipped }),
  syncTime: () => postJson<DisplayStatus>("/api/v1/display/time-sync"),

  clock: (payload: { style: number; show_date: boolean; hour24: boolean; color: string }) =>
    postJson<DisplayStatus>("/api/v1/modes/clock", payload),
  countdown: (payload: { action: "start" | "pause" | "restart" | "stop"; minutes?: number; seconds?: number }) =>
    postJson<DisplayStatus>("/api/v1/modes/countdown", payload),
  stopwatch: (action: "reset" | "start" | "pause" | "resume") =>
    postJson<DisplayStatus>("/api/v1/modes/stopwatch", { action }),
  scoreboard: (left: number, right: number) =>
    postJson<DisplayStatus>("/api/v1/modes/scoreboard", { left, right }),
  color: (color: string) => postJson<DisplayStatus>("/api/v1/modes/color", { color }),
  text: (payload: {
    text: string;
    mode: number;
    speed: number;
    color_mode: number;
    color: string;
    background: string | null;
    font_size: number;
  }) => postJson<DisplayStatus>("/api/v1/modes/text", payload),
  image: (file: File, resize: "fit" | "fill" | "stretch", pixelArt: boolean) => {
    const form = new FormData();
    form.append("file", file);
    form.append("resize", resize);
    form.append("pixel_art", String(pixelArt));
    return request<DisplayStatus>("/api/v1/modes/image", { method: "POST", body: form });
  },
};
