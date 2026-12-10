"""Open-Meteo weather fetcher (keyless) + animated 32x32 pixel weather scenes."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime
from typing import Any

import httpx
from PIL import Image, ImageDraw

from . import pixelfont
from .framebuffer import HEIGHT, WIDTH, Frame


def wmo_to_condition(code: int) -> tuple[str, str]:
    """Maps WMO weather interpretation code to (internal_condition, label)."""
    if code in (0, 1):
        return "clear", "Clear" if code == 0 else "Mainly Clear"
    if code == 2:
        return "partly_cloudy", "Partly Cloudy"
    if code in (3, 45, 48):
        return "cloudy", "Cloudy" if code == 3 else "Foggy"
    if code in (51, 53, 55, 56, 57, 61, 63, 65, 66, 67, 80, 81, 82):
        return "rain", "Rain"
    if code in (71, 73, 75, 77, 85, 86):
        return "snow", "Snow"
    if code in (95, 96, 99):
        return "storm", "Thunderstorm"
    return "cloudy", "Cloudy"


@dataclass(frozen=True)
class WeatherData:
    city: str
    country: str
    temp_c: float
    weather_code: int
    is_day: bool
    humidity: int | None = None
    wind_kmh: float | None = None
    fetched_at: str = ""

    @property
    def condition(self) -> str:
        return wmo_to_condition(self.weather_code)[0]

    @property
    def label(self) -> str:
        return wmo_to_condition(self.weather_code)[1]

    def temp_display(self, unit: str = "C") -> str:
        val = self.temp_c * 9 / 5 + 32 if unit.upper() == "F" else self.temp_c
        return f"{round(val)}°{'F' if unit.upper() == 'F' else 'C'}"

    def to_dict(self, unit: str = "C") -> dict[str, Any]:
        val = self.temp_c * 9 / 5 + 32 if unit.upper() == "F" else self.temp_c
        return {
            "city": self.city,
            "country": self.country,
            "temp": round(val, 1),
            "temp_display": self.temp_display(unit),
            "unit": "F" if unit.upper() == "F" else "C",
            "weather_code": self.weather_code,
            "condition": self.condition,
            "label": self.label,
            "is_day": self.is_day,
            "humidity": self.humidity,
            "wind_kmh": self.wind_kmh,
            "fetched_at": self.fetched_at,
        }


async def fetch_open_meteo(city: str) -> WeatherData:
    query = city.strip()
    if not query:
        raise ValueError("city name must not be empty")
    async with httpx.AsyncClient(timeout=8.0) as client:
        geo_res = await client.get(
            "https://geocoding-api.open-meteo.com/v1/search",
            params={"name": query, "count": 1, "language": "en", "format": "json"},
        )
        geo_res.raise_for_status()
        results = geo_res.json().get("results") or []
        if not results:
            raise ValueError(f"could not find city {query!r}")
        place = results[0]

        wx_res = await client.get(
            "https://api.open-meteo.com/v1/forecast",
            params={
                "latitude": place["latitude"],
                "longitude": place["longitude"],
                "current": "temperature_2m,weather_code,is_day,relative_humidity_2m,wind_speed_10m",
            },
        )
        wx_res.raise_for_status()
        cur = wx_res.json()["current"]

    return WeatherData(
        city=str(place.get("name") or query),
        country=str(place.get("country_code") or place.get("country") or ""),
        temp_c=float(cur["temperature_2m"]),
        weather_code=int(cur["weather_code"]),
        is_day=bool(cur.get("is_day", 1)),
        humidity=int(cur["relative_humidity_2m"]) if cur.get("relative_humidity_2m") is not None else None,
        wind_kmh=float(cur["wind_speed_10m"]) if cur.get("wind_speed_10m") is not None else None,
        fetched_at=datetime.now().strftime("%H:%M"),
    )


def _draw_cloud(draw: ImageDraw.ImageDraw, x: int, y: int, main: tuple[int, int, int], hi: tuple[int, int, int]) -> None:
    draw.rectangle([x + 3, y, x + 9, y + 3], fill=hi)
    draw.rectangle([x + 1, y + 2, x + 12, y + 6], fill=main)
    draw.rectangle([x, y + 4, x + 13, y + 7], fill=main)


def _draw_sun(draw: ImageDraw.ImageDraw, cx: int, cy: int, r: int, tick: int) -> None:
    draw.ellipse([cx - r, cy - r, cx + r, cy + r], fill=(255, 195, 25))
    draw.ellipse([cx - r + 1, cy - r + 1, cx + r - 1, cy + r - 1], fill=(255, 228, 70))
    ray_color = (255, 176, 0)
    cardinal = [(0, -r - 2), (0, r + 2), (-r - 2, 0), (r + 2, 0)]
    diag = [(-r - 1, -r - 1), (r + 1, -r - 1), (-r - 1, r + 1), (r + 1, r + 1)]
    for dx, dy in cardinal if tick % 2 == 0 else diag:
        px, py = cx + dx, cy + dy
        if 0 <= px < WIDTH and 0 <= py < 21:
            draw.point((px, py), fill=ray_color)


def render_weather_frame(data: WeatherData, *, unit: str = "C", tick: int = 0) -> Frame:
    cond = data.condition
    img = Image.new("RGB", (WIDTH, HEIGHT), (8, 10, 16))
    draw = ImageDraw.Draw(img)

    # Sky background (y = 0..20)
    if cond in ("rain", "storm"):
        sky = (12, 16, 26)
    elif not data.is_day:
        sky = (8, 11, 24)
    elif cond == "clear":
        sky = (16, 36, 68)
    else:
        sky = (18, 28, 48)
    draw.rectangle([0, 0, WIDTH - 1, 20], fill=sky)

    drift = ((tick // 2) % 4) - 1  # -1..2 gentle horizontal drift

    if cond == "clear":
        if data.is_day:
            _draw_sun(draw, 16, 10, 4, tick)
        else:
            # Crescent moon + twinkling stars
            draw.ellipse([12, 5, 20, 13], fill=(230, 236, 255))
            draw.ellipse([15, 4, 22, 11], fill=sky)
            stars = [(4, 4), (26, 5), (7, 15), (25, 15)]
            for idx, (sx, sy) in enumerate(stars):
                bright = 240 if (tick + idx) % 3 != 0 else 100
                draw.point((sx, sy), fill=(bright, bright, 255))
    elif cond == "partly_cloudy":
        if data.is_day:
            _draw_sun(draw, 9, 7, 3, tick)
        else:
            draw.ellipse([6, 4, 12, 10], fill=(220, 226, 245))
            draw.ellipse([8, 3, 13, 8], fill=sky)
        _draw_cloud(draw, 11 + drift, 8, (205, 214, 230), (240, 244, 255))
    elif cond == "cloudy":
        _draw_cloud(draw, 5 + drift, 6, (140, 150, 168), (175, 185, 205))
        _draw_cloud(draw, 14 - drift, 9, (190, 200, 215), (230, 236, 245))
    elif cond == "rain":
        _draw_cloud(draw, 9 + (drift // 2), 4, (110, 122, 142), (145, 158, 178))
        for idx, rx in enumerate((9, 13, 17, 21)):
            ry = 12 + ((tick * 2 + idx * 3) % 8)
            draw.line([rx, ry, rx, min(19, ry + 1)], fill=(65, 185, 255))
    elif cond == "snow":
        _draw_cloud(draw, 9, 4, (150, 162, 182), (205, 216, 235))
        for idx, sx in enumerate((8, 13, 18, 22)):
            sy = 12 + ((tick + idx * 2) % 8)
            fx = sx + (1 if (tick + idx) % 2 else 0)
            draw.point((fx, sy), fill=(210, 240, 255))
    else:  # storm
        _draw_cloud(draw, 9, 3, (95, 102, 120), (130, 140, 160))
        for idx, rx in enumerate((8, 19, 23)):
            ry = 11 + ((tick * 2 + idx * 3) % 8)
            draw.point((rx, ry), fill=(70, 175, 255))
        if tick % 5 in (0, 1):
            # Lightning bolt
            for lx, ly in ((16, 10), (15, 12), (17, 13), (15, 15), (14, 17)):
                draw.rectangle([lx, ly, lx + 1, ly + 1], fill=(255, 230, 40))

    # Temperature readout band (y = 21..31)
    draw.rectangle([0, 21, WIDTH - 1, HEIGHT - 1], fill=(6, 8, 12))
    if data.temp_c < 10:
        t_color = (110, 205, 255)
    elif data.temp_c <= 25:
        t_color = (240, 245, 255)
    else:
        t_color = (255, 180, 45)
    pixelfont.draw_centered(draw, data.temp_display(unit), 24, t_color, scale=1, width=WIDTH)
    return Frame.from_image(img)
