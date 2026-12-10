import { useEffect, useRef, useState } from "react";
import { DevicePanel } from "./components/DevicePanel";
import { MatrixPreview } from "./components/MatrixPreview";
import { ClockPanel } from "./features/controls/ClockPanel";
import { MediaPanel } from "./features/controls/MediaPanel";
import { ScoreboardPanel } from "./features/controls/ScoreboardPanel";
import { StreamPanel } from "./features/controls/StreamPanel";
import { SystemBar } from "./features/controls/SystemBar";
import { TextPanel } from "./features/controls/TextPanel";
import { TimersPanel } from "./features/controls/TimersPanel";
import { ArcadePanel } from "./features/arcade/ArcadePanel";
import { SchedulerPanel } from "./features/scheduler/SchedulerPanel";
import { LibraryPanel } from "./features/studio/LibraryPanel";
import { PixelEditor, type LoadedEditorProject } from "./features/studio/PixelEditor";
import { WidgetsPanel } from "./features/widgets/WidgetsPanel";
import { VisualizerPanel } from "./features/visualizer/VisualizerPanel";
import { api } from "./lib/api";
import { useDisplayStream } from "./lib/useDisplayStream";

type TabId =
  | "arcade"
  | "widgets"
  | "visualizer"
  | "clock"
  | "text"
  | "timers"
  | "scoreboard"
  | "media"
  | "editor"
  | "library"
  | "scheduler"
  | "stream";

const TABS: { id: TabId; label: string }[] = [
  { id: "arcade", label: "Arcade" },
  { id: "widgets", label: "Widgets" },
  { id: "visualizer", label: "Audio Viz" },
  { id: "editor", label: "Pixel Editor" },
  { id: "media", label: "Image & GIF" },
  { id: "library", label: "Library" },
  { id: "scheduler", label: "Schedule" },
  { id: "clock", label: "Clock" },
  { id: "text", label: "Text" },
  { id: "timers", label: "Timers" },
  { id: "scoreboard", label: "Score" },
  { id: "stream", label: "Stream Lab" },
];

function playChime() {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new AudioCtx();
    [523.25, 659.25, 783.99].forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.08, ctx.currentTime + idx * 0.16);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + idx * 0.16 + 0.45);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(ctx.currentTime + idx * 0.16);
      osc.stop(ctx.currentTime + idx * 0.16 + 0.5);
    });
  } catch {
    // ignore autoplay restriction
  }
}

export function App() {
  const { frame, status, wsConnected, sendFrame, setStatus } = useDisplayStream();
  const [tab, setTab] = useState<TabId>("visualizer");
  const [ledStyle, setLedStyle] = useState<"led" | "raw">("led");
  const [error, setError] = useState<string | null>(null);
  const [libraryVersion, setLibraryVersion] = useState(0);
  const [loadedProject, setLoadedProject] = useState<LoadedEditorProject | null>(null);
  const lastPomoChimeRef = useRef<number>(0);

  const activeAlarm = status?.active_alarm ?? null;
  const pomoNonce = status?.widget?.pomodoro_chime_nonce ?? 0;
  const pomoChimeEnabled = status?.widget?.pomodoro_chime ?? true;

  useEffect(() => {
    if (pomoNonce > lastPomoChimeRef.current) {
      if (lastPomoChimeRef.current >= 0 && pomoChimeEnabled && pomoNonce > 0) {
        playChime();
      }
      lastPomoChimeRef.current = pomoNonce;
    }
  }, [pomoNonce, pomoChimeEnabled]);

  // Play gentle periodic chime in browser while an alarm with chime=true is active
  useEffect(() => {
    if (!activeAlarm?.chime) return;
    playChime();
    const id = window.setInterval(playChime, 4000);
    return () => window.clearInterval(id);
  }, [activeAlarm?.id, activeAlarm?.chime]);

  const visibleError = error ?? status?.error ?? null;

  return (
    <div className="studio-shell">
      <header className="topbar">
        <div className="brand">
          <div className="brand-mark" aria-hidden="true">
            <span />
            <span />
            <span />
            <span />
          </div>
          <div>
            <h1>APEX PIXEL STUDIO</h1>
            <p>32×32 Local Hardware Console · Arcade, Widgets &amp; Studio</p>
          </div>
        </div>

        <div className="topbar-meta">
          <span className={`pill ${wsConnected ? "pill-live" : "pill-offline"}`}>
            Daemon {wsConnected ? "Live" : "Offline"}
          </span>
          <span className={`pill pill-${status?.connection ?? "disconnected"}`}>
            Panel {status?.connection ?? "disconnected"}
          </span>
        </div>
      </header>

      {activeAlarm && (
        <div className="banner-alarm" role="alert">
          <div>
            <strong>ALARM RINGING: {activeAlarm.name}</strong>
            <span className="card-sub" style={{ marginLeft: 10 }}>
              Visual: {activeAlarm.visual}
            </span>
          </div>
          <div className="row">
            <button
              className="btn btn-accent"
              onClick={async () => {
                const res = await api.scheduler.snoozeAlarm(5);
                setStatus(res.status);
              }}
            >
              Snooze 5m
            </button>
            <button
              className="btn btn-primary"
              onClick={async () => {
                setStatus(await api.scheduler.dismissAlarm());
              }}
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {visibleError && (
        <div className="banner-error" role="alert">
          <span>{visibleError}</span>
          <button className="btn btn-ghost" onClick={() => setError(null)}>
            Dismiss
          </button>
        </div>
      )}

      <main className="layout">
        <div className="col">
          <section className="card stage-card">
            <div className="card-head">
              <div>
                <h2 className="card-title">Virtual 32×32 Matrix</h2>
                <p className="card-sub">
                  Mode: {status?.mode ?? "clock"} · Encoding: {status?.frame_encoding ?? "png"}
                </p>
              </div>
              <div className="segmented">
                <button className={ledStyle === "led" ? "active" : ""} onClick={() => setLedStyle("led")}>
                  LED
                </button>
                <button className={ledStyle === "raw" ? "active" : ""} onClick={() => setLedStyle("raw")}>
                  Raw
                </button>
              </div>
            </div>

            <MatrixPreview frame={frame} ledStyle={ledStyle} />

            <div className="stage-footer">
              <span className="card-sub">32×32 RGB · 1,024 diodes</span>
              <span className="card-sub">
                {status?.connection === "connected" ? "Mirrored to hardware" : "Simulator mode (no panel linked)"}
              </span>
            </div>
          </section>

          <SystemBar status={status} onStatus={setStatus} onError={setError} />
          <DevicePanel status={status} onStatus={setStatus} onError={setError} />
        </div>

        <div className="col">
          <section className="card">
            <nav className="tabs" aria-label="Display modes">
              {TABS.map((t) => (
                <button
                  key={t.id}
                  className={tab === t.id ? "tab active" : "tab"}
                  onClick={() => setTab(t.id)}
                >
                  {t.label}
                </button>
              ))}
            </nav>

            {tab === "arcade" && (
              <ArcadePanel
                status={status}
                wsConnected={wsConnected}
                sendFrame={sendFrame}
                onStatus={setStatus}
                onError={setError}
              />
            )}
            {tab === "widgets" && <WidgetsPanel onStatus={setStatus} onError={setError} />}
            {tab === "visualizer" && (
              <VisualizerPanel
                status={status}
                wsConnected={wsConnected}
                sendFrame={sendFrame}
                onStatus={setStatus}
                onError={setError}
              />
            )}
            {tab === "editor" && (
              <PixelEditor
                loadedProject={loadedProject}
                sendFrame={sendFrame}
                onStatus={setStatus}
                onError={setError}
                onLibraryChanged={() => setLibraryVersion((v) => v + 1)}
              />
            )}
            {tab === "media" && (
              <MediaPanel
                onStatus={setStatus}
                onError={setError}
                onLibraryChanged={() => setLibraryVersion((v) => v + 1)}
              />
            )}
            {tab === "library" && (
              <LibraryPanel
                refreshKey={libraryVersion}
                onStatus={setStatus}
                onError={setError}
                onLoadToEditor={(proj) => {
                  setLoadedProject(proj);
                  setTab("editor");
                }}
              />
            )}
            {tab === "scheduler" && <SchedulerPanel onStatus={setStatus} onError={setError} />}
            {tab === "clock" && <ClockPanel onStatus={setStatus} onError={setError} />}
            {tab === "text" && <TextPanel onStatus={setStatus} onError={setError} />}
            {tab === "timers" && <TimersPanel onStatus={setStatus} onError={setError} />}
            {tab === "scoreboard" && <ScoreboardPanel onStatus={setStatus} onError={setError} />}
            {tab === "stream" && (
              <StreamPanel
                status={status}
                wsConnected={wsConnected}
                sendFrame={sendFrame}
                onStatus={setStatus}
                onError={setError}
              />
            )}
          </section>
        </div>
      </main>
    </div>
  );
}
