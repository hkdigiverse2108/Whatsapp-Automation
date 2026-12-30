"""Low-volume refresh hints. Actual data always requires an authenticated API call."""

import asyncio
import logging
from contextlib import contextmanager
from threading import Event, Lock, Thread
from time import monotonic
from pymongo.errors import PyMongoError
from app.database import now

_guard = Lock()
_listeners = {}
logger = logging.getLogger(__name__)


def _notify(match):
    with _guard:
        for listener, (loop, user) in tuple(_listeners.items()):
            kind = match(user)
            if kind and not loop.is_closed():
                loop.call_soon_threadsafe(listener, kind)


def invalidate(user_id):
    _notify(lambda u: "access" if u["id"] == user_id else None)


def publish(workspace, kind):
    if not workspace:
        return

    def route(user):
        if user["workspace_uuid"] == workspace:
            return kind
        if kind != "whatsapp" and user["role"] == "super_admin":
            return "team"

    _notify(route)


async def events(user, expires):
    signal = asyncio.Event()
    pending = set()

    def changed(kind):
        pending.add(kind)
        signal.set()

    with _guard:
        _listeners[changed] = (asyncio.get_running_loop(), user)
    try:
        yield "data: access\n\n"
        while True:
            remaining = (expires - now()).total_seconds()
            if remaining <= 0:
                yield "data: expired\n\n"
                break
            try:
                await asyncio.wait_for(signal.wait(), timeout=min(18, remaining))
            except asyncio.TimeoutError:
                yield ": heartbeat\n\n"
                continue
            signal.clear()
            kinds = sorted(pending)
            pending.clear()
            for kind in kinds:
                yield f"data: {kind}\n\n"
    finally:
        with _guard:
            _listeners.pop(changed, None)


def _watch(db, stop):
    # App writes also push after commit. The stream covers other server processes
    # and changes made outside the API. Exclude secrets and snapshot payloads.
    collections = [
        "users",
        "contacts",
        "groups",
        "templates",
        "campaigns",
        "batches",
        "imports",
        "logs",
        "backups",
        "chatflags",
        "rows",
    ]
    pipeline = [
        {
            "$match": {
                "ns.coll": {"$in": ["hk_live_" + x for x in collections]},
                "operationType": {"$in": ["insert", "replace", "update"]},
            }
        },
        {
            "$project": {
                "ws": {"$ifNull": ["$fullDocument.ws", "$fullDocument.workspace_uuid"]},
                "collection": "$ns.coll",
                "updated": "$updateDescription.updatedFields.revision",
                "uid": "$fullDocument.id",
            }
        },
    ]
    while not stop.is_set():
        try:
            with db.watch(
                pipeline, full_document="updateLookup", max_await_time_ms=1000
            ) as stream:
                recent = {}
                while not stop.is_set():
                    event = stream.try_next()
                    if not event:
                        continue
                    ws = event.get("ws")
                    if not ws:
                        continue
                    if event.get("updated") is not None:
                        invalidate(event.get("uid"))
                    kind = (
                        "whatsapp"
                        if event["collection"] == "hk_live_chatflags"
                        else "data"
                    )
                    key = (ws, kind)
                    if monotonic() - recent.get(key, -100) > 0.15:
                        publish(ws, kind)
                        recent[key] = monotonic()
                    if len(recent) > 4096:
                        recent.clear()
        except PyMongoError:
            logger.warning(
                "MongoDB change stream unavailable. Retrying with local notifications active."
            )
            stop.wait(15)


@contextmanager
def monitor(db):
    stop = Event()
    worker = Thread(target=_watch, args=(db, stop), daemon=True)
    worker.start()
    try:
        yield
    finally:
        stop.set()
        worker.join(timeout=3)
