"""Account-scoped adapter for the private WhatsApp Web process."""

from urllib.parse import quote
from fastapi import HTTPException
import httpx
from app.config import settings
from app.utils.phone import phone_digits_only


def build_whatsapp_web_send_url(phone, message):
    return f"https://web.whatsapp.com/send?phone={phone_digits_only(phone)}&text={quote(message)}"


def bridge(db, action, **data):
    if not settings.bridge_secret:
        raise HTTPException(503, "WhatsApp service is not configured.")
    try:
        r = httpx.post(
            settings.bridge_url,
            headers={"Authorization": "Bearer " + settings.bridge_secret},
            json={"workspace": db.ws, "action": action, "data": data},
            timeout=60 if action in ("chats", "contacts") else (35 if action not in ("status", "connect") else 5),
            trust_env=False,
        )
        if r.is_success:
            return r.json()
        if r.json().get("reason") == "unknown":
            raise HTTPException(422, "Could not verify this WhatsApp number.")
    except (httpx.HTTPError, ValueError):
        pass
    raise HTTPException(
        503, "WhatsApp unavailable. Check the connection and chat before retrying."
    )


def resolve(db, chat):
    target = bridge(db, "resolve", chat=chat)
    if db.one("blocked", {"phone": target["phone"]}, False):
        raise HTTPException(409, "This contact has opted out.")
    return target


def sync(db, action="status"):
    try:
        state = bridge(db, action)
    except HTTPException as exc:
        if action != "status":
            raise
        state = {"state": "error", "error": exc.detail}
    ready = state["state"] == "ready"
    if action != "status":
        db.log("whatsapp", action, "WhatsApp " + action, number=state.get("number"))
    return {
        **state,
        "is_connected": ready,
        "status": "connected_verified" if ready else "disconnected",
    }
