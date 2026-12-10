import { useEffect, useRef, useState } from "react";
import { api, type DisplayStatus, type WidgetsState } from "../../lib/api";

type WidgetTab = "now_playing" | "weather" | "pomodoro";

const QUICK_CITIES = ["Bengaluru", "Mumbai", "London", "Tokyo", "New York"];

function formatSec(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${String(m).padStart(2, "0")}:${String(rem).padStart(2, "0")}`;
}

interface Props {
  onStatus: (s: DisplayStatus) => void;
  onError: (msg: string | null) => void;
}

export function WidgetsPanel({ onStatus, onError }: Props) {
  const [sub, setSub] = useState<WidgetTab>("now_playing");
  const [state, setState] = useState<WidgetsState | null>(null);
  const [busy, setBusy] = useState(false);

  // Now Playing options
  const [npStyle, setNpStyle] = useState<"album_art" | "album_eq">("album_art");

  // Weather options
  const [city, setCity] = useState("Bengaluru");
  const [unit, setUnit] = useState<"C" | "F">("C");

  // Pomodoro options
  const [focusMin, setFocusMin] = useState(25);
  const [shortMin, setShortMin] = useState(5);
  const [longMin, setLongMin] = useState(15);
  const [chime, setChime] = useState(true);
  const syncedOnceRef = useRef(false);

  const load = async () => {
    try {
      const w = await api.widgets.get();
      setState(w);
      if (!syncedOnceRef.current) {
        syncedOnceRef.current = true;
        setNpStyle(w.now_playing.style);
        setCity(w.weather.city || "Bengaluru");
        setUnit(w.weather.unit || "C");
        setFocusMin(w.pomodoro.focus_min);
        setShortMin(w.pomodoro.short_break_min);
        setLongMin(w.pomodoro.long_break_min);
        setChime(w.pomodoro.chime);
      }
    } catch (e) {
      onError(e instanceof Error ? e.message : "Could not load widgets");
    }
  };

  useEffect(() => {
    void load();
    const id = window.setInterval(() => void load(), 1500);
    return () => window.clearInterval(id);
  }, []);

  const runAction = async (fn: () => Promise<{ widgets: WidgetsState; status: DisplayStatus }>) => {
    setBusy(true);
    onError(null);
    try {
      const res = await fn();
      setState(res.widgets);
      onStatus(res.status);
    } catch (e) {
      onError(e instanceof Error ? e.message : "Widget action failed");
    } finally {
      setBusy(false);
    }
  };

  const active = state?.active ?? "none";
  const track = state?.now_playing.track ?? null;
  const artB64 = state?.now_playing.art_b64 ?? null;
  const wx = state?.weather.data ?? null;
  const pomo = state?.pomodoro;

  return (
    <div className="stack">
      <div className="row" style={{ justifyContent: "space-between" }}>
        <div className="segmented">
          <button className={sub === "now_playing" ? "active" : ""} onClick={() => setSub("now_playing")}>
            {active === "now_playing" ? "● " : ""}Spotify / Media
          </button>
          <button className={sub === "weather" ? "active" : ""} onClick={() => setSub("weather")}>
            {active === "weather" ? "● " : ""}Weather
          </button>
          <button className={sub === "pomodoro" ? "active" : ""} onClick={() => setSub("pomodoro")}>
            {active === "pomodoro" ? "● " : ""}Pomodoro
          </button>
        </div>

        {active !== "none" && (
          <button
            className="btn btn-danger"
            disabled={busy}
            onClick={() => void runAction(() => api.widgets.stop())}
          >
            Stop Widget
          </button>
        )}
      </div>

      {/* Spotify / Windows Now Playing */}
      {sub === "now_playing" && (
        <div className="stack">
          <p className="card-sub" style={{ margin: 0 }}>
            Reads Windows Media Controls directly (Spotify, Chrome, YouTube Music) — zero API keys or login required.
          </p>

          <div className="widget-hero">
            <div className="widget-art-wrap">
              {artB64 ? (
                <img src={`data:image/png;base64,${artB64}`} alt="Album cover" className="widget-art" />
              ) : (
                <div className="widget-art widget-art-empty">♪</div>
              )}
            </div>

            <div className="stack" style={{ flex: 1, minWidth: 180, gap: 6 }}>
              <div className="row" style={{ justifyContent: "space-between" }}>
                <span className="card-title">{track ? track.title : "Waiting for audio…"}</span>
                {track && (
                  <span className={`pill ${track.is_playing ? "pill-live" : ""}`}>
                    {track.is_playing ? "Playing" : "Paused"}
                  </span>
                )}
              </div>
              <div className="card-sub">
                {track ? `${track.artist}${track.album ? ` · ${track.album}` : ""} (${track.source})` : "Play a track in Spotify or your browser"}
              </div>
            </div>
          </div>

          <div className="row" style={{ justifyContent: "space-between" }}>
            <div className="segmented">
              <button
                className={npStyle === "album_art" ? "active" : ""}
                onClick={() => {
                  setNpStyle("album_art");
                  if (active === "now_playing") void runAction(() => api.widgets.startNowPlaying("album_art"));
                }}
              >
                Full Cover
              </button>
              <button
                className={npStyle === "album_eq" ? "active" : ""}
                onClick={() => {
                  setNpStyle("album_eq");
                  if (active === "now_playing") void runAction(() => api.widgets.startNowPlaying("album_eq"));
                }}
              >
                Cover + EQ Bars
              </button>
            </div>

            <button
              className="btn btn-primary"
              disabled={busy}
              onClick={() => void runAction(() => api.widgets.startNowPlaying(npStyle))}
            >
              {active === "now_playing" ? "Apply Layout" : "Start on Panel"}
            </button>
          </div>
        </div>
      )}

      {/* Animated Weather */}
      {sub === "weather" && (
        <div className="stack">
          <form
            className="row"
            onSubmit={(e) => {
              e.preventDefault();
              void runAction(() => api.widgets.startWeather(city, unit));
            }}
          >
            <input
              className="input"
              value={city}
              onChange={(e) => setCity(e.target.value)}
              placeholder="City name (e.g. Bengaluru, London)…"
            />
            <div className="segmented">
              <button
                type="button"
                className={unit === "C" ? "active" : ""}
                onClick={() => {
                  setUnit("C");
                  if (active === "weather") void runAction(() => api.widgets.startWeather(city, "C"));
                }}
              >
                °C
              </button>
              <button
                type="button"
                className={unit === "F" ? "active" : ""}
                onClick={() => {
                  setUnit("F");
                  if (active === "weather") void runAction(() => api.widgets.startWeather(city, "F"));
                }}
              >
                °F
              </button>
            </div>
            <button className="btn btn-primary" type="submit" disabled={busy || !city.trim()}>
              {busy ? "Loading…" : active === "weather" ? "Update Weather" : "Start Weather"}
            </button>
          </form>

          <div className="row">
            {QUICK_CITIES.map((c) => (
              <button
                key={c}
                type="button"
                className="btn btn-ghost"
                style={{ padding: "4px 9px", fontSize: 11 }}
                onClick={() => {
                  setCity(c);
                  void runAction(() => api.widgets.startWeather(c, unit));
                }}
              >
                {c}
              </button>
            ))}
          </div>

          {wx && (
            <div className="timeline-box stack">
              <div className="row" style={{ justifyContent: "space-between" }}>
                <div>
                  <div className="card-title">
                    {wx.city}
                    {wx.country ? `, ${wx.country}` : ""}
                  </div>
                  <div className="card-sub">
                    {wx.label} · {wx.is_day ? "Day" : "Night"} · Updated {wx.fetched_at}
                  </div>
                </div>
                <strong className="pomo-clock" style={{ fontSize: 22 }}>
                  {wx.temp_display}
                </strong>
              </div>
              <div className="row" style={{ justifyContent: "space-between" }}>
                <span className="card-sub">
                  {wx.humidity != null ? `Humidity ${wx.humidity}%` : ""}
                  {wx.wind_kmh != null ? ` · Wind ${wx.wind_kmh} km/h` : ""}
                </span>
                <button
                  className="btn btn-ghost"
                  style={{ padding: "5px 9px", fontSize: 11 }}
                  disabled={busy}
                  onClick={() => void runAction(() => api.widgets.refreshWeather())}
                >
                  Refresh Now
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Pomodoro Focus Overlay */}
      {sub === "pomodoro" && (
        <div className="stack">
          <div className="timeline-box stack" style={{ alignItems: "center", textAlign: "center" }}>
            <span className={`pill ${pomo?.running ? "pill-live" : ""}`}>
              {(pomo?.phase ?? "focus").replace("_", " ").toUpperCase()}
            </span>

            <div className="pomo-clock">{formatSec(pomo?.remaining_sec ?? focusMin * 60)}</div>

            <div className="pomo-dots" title="Completed focus sessions">
              {Array.from({ length: pomo?.sessions_before_long ?? 4 }).map((_, idx) => {
                const count = pomo?.completed_sessions ?? 0;
                const lit = idx < (count % (pomo?.sessions_before_long ?? 4));
                return <span key={idx} className={lit ? "pomo-dot lit" : "pomo-dot"} />;
              })}
            </div>

            <div className="row" style={{ justifyContent: "center" }}>
              {pomo?.running ? (
                <button
                  className="btn btn-accent"
                  disabled={busy}
                  onClick={() => void runAction(() => api.widgets.pomodoroAction("pause"))}
                >
                  Pause
                </button>
              ) : (
                <button
                  className="btn btn-primary"
                  disabled={busy}
                  onClick={() =>
                    void runAction(() =>
                      api.widgets.pomodoroAction(
                        pomo && pomo.remaining_sec < pomo.total_sec ? "resume" : "start",
                      ),
                    )
                  }
                >
                  {pomo && pomo.remaining_sec < pomo.total_sec ? "Resume" : "Start"}
                </button>
              )}
              <button
                className="btn btn-ghost"
                disabled={busy}
                onClick={() => void runAction(() => api.widgets.pomodoroAction("skip"))}
              >
                Skip Phase
              </button>
              <button
                className="btn btn-ghost"
                disabled={busy}
                onClick={() => void runAction(() => api.widgets.pomodoroAction("reset"))}
              >
                Reset
              </button>
            </div>
          </div>

          <div className="grid-2">
            <div className="field">
              <label>
                <span>Focus</span>
                <strong>{focusMin} min</strong>
              </label>
              <input
                type="range"
                min={5}
                max={60}
                step={5}
                value={focusMin}
                onChange={(e) => setFocusMin(Number(e.target.value))}
              />
            </div>

            <div className="field">
              <label>
                <span>Short / Long Break</span>
                <strong>
                  {shortMin}m / {longMin}m
                </strong>
              </label>
              <div className="row">
                <input
                  type="range"
                  min={1}
                  max={20}
                  value={shortMin}
                  onChange={(e) => setShortMin(Number(e.target.value))}
                />
                <input
                  type="range"
                  min={5}
                  max={45}
                  step={5}
                  value={longMin}
                  onChange={(e) => setLongMin(Number(e.target.value))}
                />
              </div>
            </div>
          </div>

          <div className="row" style={{ justifyContent: "space-between" }}>
            <label className="row" style={{ cursor: "pointer" }}>
              <input type="checkbox" checked={chime} onChange={(e) => setChime(e.target.checked)} />
              <span>Play chime when phase completes</span>
            </label>
            <button
              className="btn btn-ghost"
              disabled={busy}
              onClick={() =>
                void runAction(() =>
                  api.widgets.pomodoroConfig({
                    focus_min: focusMin,
                    short_break_min: shortMin,
                    long_break_min: longMin,
                    sessions_before_long: 4,
                    chime,
                  }),
                )
              }
            >
              Save Durations
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
