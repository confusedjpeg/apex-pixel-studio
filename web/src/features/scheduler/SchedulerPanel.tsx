import { useEffect, useState } from "react";
import {
  api,
  type AlarmItem,
  type AssetMeta,
  type DisplayStatus,
  type ScheduleActionType,
  type ScheduleRule,
} from "../../lib/api";

const DAY_LABELS = ["M", "T", "W", "T", "F", "S", "S"];
const ALL_DAYS = [0, 1, 2, 3, 4, 5, 6];

function hhmmToPercent(hhmm: string): number {
  const [h, m] = hhmm.split(":").map(Number);
  return (((h || 0) * 60 + (m || 0)) / 1440) * 100;
}

function formatDays(days: number[], oneShotLabel = "Every day"): string {
  if (days.length === 0) return oneShotLabel;
  if (days.length === 7) return "Every day";
  if (days.join(",") === "0,1,2,3,4") return "Weekdays";
  if (days.join(",") === "5,6") return "Weekends";
  return days.map((d) => ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"][d]).join(", ");
}

interface Props {
  onStatus: (s: DisplayStatus) => void;
  onError: (msg: string | null) => void;
}

export function SchedulerPanel({ onStatus, onError }: Props) {
  const [rules, setRules] = useState<ScheduleRule[]>([]);
  const [alarms, setAlarms] = useState<AlarmItem[]>([]);
  const [assets, setAssets] = useState<AssetMeta[]>([]);
  const [subTab, setSubTab] = useState<"routines" | "alarms">("routines");
  const [nowPct, setNowPct] = useState(() => {
    const d = new Date();
    return ((d.getHours() * 60 + d.getMinutes()) / 1440) * 100;
  });

  // Routine form state (shared for create & edit)
  const [editingRuleId, setEditingRuleId] = useState<string | null>(null);
  const [editingRuleEnabled, setEditingRuleEnabled] = useState(true);
  const [rName, setRName] = useState("Morning Clock");
  const [rTime, setRTime] = useState("08:00");
  const [rDays, setRDays] = useState<number[]>(ALL_DAYS);
  const [rAction, setRAction] = useState<ScheduleActionType>("clock");
  const [rColor, setRColor] = useState("#ffb000");
  const [rText, setRText] = useState("FOCUS TIME");
  const [rPowerOn, setRPowerOn] = useState(false);
  const [rBrightness, setRBrightness] = useState(75);
  const [rAssetId, setRAssetId] = useState("");

  // Alarm form state (shared for create & edit)
  const [editingAlarmId, setEditingAlarmId] = useState<string | null>(null);
  const [editingAlarmEnabled, setEditingAlarmEnabled] = useState(true);
  const [aName, setAName] = useState("Wake Up");
  const [aTime, setATime] = useState("07:30");
  const [aDays, setADays] = useState<number[]>([]);
  const [aVisual, setAVisual] = useState<"sunrise" | "flash" | "pulse">("sunrise");
  const [aColor, setAColor] = useState("#ffb000");
  const [aDuration, setADuration] = useState(60);
  const [aChime, setAChime] = useState(true);

  const reload = async () => {
    try {
      const [sched, lib] = await Promise.all([api.scheduler.get(), api.library.list()]);
      setRules(sched.rules);
      setAlarms(sched.alarms);
      setAssets(lib.assets);
      if (!rAssetId && lib.assets[0]) setRAssetId(lib.assets[0].id);
    } catch (e) {
      onError(e instanceof Error ? e.message : "Could not load scheduler");
    }
  };

  useEffect(() => {
    void reload();
    const id = window.setInterval(() => {
      const d = new Date();
      setNowPct(((d.getHours() * 60 + d.getMinutes()) / 1440) * 100);
    }, 30_000);
    return () => window.clearInterval(id);
  }, []);

  const toggleDay = (list: number[], setList: (v: number[]) => void, day: number) => {
    setList(list.includes(day) ? list.filter((d) => d !== day) : [...list, day].sort());
  };

  const cancelEditRule = () => {
    setEditingRuleId(null);
    setEditingRuleEnabled(true);
    setRName("Morning Clock");
    setRTime("08:00");
    setRDays(ALL_DAYS);
    setRAction("clock");
    setRColor("#ffb000");
    setRText("FOCUS TIME");
    setRPowerOn(false);
    setRBrightness(75);
  };

  const startEditRule = (r: ScheduleRule) => {
    setSubTab("routines");
    setEditingRuleId(r.id);
    setEditingRuleEnabled(r.enabled);
    setRName(r.name);
    setRTime(r.time_hhmm);
    setRDays([...r.days]);
    setRAction(r.action_type);
    const p = r.payload ?? {};
    if (typeof p.color === "string") setRColor(p.color);
    if (typeof p.text === "string") setRText(p.text);
    if (typeof p.on === "boolean") setRPowerOn(p.on);
    if (typeof p.asset_id === "string") setRAssetId(p.asset_id);
    if (r.action_type === "brightness" && typeof p.value === "number") {
      setRBrightness(p.value);
    } else if (r.brightness !== null) {
      setRBrightness(r.brightness);
    }
  };

  const cancelEditAlarm = () => {
    setEditingAlarmId(null);
    setEditingAlarmEnabled(true);
    setAName("Wake Up");
    setATime("07:30");
    setADays([]);
    setAVisual("sunrise");
    setAColor("#ffb000");
    setADuration(60);
    setAChime(true);
  };

  const startEditAlarm = (a: AlarmItem) => {
    setSubTab("alarms");
    setEditingAlarmId(a.id);
    setEditingAlarmEnabled(a.enabled);
    setAName(a.name);
    setATime(a.time_hhmm);
    setADays([...a.days]);
    setAVisual(a.visual);
    setAColor(a.color);
    setADuration(a.duration_sec);
    setAChime(a.chime);
  };

  const saveRule = async (e: React.FormEvent) => {
    e.preventDefault();
    onError(null);
    let payload: Record<string, unknown> = {};
    if (rAction === "clock") payload = { style: 0, show_date: true, hour24: true, color: rColor };
    else if (rAction === "text") payload = { text: rText || "HELLO", mode: 1, speed: 75, color_mode: 1, color: rColor };
    else if (rAction === "color") payload = { color: rColor };
    else if (rAction === "power") payload = { on: rPowerOn };
    else if (rAction === "brightness") payload = { value: rBrightness };
    else if (rAction === "asset") payload = { asset_id: rAssetId };

    const currentEnabled = editingRuleId
      ? (rules.find((r) => r.id === editingRuleId)?.enabled ?? editingRuleEnabled)
      : true;
    const body = {
      name: rName.trim() || "Routine",
      enabled: currentEnabled,
      time_hhmm: rTime,
      days: rDays,
      action_type: rAction,
      payload,
      brightness: rAction === "power" || rAction === "brightness" ? null : rBrightness,
    };

    try {
      if (editingRuleId) {
        await api.scheduler.updateRule(editingRuleId, body);
        cancelEditRule();
      } else {
        await api.scheduler.createRule(body);
      }
      await reload();
    } catch (err) {
      onError(err instanceof Error ? err.message : "Could not save routine");
    }
  };

  const saveAlarm = async (e: React.FormEvent) => {
    e.preventDefault();
    onError(null);
    const currentEnabled = editingAlarmId
      ? (alarms.find((a) => a.id === editingAlarmId)?.enabled ?? editingAlarmEnabled)
      : true;
    const body = {
      name: aName.trim() || "Alarm",
      enabled: currentEnabled,
      time_hhmm: aTime,
      days: aDays,
      visual: aVisual,
      color: aColor,
      duration_sec: aDuration,
      chime: aChime,
    };

    try {
      if (editingAlarmId) {
        await api.scheduler.updateAlarm(editingAlarmId, body);
        cancelEditAlarm();
      } else {
        await api.scheduler.createAlarm(body);
      }
      await reload();
    } catch (err) {
      onError(err instanceof Error ? err.message : "Could not save alarm");
    }
  };

  const applyTemplate = async (name: "workday" | "sleep_dim") => {
    onError(null);
    try {
      await api.scheduler.applyTemplate(name);
      await reload();
    } catch (err) {
      onError(err instanceof Error ? err.message : "Could not apply template");
    }
  };

  return (
    <div className="stack">
      {/* 24-Hour Visual Day Timeline */}
      <div className="timeline-box stack">
        <div className="row" style={{ justifyContent: "space-between" }}>
          <span className="card-title">24-Hour Visual Schedule</span>
          <span className="card-sub">Runs in local daemon even when tab is closed</span>
        </div>

        <div className="day-bar">
          <div className="day-needle" style={{ left: `${nowPct}%` }} title="Current time" />
          {rules
            .filter((r) => r.enabled)
            .map((r) => (
              <div
                key={`r-${r.id}`}
                className="day-pin day-pin-rule"
                style={{ left: `${hhmmToPercent(r.time_hhmm)}%` }}
                title={`${r.time_hhmm} · ${r.name} (${r.action_type})`}
              />
            ))}
          {alarms
            .filter((a) => a.enabled)
            .map((a) => (
              <div
                key={`a-${a.id}`}
                className="day-pin day-pin-alarm"
                style={{ left: `${hhmmToPercent(a.time_hhmm)}%`, background: a.color }}
                title={`${a.time_hhmm} · Alarm: ${a.name}`}
              />
            ))}
        </div>

        <div className="day-ticks">
          <span>00:00</span>
          <span>06:00</span>
          <span>12:00</span>
          <span>18:00</span>
          <span>24:00</span>
        </div>
      </div>

      {/* Mode toggle + Quick Templates */}
      <div className="row" style={{ justifyContent: "space-between" }}>
        <div className="segmented">
          <button className={subTab === "routines" ? "active" : ""} onClick={() => setSubTab("routines")}>
            Routines ({rules.length})
          </button>
          <button className={subTab === "alarms" ? "active" : ""} onClick={() => setSubTab("alarms")}>
            Alarms ({alarms.length})
          </button>
        </div>

        <div className="row">
          <button className="btn btn-ghost" style={{ padding: "5px 9px", fontSize: 11 }} onClick={() => void applyTemplate("workday")}>
            + Workday Preset
          </button>
          <button className="btn btn-ghost" style={{ padding: "5px 9px", fontSize: 11 }} onClick={() => void applyTemplate("sleep_dim")}>
            + Sleep Dim Preset
          </button>
        </div>
      </div>

      {subTab === "routines" ? (
        <div className="stack">
          <form className="timeline-box stack" onSubmit={(e) => void saveRule(e)}>
            {editingRuleId && (
              <div className="row" style={{ justifyContent: "space-between" }}>
                <span className="card-sub" style={{ color: "var(--amber)" }}>
                  Editing routine
                </span>
                <button type="button" className="btn btn-ghost" style={{ padding: "3px 8px", fontSize: 11 }} onClick={cancelEditRule}>
                  Cancel
                </button>
              </div>
            )}
            <div className="grid-2">
              <div className="field">
                <label>Routine Name</label>
                <input className="input" value={rName} onChange={(e) => setRName(e.target.value)} />
              </div>
              <div className="field">
                <label>Time (24h)</label>
                <input className="input" type="time" value={rTime} onChange={(e) => setRTime(e.target.value)} />
              </div>
            </div>

            <div className="row">
              {DAY_LABELS.map((lbl, idx) => (
                <button
                  key={idx}
                  type="button"
                  className={rDays.includes(idx) ? "day-pill active" : "day-pill"}
                  onClick={() => toggleDay(rDays, setRDays, idx)}
                >
                  {lbl}
                </button>
              ))}
            </div>

            <div className="grid-2">
              <div className="field">
                <label>Action</label>
                <select
                  className="select"
                  value={rAction}
                  onChange={(e) => setRAction(e.target.value as ScheduleActionType)}
                >
                  <option value="clock">Show Clock</option>
                  <option value="text">Scrolling Text</option>
                  <option value="color">Solid Color</option>
                  <option value="asset">Push Library Asset</option>
                  <option value="brightness">Set Brightness</option>
                  <option value="power">Power On / Off</option>
                </select>
              </div>

              {rAction === "power" ? (
                <div className="field">
                  <label>Power State</label>
                  <select className="select" value={rPowerOn ? "on" : "off"} onChange={(e) => setRPowerOn(e.target.value === "on")}>
                    <option value="on">Turn ON</option>
                    <option value="off">Turn OFF</option>
                  </select>
                </div>
              ) : (
                <div className="field">
                  <label>
                    <span>Brightness</span>
                    <strong>{rBrightness}%</strong>
                  </label>
                  <input type="range" min={5} max={100} value={rBrightness} onChange={(e) => setRBrightness(Number(e.target.value))} />
                </div>
              )}
            </div>

            {(rAction === "clock" || rAction === "color" || rAction === "text") && (
              <div className="row">
                <input type="color" value={rColor} onChange={(e) => setRColor(e.target.value)} />
                {rAction === "text" && (
                  <input className="input" value={rText} onChange={(e) => setRText(e.target.value)} placeholder="Scrolling text…" />
                )}
              </div>
            )}

            {rAction === "asset" && (
              <div className="field">
                <label>Saved Library Asset</label>
                <select className="select" value={rAssetId} onChange={(e) => setRAssetId(e.target.value)}>
                  {assets.length === 0 ? (
                    <option value="">No saved assets yet</option>
                  ) : (
                    assets.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name} ({a.kind})
                      </option>
                    ))
                  )}
                </select>
              </div>
            )}

            <div className="row">
              <button className="btn btn-primary" type="submit" disabled={rAction === "asset" && !rAssetId}>
                {editingRuleId ? "Save Changes" : "Add Routine"}
              </button>
              {editingRuleId && (
                <button className="btn btn-ghost" type="button" onClick={cancelEditRule}>
                  Cancel
                </button>
              )}
            </div>
          </form>

          {rules.length === 0 ? (
            <p className="card-sub">No routines yet. Add one above or apply a preset.</p>
          ) : (
            <div className="stack">
              {rules.map((r) => (
                <div key={r.id} className="sched-row">
                  <div>
                    <div className="row">
                      <strong className="sched-time">{r.time_hhmm}</strong>
                      <span className="device-name">{r.name}</span>
                      <span className="asset-badge" style={{ position: "static" }}>
                        {r.action_type}
                      </span>
                    </div>
                    <div className="card-sub">
                      {formatDays(r.days)}
                      {r.brightness !== null ? ` · ${r.brightness}%` : ""}
                    </div>
                  </div>
                  <div className="row">
                    <button
                      className={r.enabled ? "btn btn-accent" : "btn btn-ghost"}
                      style={{ padding: "5px 9px" }}
                      onClick={async () => {
                        await api.scheduler.toggleRule(r.id, !r.enabled);
                        await reload();
                      }}
                    >
                      {r.enabled ? "On" : "Off"}
                    </button>
                    <button
                      className={editingRuleId === r.id ? "btn btn-accent" : "btn btn-ghost"}
                      style={{ padding: "5px 9px" }}
                      onClick={() => (editingRuleId === r.id ? cancelEditRule() : startEditRule(r))}
                    >
                      Edit
                    </button>
                    <button
                      className="btn btn-ghost"
                      style={{ padding: "5px 9px" }}
                      onClick={async () => {
                        try {
                          onStatus(await api.scheduler.triggerRule(r.id));
                        } catch (e) {
                          onError(e instanceof Error ? e.message : "Trigger failed");
                        }
                      }}
                    >
                      Run
                    </button>
                    <button
                      className="btn btn-danger"
                      style={{ padding: "5px 9px" }}
                      onClick={async () => {
                        await api.scheduler.deleteRule(r.id);
                        if (editingRuleId === r.id) cancelEditRule();
                        await reload();
                      }}
                    >
                      ×
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      ) : (
        <div className="stack">
          <form className="timeline-box stack" onSubmit={(e) => void saveAlarm(e)}>
            {editingAlarmId && (
              <div className="row" style={{ justifyContent: "space-between" }}>
                <span className="card-sub" style={{ color: "var(--amber)" }}>
                  Editing alarm
                </span>
                <button type="button" className="btn btn-ghost" style={{ padding: "3px 8px", fontSize: 11 }} onClick={cancelEditAlarm}>
                  Cancel
                </button>
              </div>
            )}
            <div className="grid-2">
              <div className="field">
                <label>Alarm Label</label>
                <input className="input" value={aName} onChange={(e) => setAName(e.target.value)} />
              </div>
              <div className="field">
                <label>Time (24h)</label>
                <input className="input" type="time" value={aTime} onChange={(e) => setATime(e.target.value)} />
              </div>
            </div>

            <div className="row">
              {DAY_LABELS.map((lbl, idx) => (
                <button
                  key={idx}
                  type="button"
                  className={aDays.includes(idx) ? "day-pill active" : "day-pill"}
                  onClick={() => toggleDay(aDays, setADays, idx)}
                >
                  {lbl}
                </button>
              ))}
              <span className="card-sub" style={{ marginLeft: 4 }}>
                {aDays.length === 0 ? "One-shot" : formatDays(aDays)}
              </span>
            </div>

            <div className="grid-2">
              <div className="field">
                <label>Visual Style</label>
                <select
                  className="select"
                  value={aVisual}
                  onChange={(e) => setAVisual(e.target.value as "sunrise" | "flash" | "pulse")}
                >
                  <option value="sunrise">Sunrise Warm Fade</option>
                  <option value="flash">Flash Alert</option>
                  <option value="pulse">Neon Pulse</option>
                </select>
              </div>
              <div className="field">
                <label>
                  <span>Duration</span>
                  <strong>{aDuration}s</strong>
                </label>
                <input type="range" min={10} max={300} step={5} value={aDuration} onChange={(e) => setADuration(Number(e.target.value))} />
              </div>
            </div>

            <div className="row" style={{ gap: 16 }}>
              <div className="row">
                <input type="color" value={aColor} onChange={(e) => setAColor(e.target.value)} />
                <span className="card-sub">Alarm Color</span>
              </div>
              <label className="row" style={{ cursor: "pointer" }}>
                <input type="checkbox" checked={aChime} onChange={(e) => setAChime(e.target.checked)} />
                <span>Laptop audio chime</span>
              </label>
            </div>

            <div className="row">
              <button className="btn btn-primary" type="submit">
                {editingAlarmId ? "Save Changes" : "Add Alarm"}
              </button>
              {editingAlarmId && (
                <button className="btn btn-ghost" type="button" onClick={cancelEditAlarm}>
                  Cancel
                </button>
              )}
            </div>
          </form>

          {alarms.length === 0 ? (
            <p className="card-sub">No alarms set yet.</p>
          ) : (
            <div className="stack">
              {alarms.map((a) => (
                <div key={a.id} className="sched-row">
                  <div>
                    <div className="row">
                      <strong className="sched-time" style={{ color: a.color }}>
                        {a.time_hhmm}
                      </strong>
                      <span className="device-name">{a.name}</span>
                      <span className="asset-badge" style={{ position: "static" }}>
                        {a.visual}
                      </span>
                    </div>
                    <div className="card-sub">
                      {formatDays(a.days, "One-shot")} · {a.duration_sec}s{a.chime ? " · Chime" : ""}
                    </div>
                  </div>
                  <div className="row">
                    <button
                      className={a.enabled ? "btn btn-accent" : "btn btn-ghost"}
                      style={{ padding: "5px 9px" }}
                      onClick={async () => {
                        await api.scheduler.toggleAlarm(a.id, !a.enabled);
                        await reload();
                      }}
                    >
                      {a.enabled ? "On" : "Off"}
                    </button>
                    <button
                      className={editingAlarmId === a.id ? "btn btn-accent" : "btn btn-ghost"}
                      style={{ padding: "5px 9px" }}
                      onClick={() => (editingAlarmId === a.id ? cancelEditAlarm() : startEditAlarm(a))}
                    >
                      Edit
                    </button>
                    <button
                      className="btn btn-ghost"
                      style={{ padding: "5px 9px" }}
                      onClick={async () => {
                        try {
                          onStatus(await api.scheduler.triggerAlarm(a.id));
                        } catch (e) {
                          onError(e instanceof Error ? e.message : "Test alarm failed");
                        }
                      }}
                    >
                      Test
                    </button>
                    <button
                      className="btn btn-danger"
                      style={{ padding: "5px 9px" }}
                      onClick={async () => {
                        await api.scheduler.deleteAlarm(a.id);
                        if (editingAlarmId === a.id) cancelEditAlarm();
                        await reload();
                      }}
                    >
                      ×
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
