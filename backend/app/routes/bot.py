from __future__ import annotations

import hmac
import re
import time
from typing import Any
from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field
from app.config import settings
from app.database import Workspace, col, get_db, stamp, uid
from app.routes.campaigns import media_payload
from app.services.browser_service import bridge

router = APIRouter(prefix="/api")
internal_router = APIRouter(prefix="/api")
DB = Depends(get_db)


def _default_flow_payload(name: str = "HK Inquiry & Auto-Reply Bot") -> dict[str, Any]:
    return {
        "name": name,
        "active": True,
        "trigger_type": "keywords",
        "keywords": ["hi", "hello", "hey", "start", "menu", "info", "price", "inquiry"],
        "nodes": [
            {
                "id": "n_welcome",
                "type": "question",
                "title": "Welcome & Inquiry Menu",
                "text": (
                    "Hello {{name}}! 👋 Welcome to our support & inquiry assistant.\n\n"
                    "Please reply with a number to continue:\n"
                    "1️⃣ Services & Pricing\n"
                    "2️⃣ Request a Custom Quote\n"
                    "3️⃣ Talk to Our Team"
                ),
                "variable": "menu_choice",
                "delay_seconds": 0,
                "media_id": None,
                "media_filename": "",
                "default_next_id": "",
                "options": [
                    {
                        "id": "opt_1",
                        "label": "1 · Services & Pricing",
                        "keywords": ["1", "service", "services", "price", "pricing", "plan"],
                        "next_node_id": "n_services",
                    },
                    {
                        "id": "opt_2",
                        "label": "2 · Request a Quote",
                        "keywords": ["2", "quote", "quotation", "buy", "order"],
                        "next_node_id": "n_quote",
                    },
                    {
                        "id": "opt_3",
                        "label": "3 · Talk to Team",
                        "keywords": ["3", "human", "agent", "expert", "call", "support"],
                        "next_node_id": "n_handoff",
                    },
                ],
                "x": 260,
                "y": 40,
            },
            {
                "id": "n_services",
                "type": "message",
                "title": "Services & Pricing Details",
                "text": (
                    "Here are our core offerings:\n"
                    "• WhatsApp Campaign Automation\n"
                    "• Custom Web & App Development\n"
                    "• Digital Marketing & Growth\n\n"
                    "Reply *2* for a custom quote or *menu* to go back."
                ),
                "variable": "",
                "delay_seconds": 0,
                "media_id": None,
                "media_filename": "",
                "default_next_id": "",
                "options": [],
                "x": 40,
                "y": 280,
            },
            {
                "id": "n_quote",
                "type": "question",
                "title": "Ask Inquiry Details",
                "text": (
                    "Great! Please share your requirement or project details in one message "
                    "(e.g., service needed, timeline, and city) and our team will prepare your quote."
                ),
                "variable": "inquiry_details",
                "delay_seconds": 0,
                "media_id": None,
                "media_filename": "",
                "default_next_id": "n_quote_done",
                "options": [],
                "x": 280,
                "y": 280,
            },
            {
                "id": "n_quote_done",
                "type": "message",
                "title": "Quote Confirmation",
                "text": (
                    "Thank you {{name}}! ✅ We received your inquiry:\n"
                    "\"{{inquiry_details}}\"\n\n"
                    "Our team will reach out shortly. Reply *menu* anytime to start over."
                ),
                "variable": "",
                "delay_seconds": 0,
                "media_id": None,
                "media_filename": "",
                "default_next_id": "",
                "options": [],
                "x": 280,
                "y": 490,
            },
            {
                "id": "n_handoff",
                "type": "handoff",
                "title": "Transfer to Live Agent",
                "text": (
                    "Connecting you to our team now. A representative will reply to you shortly!"
                ),
                "variable": "",
                "delay_seconds": 0,
                "media_id": None,
                "media_filename": "",
                "default_next_id": "",
                "options": [],
                "x": 520,
                "y": 280,
            },
        ],
    }


class FlowSave(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    active: bool = True
    trigger_type: str = Field(default="keywords", pattern="^(keywords|any)$")
    keywords: list[str] = Field(default_factory=list)
    nodes: list[dict[str, Any]] = Field(default_factory=list)


class SimulateRequest(BaseModel):
    message: str = Field(min_length=1, max_length=1000)
    current_node_id: str = ""
    variables: dict[str, str] = Field(default_factory=dict)


def _render_bot_text(text: str, variables: dict[str, str]) -> str:
    out = text or ""
    for k, v in variables.items():
        out = out.replace("{{" + k + "}}", str(v))
    return out.strip()


def _match_keywords(text: str, keywords: list[str]) -> bool:
    low = (text or "").strip().lower()
    if not low:
        return False
    for kw in keywords or []:
        k = (kw or "").strip().lower()
        if not k:
            continue
        if low == k or re.search(r"\b" + re.escape(k) + r"\b", low):
            return True
    return False


def _pick_next_node(
    flow: dict[str, Any],
    node: dict[str, Any],
    incoming: str,
) -> str:
    low = (incoming or "").strip().lower()
    for opt in node.get("options") or []:
        kws = opt.get("keywords") or []
        label = (opt.get("label") or "").strip().lower()
        if (label and low == label) or _match_keywords(incoming, kws):
            if opt.get("next_node_id"):
                return opt["next_node_id"]
    return node.get("default_next_id") or ""


def _step_flow(
    flow: dict[str, Any],
    incoming: str,
    current_node_id: str,
    variables: dict[str, str],
) -> tuple[list[dict[str, Any]], str, dict[str, str], bool]:
    """Execute one user message against a flow and return (replies, next_wait_node_id, variables, handoff)."""
    nodes_by_id = {n["id"]: n for n in (flow.get("nodes") or []) if n.get("id")}
    if not nodes_by_id:
        return [], "", variables, False

    vars_copy = dict(variables)
    replies: list[dict[str, Any]] = []
    handoff = False

    start_id = ""
    if current_node_id and current_node_id in nodes_by_id:
        curr = nodes_by_id[current_node_id]
        if curr.get("variable"):
            vars_copy[curr["variable"]] = (incoming or "").strip()
        start_id = _pick_next_node(flow, curr, incoming)
        if not start_id:
            # If user didn't match an option, check if they typed a global trigger keyword
            if flow.get("trigger_type") == "keywords" and _match_keywords(
                incoming, flow.get("keywords") or []
            ):
                start_id = (flow.get("nodes") or [{}])[0].get("id", "")
    else:
        matched = (
            flow.get("trigger_type") == "any"
            or _match_keywords(incoming, flow.get("keywords") or [])
        )
        if matched:
            start_id = (flow.get("nodes") or [{}])[0].get("id", "")

    visited = set()
    curr_id = start_id
    next_wait_id = ""
    while curr_id and curr_id in nodes_by_id and curr_id not in visited:
        visited.add(curr_id)
        node = nodes_by_id[curr_id]
        ntype = node.get("type", "message")
        if ntype == "delay":
            # Delay is honored when sending via bridge; continue to next node
            curr_id = node.get("default_next_id") or ""
            continue
        rendered = _render_bot_text(node.get("text") or "", vars_copy)
        if rendered or node.get("media_id"):
            replies.append(
                {
                    "node_id": curr_id,
                    "title": node.get("title") or "",
                    "text": rendered,
                    "media_id": node.get("media_id"),
                    "delay_seconds": float(node.get("delay_seconds") or 0),
                }
            )
        if ntype == "handoff":
            handoff = True
            next_wait_id = ""
            break
        if ntype == "question":
            next_wait_id = curr_id
            break
        curr_id = node.get("default_next_id") or ""

    return replies, next_wait_id, vars_copy, handoff


@router.get("/bot/flows")
def list_flows(db: Workspace = DB):
    flows = list(db.find("bot_flows").sort("id", 1))
    if not flows:
        now_iso = stamp()
        starter = {
            "id": uid(),
            **_default_flow_payload(),
            "created_at": now_iso,
            "updated_at": now_iso,
        }
        db.insert("bot_flows", starter)
        flows = [starter]
    return flows


@router.post("/bot/flows")
def create_flow(d: FlowSave, db: Workspace = DB):
    now_iso = stamp()
    payload = d.model_dump()
    if not payload["nodes"]:
        payload["nodes"] = _default_flow_payload(d.name)["nodes"]
    doc = {
        "id": uid(),
        **payload,
        "created_at": now_iso,
        "updated_at": now_iso,
    }
    db.insert("bot_flows", doc)
    return doc


@router.put("/bot/flows/{flow_id}")
def update_flow(flow_id: int, d: FlowSave, db: Workspace = DB):
    db.one("bot_flows", flow_id)
    db.change(
        "bot_flows",
        flow_id,
        name=d.name.strip(),
        active=d.active,
        trigger_type=d.trigger_type,
        keywords=[k.strip() for k in d.keywords if k.strip()],
        nodes=d.nodes,
        updated_at=stamp(),
    )
    return db.one("bot_flows", flow_id)


@router.delete("/bot/flows/{flow_id}")
def delete_flow(flow_id: int, db: Workspace = DB):
    db.one("bot_flows", flow_id)
    col("bot_flows").delete_one(db.scope({"id": flow_id}))
    col("bot_sessions").delete_many(db.scope({"flow_id": flow_id}))
    return {"ok": True}


@router.post("/bot/flows/{flow_id}/simulate")
def simulate_flow(flow_id: int, d: SimulateRequest, db: Workspace = DB):
    flow = db.one("bot_flows", flow_id)
    vars_in = {"name": "Priya", "phone": "+91 98765 43210", **d.variables}
    replies, next_wait_id, next_vars, handoff = _step_flow(
        flow, d.message, d.current_node_id, vars_in
    )
    return {
        "replies": replies,
        "next_node_id": next_wait_id,
        "variables": next_vars,
        "handoff": handoff,
    }


@router.get("/bot/logs")
def bot_logs(db: Workspace = DB):
    return list(db.find("bot_logs").sort("id", -1).limit(50))


@internal_router.post("/internal/bot-message")
async def internal_bot_message(request: Request):
    auth = request.headers.get("authorization") or ""
    expected = "Bearer " + (settings.bridge_secret or "")
    if not settings.bridge_secret or not hmac.compare_digest(auth, expected):
        raise HTTPException(403, "Forbidden")

    body = await request.json()
    if body.get("event") != "message":
        return {"ok": True}

    ws = body.get("workspace") or ""
    sender = body.get("from") or ""
    incoming_text = (body.get("body") or "").strip()
    if not ws or not sender or not incoming_text:
        return {"ok": True}

    user_doc = col("users").find_one({"workspace_uuid": ws, "account_status": "active"})
    if not user_doc:
        return {"ok": True}

    db = Workspace(user_doc)
    # Respect manual Human mode override from Inbox if set
    flag = col("chatflags").find_one({"ws": ws, "chat": sender})
    if flag and flag.get("mode") == "Human" and flag.get("manual_lock"):
        return {"ok": True}

    active_flows = list(db.find("bot_flows", {"active": True}).sort("id", 1))
    if not active_flows:
        return {"ok": True}

    sess = col("bot_sessions").find_one({"ws": ws, "chat_id": sender})
    if sess and sess.get("handoff"):
        # Allow customer to re-enter bot if they explicitly type a trigger keyword like "menu" or "start"
        if not any(_match_keywords(incoming_text, f.get("keywords") or []) for f in active_flows):
            return {"ok": True}
        sess = None

    contact = col("contacts").find_one({"ws": ws, "phone": "+" + sender.split("@")[0]})
    display_name = (
        (contact or {}).get("name")
        or body.get("notifyName")
        or sender.split("@")[0]
    )
    phone_num = (contact or {}).get("phone") or ("+" + sender.split("@")[0])

    chosen_flow = None
    curr_node_id = ""
    vars_state = {"name": display_name, "phone": phone_num}

    if sess:
        chosen_flow = next((f for f in active_flows if f["id"] == sess.get("flow_id")), None)
        if chosen_flow:
            curr_node_id = sess.get("current_node_id") or ""
            vars_state = {**vars_state, **(sess.get("variables") or {})}

    replies: list[dict[str, Any]] = []
    next_wait_id = ""
    handoff = False

    if chosen_flow:
        replies, next_wait_id, vars_state, handoff = _step_flow(
            chosen_flow, incoming_text, curr_node_id, vars_state
        )
    else:
        for f in active_flows:
            r_list, w_id, v_next, h_off = _step_flow(f, incoming_text, "", vars_state)
            if r_list:
                chosen_flow = f
                replies = r_list
                next_wait_id = w_id
                vars_state = v_next
                handoff = h_off
                break

    if not replies or not chosen_flow:
        return {"ok": True}

    for rep in replies:
        delay = min(10.0, max(0.0, float(rep.get("delay_seconds") or 0)))
        if delay > 0:
            time.sleep(delay)
        extra = media_payload(db, rep.get("media_id"))
        try:
            bridge(db, "send", chat=sender, text=rep.get("text") or "", **extra)
            db.insert(
                "bot_logs",
                {
                    "id": uid(),
                    "chat_id": sender,
                    "phone": phone_num,
                    "recipient_name": display_name,
                    "incoming_text": incoming_text[:300],
                    "reply_text": (rep.get("text") or "")[:500],
                    "flow_name": chosen_flow["name"],
                    "node_title": rep.get("title") or "",
                    "at": stamp(),
                },
            )
        except Exception:
            pass

    col("bot_sessions").update_one(
        {"ws": ws, "chat_id": sender},
        {
            "$set": {
                "ws": ws,
                "chat_id": sender,
                "flow_id": chosen_flow["id"],
                "current_node_id": next_wait_id,
                "variables": vars_state,
                "handoff": handoff,
                "updated_at": stamp(),
            }
        },
        upsert=True,
    )
    return {"ok": True, "replied": len(replies)}
