"""WhatsApp Web dedicated Chrome session routes."""
from __future__ import annotations

from fastapi import APIRouter, Depends
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.database import get_db
from app.schemas import OpenChatRequest
from app.services.browser_service import WHATSAPP_WEB_URL, browser_service

router = APIRouter(prefix="/api/whatsapp", tags=["whatsapp"])


class ConfirmPayload(BaseModel):
    notes: str = ""


class DisconnectPayload(BaseModel):
    expired: bool = False
    reason: str = ""


@router.get("/status")
def get_whatsapp_status(db: Session = Depends(get_db)):
    return browser_service.get_status(db)


@router.post("/connect")
def connect_whatsapp(db: Session = Depends(get_db)):
    result = browser_service.launch_whatsapp_web(db, WHATSAPP_WEB_URL)
    db.commit()
    return result


@router.post("/open")
def open_whatsapp_web(db: Session = Depends(get_db)):
    result = browser_service.launch_whatsapp_web(db, WHATSAPP_WEB_URL)
    db.commit()
    return result


@router.post("/confirm-connected")
def confirm_whatsapp_connected(payload: ConfirmPayload, db: Session = Depends(get_db)):
    result = browser_service.confirm_connected(db, notes=payload.notes)
    db.commit()
    return result


@router.post("/disconnect")
def disconnect_whatsapp(payload: DisconnectPayload | None = None, db: Session = Depends(get_db)):
    p = payload or DisconnectPayload()
    result = browser_service.mark_disconnected(db, expired=p.expired, reason=p.reason)
    db.commit()
    return result


@router.post("/open-chat")
def open_contact_chat(payload: OpenChatRequest, db: Session = Depends(get_db)):
    return browser_service.open_chat_for_contact(db, payload.phone, payload.message)
