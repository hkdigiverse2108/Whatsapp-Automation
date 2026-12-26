"""Authenticated user profile, sessions, and notifications routes."""

from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.database import get_db
from app.models.models import AuthenticationSession, Notification, User, Workspace
from app.services.auth_service import require_current_user, utcnow

router = APIRouter(prefix="/user", tags=["user"])


class ProfileUpdateRequest(BaseModel):
    full_name: str = Field(min_length=2, max_length=120)
    company_name: str = Field(default="", max_length=160)
    mobile_number: str = Field(default="", max_length=30)


@router.get("/profile")
def get_profile(user: User = Depends(require_current_user), db: Session = Depends(get_db)):
    ws = db.get(Workspace, user.workspace_id) if user.workspace_id else None
    return {
        "id": user.id,
        "workspace_id": user.workspace_id,
        "workspace_uuid": ws.uuid if ws else None,
        "full_name": user.full_name or user.display_name,
        "company_name": user.company_name,
        "email": user.email,
        "mobile_number": user.mobile_number,
        "role": user.role,
        "account_status": user.account_status,
        "created_at": user.created_at.isoformat() if user.created_at else None,
        "last_login_at": user.last_login_at.isoformat() if user.last_login_at else None,
    }


@router.put("/profile")
def update_profile(
    payload: ProfileUpdateRequest,
    user: User = Depends(require_current_user),
    db: Session = Depends(get_db),
):
    user.full_name = payload.full_name.strip()
    user.display_name = payload.full_name.strip()
    user.company_name = payload.company_name.strip()
    user.mobile_number = payload.mobile_number.strip()
    db.commit()
    return {"ok": True}


@router.get("/sessions")
def list_sessions(user: User = Depends(require_current_user), db: Session = Depends(get_db)):
    rows = (
        db.query(AuthenticationSession)
        .filter(AuthenticationSession.user_id == user.id, AuthenticationSession.revoked_at.is_(None))
        .order_by(AuthenticationSession.created_at.desc())
        .all()
    )
    return [
        {
            "id": s.id,
            "user_agent": s.user_agent,
            "ip_address": s.ip_address,
            "created_at": s.created_at.isoformat() if s.created_at else None,
            "expires_at": s.expires_at.isoformat() if s.expires_at else None,
        }
        for s in rows
    ]


@router.delete("/sessions/{session_id}")
def revoke_session(session_id: int, user: User = Depends(require_current_user), db: Session = Depends(get_db)):
    sess = db.get(AuthenticationSession, session_id)
    if not sess or sess.user_id != user.id:
        raise HTTPException(404, "Session not found.")
    sess.revoked_at = utcnow()
    db.commit()
    return {"ok": True}


@router.get("/notifications")
def list_notifications(user: User = Depends(require_current_user), db: Session = Depends(get_db)):
    rows = (
        db.query(Notification)
        .filter(Notification.user_id == user.id)
        .order_by(Notification.created_at.desc())
        .limit(30)
        .all()
    )
    unread = sum(1 for r in rows if not r.is_read)
    return {
        "unread_count": unread,
        "items": [
            {
                "id": n.id,
                "title": n.title,
                "message": n.message,
                "category": n.category,
                "is_read": n.is_read,
                "created_at": n.created_at.isoformat() if n.created_at else None,
            }
            for n in rows
        ],
    }


@router.post("/notifications/read-all")
def mark_all_notifications_read(user: User = Depends(require_current_user), db: Session = Depends(get_db)):
    db.query(Notification).filter(Notification.user_id == user.id, Notification.is_read.is_(False)).update(
        {"is_read": True}
    )
    db.commit()
    return {"ok": True}
