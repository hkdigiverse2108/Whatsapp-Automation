"""Dashboard, health, and SSE real-time events routes."""
from __future__ import annotations

import asyncio
from fastapi import APIRouter, Depends, Request
from fastapi.responses import StreamingResponse
from sqlalchemy.orm import Session

from app.database import get_db
from app.services.events import event_broker
from app.services.report_service import get_dashboard_stats
from app.services.settings_service import is_demo_mode

router = APIRouter(prefix="/api", tags=["dashboard"])


@router.get("/health")
def health_check():
    return {"status": "ok", "app": "HK Connect", "version": "1.0.0"}


@router.get("/dashboard")
def dashboard(demo: bool | None = None, db: Session = Depends(get_db)):
    use_demo = is_demo_mode(db) if demo is None else demo
    return get_dashboard_stats(db, is_demo=use_demo)


@router.get("/events")
async def sse_events(request: Request):
    event_broker.set_loop(asyncio.get_running_loop())
    queue = event_broker.subscribe()

    async def event_stream():
        try:
            yield "event: connected\ndata: {\"ok\": true}\n\n"
            while True:
                if await request.is_disconnected():
                    break
                try:
                    msg = await asyncio.wait_for(queue.get(), timeout=20.0)
                    yield msg
                except asyncio.TimeoutError:
                    yield ": keepalive\n\n"
        finally:
            event_broker.unsubscribe(queue)

    return StreamingResponse(
        event_stream(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )
