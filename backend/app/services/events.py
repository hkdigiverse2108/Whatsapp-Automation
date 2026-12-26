"""Lightweight in-process Server-Sent Events (SSE) broadcaster."""
from __future__ import annotations

import asyncio
import json
from typing import Any


class EventBroker:
    def __init__(self) -> None:
        self._subscribers: set[asyncio.Queue[str]] = set()
        self._loop: asyncio.AbstractEventLoop | None = None

    def set_loop(self, loop: asyncio.AbstractEventLoop) -> None:
        self._loop = loop

    def subscribe(self) -> asyncio.Queue[str]:
        q: asyncio.Queue[str] = asyncio.Queue(maxsize=100)
        self._subscribers.add(q)
        return q

    def unsubscribe(self, q: asyncio.Queue[str]) -> None:
        self._subscribers.discard(q)

    def publish(self, event_type: str, payload: dict[str, Any] | None = None) -> None:
        if not self._subscribers:
            return
        message = f"event: {event_type}\ndata: {json.dumps(payload or {}, default=str)}\n\n"
        dead: list[asyncio.Queue[str]] = []

        def _deliver() -> None:
            for q in list(self._subscribers):
                try:
                    q.put_nowait(message)
                except asyncio.QueueFull:
                    dead.append(q)
            for q in dead:
                self._subscribers.discard(q)

        if self._loop and self._loop.is_running():
            try:
                running = asyncio.get_running_loop()
            except RuntimeError:
                running = None
            if running is self._loop:
                _deliver()
            else:
                self._loop.call_soon_threadsafe(_deliver)
        else:
            _deliver()


event_broker = EventBroker()
