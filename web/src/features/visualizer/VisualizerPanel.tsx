import { useEffect, useRef, useState } from "react";
import { api, type DisplayStatus, type StreamEncoding } from "../../lib/api";
import { HEIGHT, WIDTH, createBlankFrame } from "../../lib/frame";
import {
  VisualizerRenderer,
  extractBands,
  generateDemoSpectrum,
  type AudioLevels,
  type VizStyle,
  type VizTheme,
} from "./visualizerEngine";

type AudioSource = "demo" | "mic" | "system" | "hardware";

interface Props {
  status: DisplayStatus | null;
  wsConnected: boolean;
  sendFrame: (frame: Uint8Array) => boolean;
  onStatus: (s: DisplayStatus) => void;
  onError: (msg: string | null) => void;
}

export function VisualizerPanel({ status, wsConnected, sendFrame, onStatus, onError }: Props) {
  const [source, setSource] = useState<AudioSource>("demo");
  const [style, setStyle] = useState<VizStyle>("bars");
  const [theme, setTheme] = useState<VizTheme>("amber");
  const [gain, setGain] = useState(1.3);
  const [smoothing, setSmoothing] = useState(0.65);
  const [streamFps, setStreamFps] = useState(15);
  const [running, setRunning] = useState(false);
  const [levels, setLevels] = useState<AudioLevels>({ bass: 0, mid: 0, treble: 0 });
  const [hwScene, setHwScene] = useState(1);
  const [hwSensitivity, setHwSensitivity] = useState(60);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const frameRef = useRef<Uint8Array>(createBlankFrame());
  const rendererRef = useRef(new VisualizerRenderer());

  const audioCtxRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const freqBufRef = useRef<Uint8Array<ArrayBuffer> | null>(null);

  const stopAudio = () => {
    setRunning(false);
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }
    if (audioCtxRef.current) {
      void audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    analyserRef.current = null;
    freqBufRef.current = null;
  };

  useEffect(() => {
    return () => stopAudio();
  }, []);

  useEffect(() => {
    if (analyserRef.current) {
      analyserRef.current.smoothingTimeConstant = smoothing;
    }
  }, [smoothing]);

  const activateHardwareMic = async (scene = hwScene, sensitivity = hwSensitivity) => {
    onError(null);
    stopAudio();
    try {
      onStatus(await api.micSync(scene, sensitivity));
    } catch (err) {
      onError(err instanceof Error ? err.message : "Could not enable panel microphone mode");
    }
  };

  const startVisualizer = async () => {
    onError(null);
    stopAudio();
    rendererRef.current.reset();

    if (source === "hardware") {
      await activateHardwareMic();
      return;
    }

    if (source === "demo") {
      setRunning(true);
      return;
    }

    try {
      let mediaStream: MediaStream;
      if (source === "mic") {
        mediaStream = await navigator.mediaDevices.getUserMedia({ audio: true });
      } else {
        mediaStream = await navigator.mediaDevices.getDisplayMedia({ audio: true, video: true });
        if (mediaStream.getAudioTracks().length === 0) {
          for (const t of mediaStream.getTracks()) t.stop();
          throw new Error("No audio track shared. Pick a tab/screen and check 'Share audio'.");
        }
      }

      const AudioCtx =
        window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new AudioCtx();
      const srcNode = ctx.createMediaStreamSource(mediaStream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      analyser.smoothingTimeConstant = smoothing;
      srcNode.connect(analyser);

      // Automatically stop visualizer if user ends screen/tab sharing from Chrome bar
      const audioTrack = mediaStream.getAudioTracks()[0];
      if (audioTrack) {
        audioTrack.onended = () => stopAudio();
      }

      streamRef.current = mediaStream;
      audioCtxRef.current = ctx;
      analyserRef.current = analyser;
      freqBufRef.current = new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount));
      setRunning(true);
    } catch (err) {
      stopAudio();
      onError(err instanceof Error ? err.message : "Could not open audio stream");
    }
  };

  const drawCanvas = (frame: Uint8Array) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const scale = canvas.width / WIDTH;
    for (let y = 0; y < HEIGHT; y++) {
      for (let x = 0; x < WIDTH; x++) {
        const i = (y * WIDTH + x) * 3;
        ctx.fillStyle = `rgb(${frame[i]},${frame[i + 1]},${frame[i + 2]})`;
        ctx.fillRect(x * scale, y * scale, scale, scale);
      }
    }
  };

  // Draw initial idle frame
  useEffect(() => {
    if (!running && source !== "hardware") {
      rendererRef.current.render(frameRef.current, new Array(32).fill(0), {
        style,
        theme,
        dt: 0.016,
        time: 0,
      });
      drawCanvas(frameRef.current);
      setLevels({ bass: 0, mid: 0, treble: 0 });
    }
  }, [running, source, style, theme]);

  // 60 FPS FFT render + throttled WS streaming
  useEffect(() => {
    if (!running) return;
    let rafId = 0;
    const startMs = performance.now();
    let lastTime = startMs;
    let lastSend = 0;
    let lastMeter = 0;

    const tick = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
      const tSec = (now - startMs) / 1000;
      lastTime = now;

      let bands: number[];
      if (source !== "demo" && analyserRef.current && freqBufRef.current) {
        analyserRef.current.getByteFrequencyData(freqBufRef.current);
        bands = extractBands(freqBufRef.current, 32, gain);
      } else {
        bands = generateDemoSpectrum(tSec, 32).map((v) => Math.min(1, v * (gain / 1.3)));
      }

      const lv = rendererRef.current.render(frameRef.current, bands, {
        style,
        theme,
        dt,
        time: tSec,
      });
      drawCanvas(frameRef.current);

      if (now - lastMeter >= 60) {
        lastMeter = now;
        setLevels(lv);
      }

      if (wsConnected && now - lastSend >= 1000 / streamFps) {
        lastSend = now;
        sendFrame(frameRef.current);
      }

      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [running, source, style, theme, gain, streamFps, wsConnected, sendFrame]);

  const setBleMode = async (mode: StreamEncoding) => {
    onError(null);
    try {
      onStatus(await api.streamMode(mode));
    } catch (e) {
      onError(e instanceof Error ? e.message : "Could not change stream mode");
    }
  };

  const stats = status?.stream;
  const encoding = status?.frame_encoding ?? "delta";
  const deltaFrames = stats?.delta_frames ?? 0;
  const fullFrames = stats?.full_frames ?? 0;
  const totalUploaded = deltaFrames + fullFrames;
  const deltaPct = totalUploaded > 0 ? Math.round((deltaFrames / totalUploaded) * 100) : null;
  const hwActive = status?.mode === "mic_sync";

  return (
    <div className="stack">
      <div className="row" style={{ justifyContent: "space-between" }}>
        <div className="segmented" style={{ flexWrap: "wrap" }}>
          <button
            className={source === "demo" ? "active" : ""}
            onClick={() => {
              if (running) stopAudio();
              setSource("demo");
            }}
          >
            Demo Beat
          </button>
          <button
            className={source === "mic" ? "active" : ""}
            onClick={() => {
              if (running) stopAudio();
              setSource("mic");
            }}
          >
            Microphone
          </button>
          <button
            className={source === "system" ? "active" : ""}
            onClick={() => {
              if (running) stopAudio();
              setSource("system");
            }}
          >
            System / Tab Audio
          </button>
          <button
            className={source === "hardware" ? "active" : ""}
            onClick={() => {
              if (running) stopAudio();
              setSource("hardware");
            }}
          >
            Panel Mic (0ms)
          </button>
        </div>

        {source === "hardware" ? (
          <button className="btn btn-primary" onClick={() => void activateHardwareMic()}>
            {hwActive ? "Update Panel Mic" : "Activate Panel Mic"}
          </button>
        ) : (
          <button
            className={running ? "btn btn-danger" : "btn btn-primary"}
            onClick={() => (running ? stopAudio() : void startVisualizer())}
          >
            {running ? "Stop Visualizer" : "Start Visualizer"}
          </button>
        )}
      </div>

      <p className="card-sub" style={{ margin: 0 }}>
        {source === "hardware"
          ? "Runs directly on the Apex display's built-in hardware microphone with zero Bluetooth latency. Pick any other mode (like Clock) to exit."
          : source === "system"
            ? "Pick a Chrome tab or screen and check 'Share audio' to visualize Spotify/YouTube via high-FPS BLE delta sync."
            : source === "mic"
              ? "Uses your laptop microphone to react live to room music or speakers."
              : "Built-in 124 BPM rhythmic beat for instant hardware & preview testing."}
      </p>

      {source === "hardware" ? (
        <div className="timeline-box stack">
          <div className="row" style={{ justifyContent: "space-between" }}>
            <span className="card-title">Built-in Panel Microphone</span>
            <span className="card-sub">{hwActive ? "Active on panel" : "Idle"}</span>
          </div>

          <div className="field">
            <label>Hardware Scene (1–5)</label>
            <div className="segmented">
              {[1, 2, 3, 4, 5].map((sc) => (
                <button
                  key={sc}
                  className={hwScene === sc ? "active" : ""}
                  onClick={() => {
                    setHwScene(sc);
                    if (hwActive) void activateHardwareMic(sc, hwSensitivity);
                  }}
                >
                  Scene {sc}
                </button>
              ))}
            </div>
          </div>

          <div className="field">
            <label htmlFor="hw-mic-sens">
              <span>Panel Mic Sensitivity</span>
              <strong>{hwSensitivity}%</strong>
            </label>
            <input
              id="hw-mic-sens"
              type="range"
              min={0}
              max={100}
              value={hwSensitivity}
              onChange={(e) => setHwSensitivity(Number(e.target.value))}
              onPointerUp={() => {
                if (hwActive) void activateHardwareMic(hwScene, hwSensitivity);
              }}
            />
          </div>
        </div>
      ) : (
        <div className="arcade-stage">
          <canvas ref={canvasRef} width={256} height={256} className="arcade-canvas" />

          <div className="stack" style={{ flex: 1, minWidth: 200 }}>
            <div className="field">
              <label>Visualizer Mode</label>
              <div className="segmented" style={{ flexWrap: "wrap" }}>
                {(
                  [
                    ["bars", "16-Band Bars"],
                    ["mirror", "Mirror"],
                    ["pulse", "Bass Pulse"],
                    ["matrix", "32-Band"],
                  ] as const
                ).map(([id, label]) => (
                  <button key={id} className={style === id ? "active" : ""} onClick={() => setStyle(id)}>
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div className="field">
              <label>Color Theme</label>
              <div className="segmented" style={{ flexWrap: "wrap" }}>
                {(
                  [
                    ["amber", "Amber"],
                    ["cyber", "Cyber"],
                    ["emerald", "Emerald"],
                    ["fire", "Fire"],
                  ] as const
                ).map(([id, label]) => (
                  <button key={id} className={theme === id ? "active" : ""} onClick={() => setTheme(id)}>
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid-2">
              <div className="field">
                <label>
                  <span>Sensitivity</span>
                  <strong>{gain.toFixed(1)}×</strong>
                </label>
                <input
                  type="range"
                  min={0.5}
                  max={3.0}
                  step={0.1}
                  value={gain}
                  onChange={(e) => setGain(Number(e.target.value))}
                />
              </div>

              <div className="field">
                <label>
                  <span>Smoothing</span>
                  <strong>{Math.round(smoothing * 100)}%</strong>
                </label>
                <input
                  type="range"
                  min={0.1}
                  max={0.9}
                  step={0.05}
                  value={smoothing}
                  onChange={(e) => setSmoothing(Number(e.target.value))}
                />
              </div>
            </div>

            <div className="viz-meters">
              {(
                [
                  ["Bass", levels.bass, "var(--amber)"],
                  ["Mid", levels.mid, "var(--green)"],
                  ["Treble", levels.treble, "var(--blue)"],
                ] as const
              ).map(([label, val, col]) => (
                <div key={label} className="viz-meter-row">
                  <span>{label}</span>
                  <div className="viz-meter-track">
                    <div className="viz-meter-fill" style={{ width: `${Math.round(val * 100)}%`, background: col }} />
                  </div>
                </div>
              ))}
            </div>

            <div className="row" style={{ justifyContent: "space-between" }}>
              <span className="card-sub">
                BLE Mode{stats ? ` · ${stats.fps.toFixed(1)} FPS` : ""}
                {deltaPct !== null ? ` · DELTA ${deltaPct}%` : ""}
              </span>
              <div className="segmented">
                {(["delta", "diy", "png"] as const).map((m) => (
                  <button key={m} className={encoding === m ? "active" : ""} onClick={() => void setBleMode(m)}>
                    {m.toUpperCase()}
                  </button>
                ))}
              </div>
            </div>

            <div className="field">
              <label htmlFor="viz-fps">
                <span>Panel Stream Cap</span>
                <strong>{streamFps} FPS</strong>
              </label>
              <input
                id="viz-fps"
                type="range"
                min={6}
                max={24}
                value={streamFps}
                onChange={(e) => setStreamFps(Number(e.target.value))}
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
