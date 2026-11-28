import { useState } from "react";
import { DevicePanel } from "./components/DevicePanel";
import { MatrixPreview } from "./components/MatrixPreview";
import { ClockPanel } from "./features/controls/ClockPanel";
import { MediaPanel } from "./features/controls/MediaPanel";
import { ScoreboardPanel } from "./features/controls/ScoreboardPanel";
import { StreamPanel } from "./features/controls/StreamPanel";
import { SystemBar } from "./features/controls/SystemBar";
import { TextPanel } from "./features/controls/TextPanel";
import { TimersPanel } from "./features/controls/TimersPanel";
import { LibraryPanel } from "./features/studio/LibraryPanel";
import { PixelEditor, type LoadedEditorProject } from "./features/studio/PixelEditor";
import { useDisplayStream } from "./lib/useDisplayStream";

type TabId = "clock" | "text" | "timers" | "scoreboard" | "media" | "editor" | "library" | "stream";

const TABS: { id: TabId; label: string }[] = [
  { id: "editor", label: "Pixel Editor" },
  { id: "media", label: "Image & GIF" },
  { id: "library", label: "Library" },
  { id: "clock", label: "Clock" },
  { id: "text", label: "Text" },
  { id: "timers", label: "Timers" },
  { id: "scoreboard", label: "Score" },
  { id: "stream", label: "Stream Lab" },
];

export function App() {
  const { frame, status, wsConnected, sendFrame, setStatus } = useDisplayStream();
  const [tab, setTab] = useState<TabId>("editor");
  const [ledStyle, setLedStyle] = useState<"led" | "raw">("led");
  const [error, setError] = useState<string | null>(null);
  const [libraryVersion, setLibraryVersion] = useState(0);
  const [loadedProject, setLoadedProject] = useState<LoadedEditorProject | null>(null);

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
            <p>32×32 Local Hardware Console · Art &amp; Animation Lab</p>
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
            {tab === "clock" && <ClockPanel onStatus={setStatus} onError={setError} />}
            {tab === "text" && <TextPanel onStatus={setStatus} onError={setError} />}
            {tab === "timers" && <TimersPanel onStatus={setStatus} onError={setError} />}
            {tab === "scoreboard" && <ScoreboardPanel onStatus={setStatus} onError={setError} />}
            {tab === "stream" && (
              <StreamPanel status={status} wsConnected={wsConnected} sendFrame={sendFrame} />
            )}
          </section>
        </div>
      </main>
    </div>
  );
}
