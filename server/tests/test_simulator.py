import io
from datetime import datetime

import pytest
from PIL import Image

from apex_studio.framebuffer import FRAME_BYTES, Frame
from apex_studio.media import ResizeMode, image_bytes_to_frame
from apex_studio.protocol import ChronographMode, CountdownMode, TextColorMode, TextMode
from apex_studio.simulator import DisplaySimulator


class FakeTime:
    def __init__(self) -> None:
        self.t = 1000.0

    def __call__(self) -> float:
        return self.t


def make_sim(now=datetime(2026, 11, 27, 9, 41, 0)):
    ft = FakeTime()
    return DisplaySimulator(clock=lambda: now, monotonic=ft), ft


def test_frame_validation_and_png_roundtrip():
    with pytest.raises(ValueError):
        Frame(b"\x00" * 10)
    f = Frame.blank((10, 20, 30))
    assert f.pixel(31, 31) == (10, 20, 30)
    back = Frame.from_image(Image.open(io.BytesIO(f.to_png())))
    assert back == f
    assert f.scaled(0.5).pixel(0, 0) == (5, 10, 15)


def test_power_off_is_black():
    sim, _ = make_sim()
    sim.set_power(False)
    assert sim.render().is_blank()


def test_color_and_brightness():
    sim, _ = make_sim()
    sim.set_brightness(100)
    sim.show_color((200, 0, 0))
    assert sim.render().pixel(5, 5) == (200, 0, 0)
    sim.set_brightness(5)
    assert sim.render().pixel(5, 5)[0] < 200


def test_clock_renders_something():
    sim, _ = make_sim()
    sim.show_clock(0, True, True, (255, 255, 255))
    assert not sim.render().is_blank()


def test_image_is_exact_and_flip_rotates():
    sim, _ = make_sim()
    sim.set_brightness(100)
    img = Image.new("RGB", (32, 32))
    img.putpixel((0, 0), (255, 255, 255))
    sim.show_image(Frame.from_image(img))
    assert sim.render().pixel(0, 0) == (255, 255, 255)
    sim.set_flipped(True)
    assert sim.render().pixel(31, 31) == (255, 255, 255)


def test_countdown_counts_down_and_pauses():
    sim, ft = make_sim()
    sim.countdown(CountdownMode.START, 1, 0)
    first = sim.render()
    ft.t += 30
    assert sim.render() != first
    sim.countdown(CountdownMode.PAUSE)
    paused = sim.render()
    ft.t += 10
    assert sim.render() == paused
    sim.countdown(CountdownMode.STOP)
    assert sim.state.mode == "clock"


def test_stopwatch_mode():
    sim, ft = make_sim()
    sim.chronograph(ChronographMode.START)
    a = sim.render()
    ft.t += 5
    assert sim.render() != a


def test_scoreboard_and_text():
    sim, ft = make_sim()
    sim.show_scoreboard(12, 7)
    assert not sim.render().is_blank()
    sim.show_text("HELLO", TextMode.MARQUEE, 80, TextColorMode.RGB, (0, 255, 0), None, 16)
    ft.t += 1.0
    assert not sim.render().is_blank()


def test_media_fit_letterboxes_wide_image():
    src = Image.new("RGB", (64, 32), (255, 0, 0))
    buf = io.BytesIO()
    src.save(buf, "PNG")
    frame = image_bytes_to_frame(buf.getvalue(), ResizeMode.FIT)
    assert len(frame.data) == FRAME_BYTES
    assert frame.pixel(16, 0) == (0, 0, 0)
    assert frame.pixel(16, 16) == (255, 0, 0)
    filled = image_bytes_to_frame(buf.getvalue(), ResizeMode.FILL)
    assert filled.pixel(16, 0) == (255, 0, 0)


def test_media_rejects_garbage():
    with pytest.raises(ValueError):
        image_bytes_to_frame(b"not an image")
