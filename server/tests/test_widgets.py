import io
from datetime import datetime

from fastapi.testclient import TestClient
from PIL import Image, ImageDraw

from apex_studio import pixelfont
from apex_studio.api import create_app
from apex_studio.config import Settings
from apex_studio.framebuffer import FRAME_BYTES, Frame
from apex_studio.now_playing import TrackInfo, render_now_playing_frame
from apex_studio.service import DisplayService
from apex_studio.weather import WeatherData, render_weather_frame
from apex_studio.widgets import WidgetManager, render_pomodoro_frame


def _make_cover_bytes() -> bytes:
    img = Image.new("RGB", (64, 64), (20, 120, 220))
    draw = ImageDraw.Draw(img)
    draw.rectangle([16, 16, 48, 48], fill=(255, 180, 30))
    buf = io.BytesIO()
    img.save(buf, "PNG")
    return buf.getvalue()


def test_pixelfont_extended_glyphs():
    img = Image.new("RGB", (32, 32), (0, 0, 0))
    draw = ImageDraw.Draw(img)
    pixelfont.draw_centered(draw, "24°C", 4, (255, 255, 255))
    pixelfont.draw_centered(draw, "FOCUS", 14, (255, 120, 40))
    frame = Frame.from_image(img)
    assert not frame.is_blank()


def test_weather_frames_cover_all_conditions_and_animate():
    for code, is_day in [(0, True), (0, False), (2, True), (3, True), (63, True), (73, True), (95, True)]:
        wx = WeatherData(city="Bengaluru", country="IN", temp_c=23.4, weather_code=code, is_day=is_day)
        f0 = render_weather_frame(wx, unit="C", tick=0)
        f_far = render_weather_frame(wx, unit="F", tick=0)
        assert len(f0.data) == FRAME_BYTES
        assert not f0.is_blank()
        assert f0.data != f_far.data
        assert any(render_weather_frame(wx, unit="C", tick=t).data != f0.data for t in (1, 2, 3))


def test_now_playing_and_pomodoro_renderers():
    idle = render_now_playing_frame(None, None, tick=0)
    assert len(idle.data) == FRAME_BYTES and not idle.is_blank()

    track = TrackInfo(title="Track", artist="Artist", album="Album", source="Spotify", is_playing=True)
    art = Frame.blank((30, 120, 200))
    f_art = render_now_playing_frame(track, art, style="album_art", tick=3)
    f_eq = render_now_playing_frame(track, art, style="album_eq", tick=3)
    assert f_art.data != f_eq.data

    pomo = render_pomodoro_frame("focus", 15 * 60, 25 * 60, 2, 4, True, tick=1)
    assert len(pomo.data) == FRAME_BYTES and not pomo.is_blank()


def test_widgets_rest_api_and_lifecycle(tmp_path):
    async def fake_np():
        return TrackInfo(
            title="Midnight City",
            artist="M83",
            album="Hurry Up",
            source="Spotify",
            is_playing=True,
            thumbnail=_make_cover_bytes(),
        )

    async def fake_wx(city: str):
        if city.lower() == "nowhere":
            raise ValueError("could not find city 'nowhere'")
        return WeatherData(
            city=city,
            country="IN",
            temp_c=26.2,
            weather_code=61,
            is_day=True,
            humidity=72,
            wind_kmh=14.0,
            fetched_at="21:00",
        )

    service = DisplayService(Settings(data_dir=tmp_path))
    service.widgets = WidgetManager(service, now_playing_fetcher=fake_np, weather_fetcher=fake_wx)

    with TestClient(create_app(service)) as client:
        # 1. Now Playing
        r = client.post("/api/v1/widgets/now-playing/start", json={"style": "album_eq"})
        assert r.status_code == 200
        w = r.json()["widgets"]
        assert w["active"] == "now_playing"
        assert w["now_playing"]["track"]["title"] == "Midnight City"
        assert w["now_playing"]["art_b64"]

        # 2. Weather (valid + invalid city)
        assert client.post("/api/v1/widgets/weather/start", json={"city": "nowhere", "unit": "C"}).status_code == 400
        rw = client.post("/api/v1/widgets/weather/start", json={"city": "Bengaluru", "unit": "F"})
        assert rw.status_code == 200
        assert rw.json()["widgets"]["active"] == "weather"
        assert rw.json()["widgets"]["weather"]["data"]["unit"] == "F"
        assert client.post("/api/v1/widgets/weather/refresh").status_code == 200

        # 3. Pomodoro config + actions
        cfg = client.post(
            "/api/v1/widgets/pomodoro/config",
            json={"focus_min": 30, "short_break_min": 5, "long_break_min": 15, "sessions_before_long": 4, "chime": True},
        )
        assert cfg.status_code == 200 and cfg.json()["widgets"]["pomodoro"]["focus_min"] == 30

        start_r = client.post("/api/v1/widgets/pomodoro/action", json={"action": "start"})
        assert start_r.status_code == 200
        assert start_r.json()["widgets"]["active"] == "pomodoro"
        assert start_r.json()["widgets"]["pomodoro"]["running"] is True

        skip_r = client.post("/api/v1/widgets/pomodoro/action", json={"action": "skip"})
        assert skip_r.json()["widgets"]["pomodoro"]["phase"] == "short_break"

        pause_r = client.post("/api/v1/widgets/pomodoro/action", json={"action": "pause"})
        assert pause_r.json()["widgets"]["pomodoro"]["running"] is False

        # Switching display to clock automatically cancels active widget
        clk = client.post("/api/v1/modes/clock", json={"style": 0, "show_date": True, "hour24": True, "color": "#ffb000"})
        assert clk.status_code == 200
        assert clk.json()["widget"]["active"] == "none"

        # Starting a widget and then streaming external frames (e.g. Arcade / Stream Lab) stops the widget
        assert client.post("/api/v1/widgets/now-playing/start", json={"style": "album_art"}).status_code == 200
        assert service.widgets.active == "now_playing"
        with client.websocket_connect("/ws/stream") as ws:
            ws.send_bytes(bytes([10, 20, 30]) * 1024)
            # Wait briefly for WS receiver to submit frame
            import time
            deadline = time.monotonic() + 1.0
            while service.widgets.active != "none" and time.monotonic() < deadline:
                time.sleep(0.02)
        assert service.widgets.active == "none"

        # Stop endpoint is idempotent
        assert client.post("/api/v1/widgets/stop").json()["widgets"]["active"] == "none"
