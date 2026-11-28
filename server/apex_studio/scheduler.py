"""Persistent SQLite schedule & alarm store + background evaluation helpers."""

from __future__ import annotations

import json
import sqlite3
import uuid
from dataclasses import asdict, dataclass
from datetime import datetime
from pathlib import Path
from typing import Any, Literal

ActionType = Literal["clock", "text", "color", "asset", "brightness", "power"]
AlarmVisual = Literal["sunrise", "flash", "pulse"]


@dataclass
class ScheduleRule:
    id: str
    name: str
    enabled: bool
    time_hhmm: str  # "HH:MM" 24-hour
    days: list[int]  # 0=Mon .. 6=Sun
    action_type: ActionType
    payload: dict[str, Any]
    brightness: int | None = None

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)

    def matches(self, now: datetime) -> bool:
        if not self.enabled:
            return False
        if now.strftime("%H:%M") != self.time_hhmm:
            return False
        return (not self.days) or (now.weekday() in self.days)


@dataclass
class AlarmItem:
    id: str
    name: str
    enabled: bool
    time_hhmm: str  # "HH:MM" 24-hour
    days: list[int]  # empty = one-shot (auto-disables after firing)
    visual: AlarmVisual
    color: str
    duration_sec: int
    chime: bool

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)

    def matches(self, now: datetime) -> bool:
        if not self.enabled:
            return False
        if now.strftime("%H:%M") != self.time_hhmm:
            return False
        return (not self.days) or (now.weekday() in self.days)


def validate_hhmm(value: str) -> str:
    parts = value.split(":")
    if len(parts) != 2 or not (parts[0].isdigit() and parts[1].isdigit()):
        raise ValueError("time_hhmm must be formatted as HH:MM")
    hh, mm = int(parts[0]), int(parts[1])
    if not (0 <= hh <= 23 and 0 <= mm <= 59):
        raise ValueError("time_hhmm must be between 00:00 and 23:59")
    return f"{hh:02d}:{mm:02d}"


def validate_days(days: list[int]) -> list[int]:
    cleaned = sorted({int(d) for d in days})
    if any(d < 0 or d > 6 for d in cleaned):
        raise ValueError("days must contain integers between 0 (Mon) and 6 (Sun)")
    return cleaned


class ScheduleStore:
    def __init__(self, db_path: Path) -> None:
        self.db_path = db_path
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        self._init_db()

    def _connect(self) -> sqlite3.Connection:
        conn = sqlite3.connect(self.db_path)
        conn.row_factory = sqlite3.Row
        return conn

    def _init_db(self) -> None:
        with self._connect() as conn:
            conn.executescript(
                """
                CREATE TABLE IF NOT EXISTS schedule_rules (
                    id TEXT PRIMARY KEY,
                    name TEXT NOT NULL,
                    enabled INTEGER NOT NULL,
                    time_hhmm TEXT NOT NULL,
                    days_json TEXT NOT NULL,
                    action_type TEXT NOT NULL,
                    payload_json TEXT NOT NULL,
                    brightness INTEGER
                );
                CREATE TABLE IF NOT EXISTS alarms (
                    id TEXT PRIMARY KEY,
                    name TEXT NOT NULL,
                    enabled INTEGER NOT NULL,
                    time_hhmm TEXT NOT NULL,
                    days_json TEXT NOT NULL,
                    visual TEXT NOT NULL,
                    color TEXT NOT NULL,
                    duration_sec INTEGER NOT NULL,
                    chime INTEGER NOT NULL
                );
                """
            )

    # ---- Schedule Rules ------------------------------------------------------------------------------------
    def list_rules(self) -> list[ScheduleRule]:
        with self._connect() as conn:
            rows = conn.execute("SELECT * FROM schedule_rules ORDER BY time_hhmm ASC, name ASC").fetchall()
        return [self._row_to_rule(r) for r in rows]

    def get_rule(self, rule_id: str) -> ScheduleRule | None:
        with self._connect() as conn:
            row = conn.execute("SELECT * FROM schedule_rules WHERE id = ?", (rule_id,)).fetchone()
        return self._row_to_rule(row) if row else None

    def upsert_rule(
        self,
        *,
        name: str,
        time_hhmm: str,
        days: list[int],
        action_type: ActionType,
        payload: dict[str, Any],
        enabled: bool = True,
        brightness: int | None = None,
        rule_id: str | None = None,
    ) -> ScheduleRule:
        rule = ScheduleRule(
            id=rule_id or uuid.uuid4().hex[:10],
            name=name.strip()[:64] or "Routine",
            enabled=bool(enabled),
            time_hhmm=validate_hhmm(time_hhmm),
            days=validate_days(days),
            action_type=action_type,
            payload=dict(payload),
            brightness=brightness,
        )
        with self._connect() as conn:
            conn.execute(
                """
                INSERT INTO schedule_rules (id, name, enabled, time_hhmm, days_json, action_type, payload_json, brightness)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(id) DO UPDATE SET
                    name=excluded.name,
                    enabled=excluded.enabled,
                    time_hhmm=excluded.time_hhmm,
                    days_json=excluded.days_json,
                    action_type=excluded.action_type,
                    payload_json=excluded.payload_json,
                    brightness=excluded.brightness
                """,
                (
                    rule.id,
                    rule.name,
                    1 if rule.enabled else 0,
                    rule.time_hhmm,
                    json.dumps(rule.days),
                    rule.action_type,
                    json.dumps(rule.payload),
                    rule.brightness,
                ),
            )
        return rule

    def set_rule_enabled(self, rule_id: str, enabled: bool) -> ScheduleRule | None:
        with self._connect() as conn:
            cur = conn.execute("UPDATE schedule_rules SET enabled = ? WHERE id = ?", (1 if enabled else 0, rule_id))
            if cur.rowcount == 0:
                return None
        return self.get_rule(rule_id)

    def delete_rule(self, rule_id: str) -> bool:
        with self._connect() as conn:
            cur = conn.execute("DELETE FROM schedule_rules WHERE id = ?", (rule_id,))
            return cur.rowcount > 0

    # ---- Alarms --------------------------------------------------------------------------------------------
    def list_alarms(self) -> list[AlarmItem]:
        with self._connect() as conn:
            rows = conn.execute("SELECT * FROM alarms ORDER BY time_hhmm ASC, name ASC").fetchall()
        return [self._row_to_alarm(r) for r in rows]

    def get_alarm(self, alarm_id: str) -> AlarmItem | None:
        with self._connect() as conn:
            row = conn.execute("SELECT * FROM alarms WHERE id = ?", (alarm_id,)).fetchone()
        return self._row_to_alarm(row) if row else None

    def upsert_alarm(
        self,
        *,
        name: str,
        time_hhmm: str,
        days: list[int],
        visual: AlarmVisual = "sunrise",
        color: str = "#ffb000",
        duration_sec: int = 60,
        chime: bool = True,
        enabled: bool = True,
        alarm_id: str | None = None,
    ) -> AlarmItem:
        alarm = AlarmItem(
            id=alarm_id or uuid.uuid4().hex[:10],
            name=name.strip()[:64] or "Alarm",
            enabled=bool(enabled),
            time_hhmm=validate_hhmm(time_hhmm),
            days=validate_days(days),
            visual=visual,
            color=color,
            duration_sec=max(5, min(600, int(duration_sec))),
            chime=bool(chime),
        )
        with self._connect() as conn:
            conn.execute(
                """
                INSERT INTO alarms (id, name, enabled, time_hhmm, days_json, visual, color, duration_sec, chime)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(id) DO UPDATE SET
                    name=excluded.name,
                    enabled=excluded.enabled,
                    time_hhmm=excluded.time_hhmm,
                    days_json=excluded.days_json,
                    visual=excluded.visual,
                    color=excluded.color,
                    duration_sec=excluded.duration_sec,
                    chime=excluded.chime
                """,
                (
                    alarm.id,
                    alarm.name,
                    1 if alarm.enabled else 0,
                    alarm.time_hhmm,
                    json.dumps(alarm.days),
                    alarm.visual,
                    alarm.color,
                    alarm.duration_sec,
                    1 if alarm.chime else 0,
                ),
            )
        return alarm

    def set_alarm_enabled(self, alarm_id: str, enabled: bool) -> AlarmItem | None:
        with self._connect() as conn:
            cur = conn.execute("UPDATE alarms SET enabled = ? WHERE id = ?", (1 if enabled else 0, alarm_id))
            if cur.rowcount == 0:
                return None
        return self.get_alarm(alarm_id)

    def delete_alarm(self, alarm_id: str) -> bool:
        with self._connect() as conn:
            cur = conn.execute("DELETE FROM alarms WHERE id = ?", (alarm_id,))
            return cur.rowcount > 0

    # ---- Quick Presets -------------------------------------------------------------------------------------
    def apply_template(self, template: str) -> list[ScheduleRule]:
        weekdays = [0, 1, 2, 3, 4]
        everyday = [0, 1, 2, 3, 4, 5, 6]
        if template == "workday":
            specs = [
                ("Morning Clock", "08:00", weekdays, "clock", {"style": 0, "show_date": True, "hour24": True, "color": "#ffb000"}, 80),
                ("Focus Block", "10:00", weekdays, "text", {"text": "FOCUS MODE", "mode": 1, "speed": 65, "color_mode": 1, "color": "#36e27b"}, 70),
                ("Evening Ambient", "19:00", weekdays, "color", {"color": "#ff6a00"}, 40),
                ("Night Power Off", "23:00", weekdays, "power", {"on": False}, None),
            ]
        elif template == "sleep_dim":
            specs = [
                ("Wind Down Dim", "21:30", everyday, "brightness", {"value": 20}, None),
                ("Sleep Off", "23:00", everyday, "power", {"on": False}, None),
                ("Wake Clock", "07:30", everyday, "clock", {"style": 0, "show_date": True, "hour24": True, "color": "#ffb000"}, 75),
            ]
        else:
            raise ValueError(f"unknown template {template!r}")
        return [
            self.upsert_rule(
                name=name,
                time_hhmm=hhmm,
                days=days,
                action_type=action,  # type: ignore[arg-type]
                payload=payload,
                brightness=br,
            )
            for name, hhmm, days, action, payload, br in specs
        ]

    @staticmethod
    def _row_to_rule(row: sqlite3.Row) -> ScheduleRule:
        return ScheduleRule(
            id=row["id"],
            name=row["name"],
            enabled=bool(row["enabled"]),
            time_hhmm=row["time_hhmm"],
            days=json.loads(row["days_json"]),
            action_type=row["action_type"],
            payload=json.loads(row["payload_json"]),
            brightness=row["brightness"],
        )

    @staticmethod
    def _row_to_alarm(row: sqlite3.Row) -> AlarmItem:
        return AlarmItem(
            id=row["id"],
            name=row["name"],
            enabled=bool(row["enabled"]),
            time_hhmm=row["time_hhmm"],
            days=json.loads(row["days_json"]),
            visual=row["visual"],
            color=row["color"],
            duration_sec=row["duration_sec"],
            chime=bool(row["chime"]),
        )
