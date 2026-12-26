"""Timezone-aware calendar date helpers (default Asia/Kolkata)."""
from __future__ import annotations

from datetime import date, datetime, timedelta
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError


DEFAULT_TIMEZONE = "Asia/Kolkata"


def get_zoneinfo(tz_name: str | None = None) -> ZoneInfo:
    name = (tz_name or DEFAULT_TIMEZONE).strip()
    try:
        return ZoneInfo(name)
    except (ZoneInfoNotFoundError, KeyError):
        return ZoneInfo("UTC")


def today_str(tz_name: str | None = None) -> str:
    return datetime.now(get_zoneinfo(tz_name)).date().isoformat()


def parse_iso_date(date_str: str) -> date:
    return date.fromisoformat(date_str[:10])


def generate_planned_dates(
    start_date_str: str,
    count: int,
    *,
    skip_weekends: bool = False,
) -> list[str]:
    """Generate `count` calendar dates starting from `start_date_str`, optionally skipping Sat/Sun."""
    current = parse_iso_date(start_date_str)
    dates: list[str] = []
    while len(dates) < count:
        if skip_weekends and current.weekday() >= 5:
            current += timedelta(days=1)
            continue
        dates.append(current.isoformat())
        current += timedelta(days=1)
    return dates
