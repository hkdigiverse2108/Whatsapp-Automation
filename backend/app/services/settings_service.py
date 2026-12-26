"""Settings and activity logging helpers."""
from __future__ import annotations

import json
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import ActivityLog, AppSetting
from app.services.events import event_broker


def get_all_settings(db: Session) -> dict[str, Any]:
    rows = db.scalars(select(AppSetting)).all()
    result: dict[str, Any] = {}
    for row in rows:
        result[row.key] = _cast_value(row.value, row.value_type)
    return result


def get_setting(db: Session, key: str, default: Any = None) -> Any:
    row = db.scalar(select(AppSetting).where(AppSetting.key == key))
    if not row:
        return default
    return _cast_value(row.value, row.value_type)


def set_setting(db: Session, key: str, value: Any, value_type: str | None = None) -> AppSetting:
    row = db.scalar(select(AppSetting).where(AppSetting.key == key))
    if value_type is None:
        if isinstance(value, bool):
            value_type = "boolean"
        elif isinstance(value, int):
            value_type = "integer"
        elif isinstance(value, (list, dict)):
            value_type = "json"
        else:
            value_type = "string"

    if value_type == "boolean":
        stored = "true" if bool(value) else "false"
    elif value_type == "json":
        stored = json.dumps(value)
    else:
        stored = str(value)

    if row:
        row.value = stored
        row.value_type = value_type
    else:
        row = AppSetting(key=key, value=stored, value_type=value_type)
        db.add(row)
    db.flush()
    return row


def is_demo_mode(db: Session) -> bool:
    return bool(get_setting(db, "demo_mode", False))


def get_timezone(db: Session) -> str:
    return str(get_setting(db, "timezone", "Asia/Kolkata") or "Asia/Kolkata")


def get_overall_daily_limit(db: Session) -> int:
    try:
        val = int(get_setting(db, "overall_daily_limit", 100))
        return max(1, val)
    except (TypeError, ValueError):
        return 100


def _cast_value(raw: str, value_type: str) -> Any:
    if value_type == "boolean":
        return raw.strip().lower() in ("true", "1", "yes", "on")
    if value_type == "integer":
        try:
            return int(raw)
        except ValueError:
            return 0
    if value_type == "json":
        try:
            return json.loads(raw)
        except json.JSONDecodeError:
            return []
    return raw


def log_activity(
    db: Session,
    *,
    category: str,
    action: str,
    summary: str,
    severity: str = "info",
    entity_type: str | None = None,
    entity_id: str | int | None = None,
    details: dict[str, Any] | None = None,
    is_demo: bool = False,
) -> ActivityLog:
    entry = ActivityLog(
        category=category,
        action=action,
        summary=summary[:300],
        severity=severity,
        entity_type=entity_type,
        entity_id=str(entity_id) if entity_id is not None else None,
        details_json=json.dumps(details, default=str) if details else None,
        is_demo=is_demo,
    )
    db.add(entry)
    db.flush()
    event_broker.publish(
        "activity",
        {"category": category, "action": action, "summary": entry.summary, "severity": severity, "is_demo": is_demo},
    )
    return entry
