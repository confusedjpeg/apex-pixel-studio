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


def test_scheduler_put_updates_in_place_without_duplicating(tmp_path):
    service = DisplayService(Settings(data_dir=tmp_path))
    with TestClient(create_app(service)) as client:
        # Create rule & update it via PUT
        r = client.post(
            "/api/v1/scheduler/rules",
            json={"name": "Old Rule", "time_hhmm": "08:00", "days": [0, 1], "action_type": "clock", "payload": {"color": "#ffffff"}},
        )
        rule_id = r.json()["rule"]["id"]
        upd_r = client.put(
            f"/api/v1/scheduler/rules/{rule_id}",
            json={"name": "Edited Rule", "time_hhmm": "09:45", "days": [0, 1, 2, 3, 4], "action_type": "color", "payload": {"color": "#00ffcc"}, "enabled": False, "brightness": 50},
        )
        assert upd_r.status_code == 200
        rule = upd_r.json()["rule"]
        assert rule["id"] == rule_id
        assert rule["name"] == "Edited Rule"
        assert rule["time_hhmm"] == "09:45"
        assert rule["enabled"] is False
        assert len(client.get("/api/v1/scheduler").json()["rules"]) == 1
        assert client.put("/api/v1/scheduler/rules/does-not-exist", json={"name": "X", "time_hhmm": "09:00", "days": [], "action_type": "clock", "payload": {}}).status_code == 404

        # Create alarm & update it via PUT
        a = client.post(
            "/api/v1/scheduler/alarms",
            json={"name": "Morning", "time_hhmm": "07:00", "days": [], "visual": "sunrise", "color": "#ffb000", "duration_sec": 60, "chime": True},
        )
        alarm_id = a.json()["alarm"]["id"]
        upd_a = client.put(
            f"/api/v1/scheduler/alarms/{alarm_id}",
            json={"name": "Gym Sprint", "time_hhmm": "06:30", "days": [0, 2, 4], "visual": "pulse", "color": "#ff3366", "duration_sec": 90, "chime": False, "enabled": True},
        )
        assert upd_a.status_code == 200
        alarm = upd_a.json()["alarm"]
        assert alarm["id"] == alarm_id
        assert alarm["name"] == "Gym Sprint"
        assert alarm["time_hhmm"] == "06:30"
        assert alarm["visual"] == "pulse"
        assert alarm["duration_sec"] == 90
        assert alarm["chime"] is False
        assert len(client.get("/api/v1/scheduler").json()["alarms"]) == 1
        assert client.put("/api/v1/scheduler/alarms/does-not-exist", json={"name": "X", "time_hhmm": "07:00", "days": [], "visual": "flash", "color": "#ffffff", "duration_sec": 30, "chime": True}).status_code == 404


def test_scheduler_update_endpoints(tmp_path):
    service = DisplayService(Settings(data_dir=tmp_path))
    with TestClient(create_app(service)) as client:
        # Update rule in place
        r = client.post(
            "/api/v1/scheduler/rules",
            json={"name": "Morning", "time_hhmm": "08:00", "days": [0, 1], "action_type": "clock", "payload": {"color": "#ffb000"}},
        )
        rule_id = r.json()["rule"]["id"]
        upd_r = client.put(
            f"/api/v1/scheduler/rules/{rule_id}",
            json={
                "name": "Deep Work",
                "enabled": True,
                "time_hhmm": "09:30",
                "days": [0, 1, 2, 3, 4],
                "action_type": "text",
                "payload": {"text": "FOCUS", "color": "#52a8ff"},
                "brightness": 85,
            },
        )
        assert upd_r.status_code == 200
        assert upd_r.json()["rule"]["id"] == rule_id
        assert upd_r.json()["rule"]["name"] == "Deep Work"
        assert upd_r.json()["rule"]["time_hhmm"] == "09:30"
        assert len(client.get("/api/v1/scheduler").json()["rules"]) == 1
        assert client.put("/api/v1/scheduler/rules/does-not-exist", json={"name": "X", "time_hhmm": "10:00", "action_type": "power", "payload": {"on": True}}).status_code == 404

        # Update alarm in place
        a = client.post(
            "/api/v1/scheduler/alarms",
            json={"name": "Wake", "time_hhmm": "07:00", "days": [], "visual": "sunrise", "color": "#ffb000", "duration_sec": 30},
        )
        alarm_id = a.json()["alarm"]["id"]
        upd_a = client.put(
            f"/api/v1/scheduler/alarms/{alarm_id}",
            json={
                "name": "Morning Sprint",
                "enabled": True,
                "time_hhmm": "06:45",
                "days": [0, 2, 4],
                "visual": "pulse",
                "color": "#52a8ff",
                "duration_sec": 45,
                "chime": False,
            },
        )
        assert upd_a.status_code == 200
        assert upd_a.json()["alarm"]["id"] == alarm_id
        assert upd_a.json()["alarm"]["name"] == "Morning Sprint"
        assert upd_a.json()["alarm"]["time_hhmm"] == "06:45"
        assert upd_a.json()["alarm"]["visual"] == "pulse"
        assert len(client.get("/api/v1/scheduler").json()["alarms"]) == 1
        assert client.put("/api/v1/scheduler/alarms/missing", json={"name": "X", "time_hhmm": "07:00"}).status_code == 404
