export type StreamEncoding = "delta" | "diy" | "png";

export interface StreamStats {
  submitted: number;
  sent: number;
  dropped: number;
  delta_frames?: number;
  full_frames?: number;
  skipped_frames?: number;
  last_changed_pixels?: number | null;
  fps: number;
  latency_ms: number | null;
}

export interface ActiveAlarm {
  id: string;
  name: string;
  visual: "sunrise" | "flash" | "pulse";
  color: string;
  chime: boolean;
  started_at: string;
}

export interface WidgetSummary {
  active: "none" | "now_playing" | "weather" | "pomodoro";
  pomodoro_chime_nonce: number;
  pomodoro_chime: boolean;
}

export interface TrackInfo {
  title: string;
  artist: string;
  album: string;
  source: string;
  is_playing: boolean;
  has_art: boolean;
}

export interface WeatherSnapshot {
  city: string;
  country: string;
  temp: number;
  temp_display: string;
  unit: "C" | "F";
  weather_code: number;
  condition: string;
  label: string;
  is_day: boolean;
  humidity: number | null;
  wind_kmh: number | null;
  fetched_at: string;
}

export interface PomodoroState {
  focus_min: number;
  short_break_min: number;
  long_break_min: number;
  sessions_before_long: number;
  chime: boolean;
  phase: "focus" | "short_break" | "long_break";
  remaining_sec: number;
  total_sec: number;
  running: boolean;
  completed_sessions: number;
  chime_nonce: number;
}

export interface WidgetsState {
  active: "none" | "now_playing" | "weather" | "pomodoro";
  now_playing: {
    style: "album_art" | "album_eq";
    track: TrackInfo | null;
    art_b64: string | null;
  };
  weather: {
    city: string;
    unit: "C" | "F";
    data: WeatherSnapshot | null;
    error: string | null;
  };
  pomodoro: PomodoroState;
}

export interface DisplayStatus {
  connection: "disconnected" | "connecting" | "connected" | "lost";
  address: string | null;
  last_address?: string | null;
  error: string | null;
  mode: string;
  power: boolean;
  brightness: number;
  flipped: boolean;
  frame_encoding: StreamEncoding;
  stream: StreamStats;
  active_alarm?: ActiveAlarm | null;
  widget?: WidgetSummary;
}

export type ScheduleActionType = "clock" | "text" | "color" | "asset" | "brightness" | "power";

export interface ScheduleRule {
  id: string;
  name: string;
  enabled: boolean;
  time_hhmm: string;
  days: number[];
  action_type: ScheduleActionType;
  payload: Record<string, unknown>;
  brightness: number | null;
}

export interface AlarmItem {
  id: string;
  name: string;
  enabled: boolean;
  time_hhmm: string;
  days: number[];
  visual: "sunrise" | "flash" | "pulse";
  color: string;
  duration_sec: number;
  chime: boolean;
}

export interface DiscoveredDevice {
  name: string;
  address: string;
  rssi: number | null;
}

export interface AssetMeta {
  id: string;
  name: string;
  kind: "image" | "animation";
  frame_count: number;
  frame_ms: number;
  size_bytes: number;
  created_at: string;
  filename: string;
}

export interface MediaTuning {
  resize: "fit" | "fill" | "stretch";
  pixelArt: boolean;
  dither: "none" | "floyd_steinberg" | "bayer";
  gamma: number;
  contrast: number;
  saturation: number;
  colors: number;
  maxFrames: number;
  saveName?: string;
}

export interface MediaPreviewResult {
  kind: "image" | "animation";
  frame_count: number;
  size_bytes: number;
  preview_b64: string;
  mime: string;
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
  micSync: (scene: number, sensitivity: number) =>
    postJson<DisplayStatus>("/api/v1/modes/mic-sync", { scene, sensitivity }),
  micSync: (scene: number, sensitivity: number) =>
    postJson<DisplayStatus>("/api/v1/modes/mic-sync", { scene, sensitivity }),
  micSync: (scene: number, sensitivity: number) =>
    postJson<DisplayStatus>("/api/v1/modes/mic-sync", { scene, sensitivity }),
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
  image: (file: File, tuning: MediaTuning) => {
    const form = new FormData();
    form.append("file", file);
    form.append("resize", tuning.resize);
    form.append("pixel_art", String(tuning.pixelArt));
    form.append("dither", tuning.dither);
    form.append("gamma", String(tuning.gamma));
    form.append("contrast", String(tuning.contrast));
    form.append("saturation", String(tuning.saturation));
    form.append("colors", String(tuning.colors));
    form.append("max_frames", String(tuning.maxFrames));
    if (tuning.saveName?.trim()) form.append("save_name", tuning.saveName.trim());
    return request<DisplayStatus>("/api/v1/modes/image", { method: "POST", body: form });
  },
  mediaPreview: (file: File, tuning: MediaTuning) => {
    const form = new FormData();
    form.append("file", file);
    form.append("resize", tuning.resize);
    form.append("pixel_art", String(tuning.pixelArt));
    form.append("dither", tuning.dither);
    form.append("gamma", String(tuning.gamma));
    form.append("contrast", String(tuning.contrast));
    form.append("saturation", String(tuning.saturation));
    form.append("colors", String(tuning.colors));
    form.append("max_frames", String(tuning.maxFrames));
    return request<MediaPreviewResult>("/api/v1/media/preview", { method: "POST", body: form });
  },
  studioFrames: (payload: {
    name: string;
    frames_b64: string[];
    frame_ms: number;
    push: boolean;
    save: boolean;
  }) => postJson<{ status: DisplayStatus; asset: AssetMeta | null }>("/api/v1/studio/frames", payload),
  library: {
    list: () => request<{ assets: AssetMeta[] }>("/api/v1/library"),
    frames: (id: string) =>
      request<{ asset: AssetMeta; frame_ms: number; frames_b64: string[] }>(`/api/v1/library/${id}/frames`),
    push: (id: string) => postJson<DisplayStatus>(`/api/v1/library/${id}/push`),
    remove: (id: string) => request<{ deleted: string }>(`/api/v1/library/${id}`, { method: "DELETE" }),
  },
  scheduler: {
    get: () =>
      request<{ rules: ScheduleRule[]; alarms: AlarmItem[]; active_alarm: ActiveAlarm | null }>("/api/v1/scheduler"),
    createRule: (payload: Omit<ScheduleRule, "id">) =>
      postJson<{ rule: ScheduleRule }>("/api/v1/scheduler/rules", payload),
    updateRule: (id: string, payload: Omit<ScheduleRule, "id">) =>
      request<{ rule: ScheduleRule }>(`/api/v1/scheduler/rules/${id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      }),
    updateRule: (id: string, payload: Omit<ScheduleRule, "id">) =>
      request<{ rule: ScheduleRule }>(`/api/v1/scheduler/rules/${id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      }),
    updateRule: (id: string, payload: Omit<ScheduleRule, "id">) =>
      request<{ rule: ScheduleRule }>(`/api/v1/scheduler/rules/${id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      }),
    toggleRule: (id: string, enabled: boolean) =>
      request<{ rule: ScheduleRule }>(`/api/v1/scheduler/rules/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ enabled }),
      }),
    triggerRule: (id: string) => postJson<DisplayStatus>(`/api/v1/scheduler/rules/${id}/trigger`),
    deleteRule: (id: string) => request<{ deleted: string }>(`/api/v1/scheduler/rules/${id}`, { method: "DELETE" }),
    applyTemplate: (name: "workday" | "sleep_dim") =>
      postJson<{ rules: ScheduleRule[] }>(`/api/v1/scheduler/templates/${name}`),
    createAlarm: (payload: Omit<AlarmItem, "id">) =>
      postJson<{ alarm: AlarmItem }>("/api/v1/scheduler/alarms", payload),
    updateAlarm: (id: string, payload: Omit<AlarmItem, "id">) =>
      request<{ alarm: AlarmItem }>(`/api/v1/scheduler/alarms/${id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      }),
    updateAlarm: (id: string, payload: Omit<AlarmItem, "id">) =>
      request<{ alarm: AlarmItem }>(`/api/v1/scheduler/alarms/${id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      }),
    updateAlarm: (id: string, payload: Omit<AlarmItem, "id">) =>
      request<{ alarm: AlarmItem }>(`/api/v1/scheduler/alarms/${id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      }),
    toggleAlarm: (id: string, enabled: boolean) =>
      request<{ alarm: AlarmItem }>(`/api/v1/scheduler/alarms/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ enabled }),
      }),
    triggerAlarm: (id: string) => postJson<DisplayStatus>(`/api/v1/scheduler/alarms/${id}/trigger`),
    deleteAlarm: (id: string) => request<{ deleted: string }>(`/api/v1/scheduler/alarms/${id}`, { method: "DELETE" }),
    dismissAlarm: () => postJson<DisplayStatus>("/api/v1/scheduler/alarms/dismiss"),
    snoozeAlarm: (minutes = 5) =>
      postJson<{ status: DisplayStatus; snoozed_alarm: AlarmItem | null }>("/api/v1/scheduler/alarms/snooze", {
        minutes,
      }),
  },
  streamMode: (mode: StreamEncoding) => postJson<DisplayStatus>("/api/v1/stream/mode", { mode }),
  widgets: {
    get: () => request<WidgetsState>("/api/v1/widgets"),
    stop: () => postJson<{ widgets: WidgetsState; status: DisplayStatus }>("/api/v1/widgets/stop"),
    startNowPlaying: (style: "album_art" | "album_eq") =>
      postJson<{ widgets: WidgetsState; status: DisplayStatus }>("/api/v1/widgets/now-playing/start", { style }),
    startWeather: (city: string, unit: "C" | "F") =>
      postJson<{ widgets: WidgetsState; status: DisplayStatus }>("/api/v1/widgets/weather/start", { city, unit }),
    refreshWeather: () =>
      postJson<{ widgets: WidgetsState; status: DisplayStatus }>("/api/v1/widgets/weather/refresh"),
    pomodoroConfig: (payload: {
      focus_min: number;
      short_break_min: number;
      long_break_min: number;
      sessions_before_long: number;
      chime: boolean;
    }) => postJson<{ widgets: WidgetsState; status: DisplayStatus }>("/api/v1/widgets/pomodoro/config", payload),
    pomodoroAction: (action: "start" | "pause" | "resume" | "skip" | "reset") =>
      postJson<{ widgets: WidgetsState; status: DisplayStatus }>("/api/v1/widgets/pomodoro/action", { action }),
  },
};
