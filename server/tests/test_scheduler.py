import asyncio
from datetime import datetime

from fastapi.testclient import TestClient

from apex_studio.api import create_app
from apex_studio.config import Settings
from apex_studio.scheduler import ScheduleStore
from apex_studio.service import DisplayService
from apex_studio.transport import RecordingTransport


def test_store_rules_alarms_and_templates(tmp_path):
    store = ScheduleStore(tmp_path / "studio.db")
    r = store.upsert_rule(
        name="Morning",
        time_hhmm="08:30",
        days=[0, 1, 2, 3, 4],
        action_type="clock",
        payload={"style": 0, "color": "#ffb000"},
        brightness=75,
    )
    assert len(store.list_rules()) == 1
    assert r.matches(datetime(2026, 11, 27, 8, 30))  # Friday = 4
    assert not r.matches(datetime(2026, 11, 28, 8, 30))  # Saturday = 5

    store.set_rule_enabled(r.id, False)
    assert not store.get_rule(r.id).enabled

    a = store.upsert_alarm(name="Wake", time_hhmm="07:00", days=[], visual="sunrise", color="#ffaa00", duration_sec=30)
    assert a.matches(datetime(2026, 11, 28, 7, 0))
    assert store.delete_alarm(a.id) is True

    created = store.apply_template("workday")
    assert len(created) == 4


async def test_evaluate_schedules_triggers_once_per_minute_and_auto_disables_oneshot(tmp_path):
    transports: list[RecordingTransport] = []

    def factory(address: str) -> RecordingTransport:
        t = RecordingTransport(address)
        transports.append(t)
        return t

    async def scanner(timeout: float):
        return []

    svc = DisplayService(Settings(data_dir=tmp_path), transport_factory=factory, scanner=scanner)
    await svc.connect("AA:BB")
    # Persisted last device address
    assert svc.status()["last_address"] == "AA:BB"

    rule = svc.scheduler.upsert_rule(
        name="Red Screen",
        time_hhmm="09:15",
        days=[4],
        action_type="color",
        payload={"color": "#ff0000"},
    )
    alarm = svc.scheduler.upsert_alarm(
        name="Standup",
        time_hhmm="09:15",
        days=[],
        visual="flash",
        color="#00ff00",
        duration_sec=10,
    )

    now = datetime(2026, 11, 27, 9, 15, 0)  # Friday
    fired = await svc.evaluate_schedules(now)
    assert set(fired) == {rule.id, alarm.id}
    assert svc.status()["active_alarm"]["id"] == alarm.id
    # One-shot alarm auto-disabled
    assert svc.scheduler.get_alarm(alarm.id).enabled is False
    # Calling again in the same minute does not double-fire
    assert await svc.evaluate_schedules(datetime(2026, 11, 27, 9, 15, 30)) == []

    await asyncio.sleep(0.05)
    await svc.dismiss_alarm()
    assert svc.status()["active_alarm"] is None


def test_scheduler_rest_api(tmp_path):
    service = DisplayService(Settings(data_dir=tmp_path))
    with TestClient(create_app(service)) as client:
        r = client.post(
            "/api/v1/scheduler/rules",
            json={"name": "Focus", "time_hhmm": "10:00", "days": [0, 1, 2], "action_type": "text", "payload": {"text": "GO"}},
        )
        assert r.status_code == 200
        rule_id = r.json()["rule"]["id"]

        assert client.patch(f"/api/v1/scheduler/rules/{rule_id}", json={"enabled": False}).json()["rule"]["enabled"] is False
        assert client.post(f"/api/v1/scheduler/rules/{rule_id}/trigger").json()["mode"] == "text"

        a = client.post(
            "/api/v1/scheduler/alarms",
            json={"name": "Break", "time_hhmm": "15:00", "days": [], "visual": "pulse", "color": "#52a8ff", "duration_sec": 15},
        )
        assert a.status_code == 200
        alarm_id = a.json()["alarm"]["id"]

        trig = client.post(f"/api/v1/scheduler/alarms/{alarm_id}/trigger")
        assert trig.status_code == 200 and trig.json()["active_alarm"]["id"] == alarm_id

        snz = client.post("/api/v1/scheduler/alarms/snooze", json={"minutes": 5})
        assert snz.status_code == 200 and snz.json()["snoozed_alarm"] is not None
        assert snz.json()["status"]["active_alarm"] is None

        assert client.post("/api/v1/scheduler/templates/sleep_dim").status_code == 200
        assert len(client.get("/api/v1/scheduler").json()["rules"]) >= 4
        assert client.delete(f"/api/v1/scheduler/rules/{rule_id}").status_code == 200
