from datetime import datetime

import pytest

from apex_studio import protocol as p


def test_power():
    assert p.power(True) == bytes([5, 0, 7, 1, 1])
    assert p.power(False) == bytes([5, 0, 7, 1, 0])


def test_brightness_bounds():
    assert p.brightness(80) == bytes([5, 0, 4, 0x80, 80])
    with pytest.raises(ValueError):
        p.brightness(4)
    with pytest.raises(ValueError):
        p.brightness(101)


def test_flip():
    assert p.flip(True) == bytes([5, 0, 6, 0x80, 1])


def test_set_time_uses_iso_weekday():
    # 2026-11-27 is a Friday -> weekday() 4 -> 5 on the wire
    assert p.set_time(datetime(2026, 11, 27, 23, 5, 9)) == bytes([11, 0, 1, 0x80, 26, 11, 27, 5, 23, 5, 9])


def test_clock_flags_and_color():
    assert p.clock(style=3, show_date=True, hour24=True, color=(255, 0, 10)) == bytes([8, 0, 6, 1, 195, 255, 0, 10])
    assert p.clock(style=0, show_date=False, hour24=False)[4] == 0
    with pytest.raises(ValueError):
        p.clock(style=8)


def test_countdown():
    assert p.countdown(p.CountdownMode.START, 5, 30) == bytes([7, 0, 8, 0x80, 1, 5, 30])
    with pytest.raises(ValueError):
        p.countdown(p.CountdownMode.START, 60, 0)


def test_chronograph():
    assert p.chronograph(p.ChronographMode.START) == bytes([5, 0, 9, 0x80, 1])


def test_scoreboard_little_endian():
    assert p.scoreboard(300, 7) == bytes([8, 0, 10, 0x80, 0x2C, 0x01, 7, 0])
    with pytest.raises(ValueError):
        p.scoreboard(1000, 0)


def test_fullscreen_color():
    assert p.fullscreen_color((1, 2, 3)) == bytes([7, 0, 2, 2, 1, 2, 3])
    with pytest.raises(ValueError):
        p.fullscreen_color((256, 0, 0))


def test_graffiti():
    assert p.graffiti((255, 0, 0), [(1, 2), (3, 4)]) == bytes([12, 0, 5, 1, 0, 255, 0, 0, 1, 2, 3, 4])
    with pytest.raises(ValueError):
        p.graffiti((0, 0, 0), [(0, 0)] * 256)


def test_diy_mode():
    assert p.diy_mode(1) == bytes([5, 0, 4, 1, 1])


def test_microphone_mode():
    assert p.microphone_mode(2, 75) == bytes([6, 0, 11, 0x80, 2, 75])
    with pytest.raises(ValueError):
        p.microphone_mode(0, 50)
    with pytest.raises(ValueError):
        p.microphone_mode(6, 50)
    with pytest.raises(ValueError):
        p.microphone_mode(1, 101)


def test_microphone_mode():
    assert p.microphone_mode(2, 75) == bytes([6, 0, 11, 0x80, 2, 75])
    with pytest.raises(ValueError):
        p.microphone_mode(0, 50)
    with pytest.raises(ValueError):
        p.microphone_mode(6, 50)
    with pytest.raises(ValueError):
        p.microphone_mode(1, 101)


def test_is_acknowledged():
    assert p.is_acknowledged(p.brightness(50))
    assert not p.is_acknowledged(p.set_time(datetime(2026, 1, 1)))
