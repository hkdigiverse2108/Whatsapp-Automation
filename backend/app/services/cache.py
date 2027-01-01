"""Fast Redis cache with automatic thread-safe in-memory TTL fallback."""

from __future__ import annotations

import json
import threading
import time
from typing import Any

from app.config import settings

try:
    import redis  # type: ignore
except ImportError:  # pragma: no cover
    redis = None

_LOCK = threading.Lock()
_MEM: dict[str, tuple[float, str]] = {}
_CLIENT = None
_CLIENT_URL: str | None = None


def _get_client():
    global _CLIENT, _CLIENT_URL
    url = (settings.redis_url or "").strip()
    if not url or redis is None:
        return None
    if _CLIENT is not None and _CLIENT_URL == url:
        return _CLIENT
    with _LOCK:
        if _CLIENT is not None and _CLIENT_URL == url:
            return _CLIENT
        try:
            client = redis.Redis.from_url(
                url,
                decode_responses=True,
                socket_connect_timeout=1.0,
                socket_timeout=1.0,
            )
            client.ping()
            _CLIENT = client
            _CLIENT_URL = url
            return _CLIENT
        except Exception:
            _CLIENT = None
            _CLIENT_URL = None
            return None


def cache_status() -> str:
    return "redis" if _get_client() is not None else "memory"


def _full_key(ws: str, key: str) -> str:
    return f"hk:ws:{ws}:{key}"


def cache_get(ws: str, key: str) -> Any | None:
    fk = _full_key(ws, key)
    client = _get_client()
    if client is not None:
        try:
            raw = client.get(fk)
            return json.loads(raw) if raw is not None else None
        except Exception:
            pass
    now = time.monotonic()
    with _LOCK:
        entry = _MEM.get(fk)
        if not entry:
            return None
        exp, raw = entry
        if exp <= now:
            _MEM.pop(fk, None)
            return None
        try:
            return json.loads(raw)
        except Exception:
            return None


def cache_set(ws: str, key: str, value: Any, ttl: int = 30) -> None:
    fk = _full_key(ws, key)
    raw = json.dumps(value, default=str)
    client = _get_client()
    if client is not None:
        try:
            client.setex(fk, ttl, raw)
            return
        except Exception:
            pass
    exp = time.monotonic() + ttl
    with _LOCK:
        if len(_MEM) > 2000:
            now = time.monotonic()
            for k in [k for k, (e, _) in _MEM.items() if e <= now]:
                _MEM.pop(k, None)
        _MEM[fk] = (exp, raw)


def cache_del(ws: str, *keys: str) -> None:
    if not keys:
        return
    fks = [_full_key(ws, k) for k in keys]
    client = _get_client()
    if client is not None:
        try:
            client.delete(*fks)
        except Exception:
            pass
    with _LOCK:
        for fk in fks:
            _MEM.pop(fk, None)


def cache_del_pattern(pattern: str) -> None:
    client = _get_client()
    if client is not None:
        try:
            keys = list(client.scan_iter(match=f"hk:*{pattern}*", count=200))
            if keys:
                client.delete(*keys)
        except Exception:
            pass
    with _LOCK:
        for k in [k for k in _MEM if pattern in k]:
            _MEM.pop(k, None)
