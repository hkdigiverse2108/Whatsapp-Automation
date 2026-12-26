"""Super Admin dashboard, user management, and global settings routes."""

from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, EmailStr, Field
from sqlalchemy.orm import Session

from app.database import get_db
from app.models.models import (
    AccountLimit,
    AdminAuditLog,
    AuthenticationSession,
    Campaign,
    Contact,
    Notification,
    User,
)
from app.services.auth_service import create_user_with_workspace, require_super_admin, utcnow

router = APIRouter(prefix="/admin", tags=["admin"])


class AdminCreateUserRequest(BaseModel):
    full_name: str = Field(min_length=2, max_length=120)
    company_name: str = Field(default="", max_length=160)
    email: EmailStr
    mobile_number: str = Field(default="", max_length=30)
    temporary_password: str = Field(min_length=8, max_length=128)
    account_status: str = "active"
    max_daily_limit: int = Field(default=100, ge=1, le=5000)


class StatusUpdateRequest(BaseModel):
    account_status: str


class LimitsUpdateRequest(BaseModel):
    max_daily_limit: int = Field(ge=1, le=5000)
    can_export: bool = True
    can_auto_send: bool = True
    can_use_demo: bool = True


@router.get("/dashboard")
def admin_dashboard(admin: User = Depends(require_super_admin), db: Session = Depends(get_db)):
    users = db.query(User).filter(User.account_status != "deleted").all()
    total_campaigns = db.query(Campaign).count()
    active_campaigns = db.query(Campaign).filter(Campaign.status == "active").count()
    total_contacts = db.query(Contact).count()
    return {
        "total_users": len(users),
        "active_users": sum(1 for u in users if u.account_status == "active"),
        "pending_approval_users": sum(1 for u in users if u.account_status == "pending_approval"),
        "suspended_users": sum(1 for u in users if u.account_status == "suspended"),
        "total_campaigns": total_campaigns,
        "active_campaigns": active_campaigns,
        "total_contacts": total_contacts,
    }


@router.get("/users")
def list_users(
    status: str = Query(default="all"),
    search: str = Query(default=""),
    admin: User = Depends(require_super_admin),
    db: Session = Depends(get_db),
):
    q = db.query(User).filter(User.account_status != "deleted")
    if status != "all":
        q = q.filter(User.account_status == status)
    if search.strip():
        like = f"%{search.strip()}%"
        q = q.filter((User.full_name.ilike(like)) | (User.email.ilike(like)) | (User.company_name.ilike(like)))
    users = q.order_by(User.created_at.desc()).all()

    result = []
    for u in users:
        lim = db.query(AccountLimit).filter(AccountLimit.user_id == u.id).first()
        camp_count = db.query(Campaign).filter(Campaign.workspace_id == u.workspace_id).count() if u.workspace_id else 0
        result.append(
            {
                "id": u.id,
                "workspace_id": u.workspace_id,
                "full_name": u.full_name or u.display_name,
                "company_name": u.company_name,
                "email": u.email,
                "mobile_number": u.mobile_number,
                "role": u.role,
                "account_status": u.account_status,
                "max_daily_limit": lim.max_daily_limit if lim else 100,
                "total_campaigns": camp_count,
                "created_at": u.created_at.isoformat() if u.created_at else None,
                "last_login_at": u.last_login_at.isoformat() if u.last_login_at else None,
            }
        )
    return result


@router.post("/users", status_code=201)
def admin_create_user(
    payload: AdminCreateUserRequest,
    admin: User = Depends(require_super_admin),
    db: Session = Depends(get_db),
):
    email_norm = payload.email.lower().strip()
    if db.query(User).filter(User.email == email_norm).first():
        raise HTTPException(409, "An account with this email already exists.")
    user = create_user_with_workspace(
        db,
        full_name=payload.full_name,
        company_name=payload.company_name,
        email=email_norm,
        mobile_number=payload.mobile_number,
        password=payload.temporary_password,
        role="standard_user",
        account_status=payload.account_status,
        max_daily_limit=payload.max_daily_limit,
    )
    user.must_change_password = True
    db.add(
        AdminAuditLog(
            admin_user_id=admin.id,
            target_user_id=user.id,
            action="create_user",
            details=f"Created user {email_norm} with status {payload.account_status}",
        )
    )
    db.commit()
    return {"id": user.id, "email": user.email, "account_status": user.account_status}


@router.patch("/users/{user_id}/status")
def update_user_status(
    user_id: int,
    payload: StatusUpdateRequest,
    admin: User = Depends(require_super_admin),
    db: Session = Depends(get_db),
):
    if payload.account_status not in ("active", "pending_approval", "suspended", "deactivated"):
        raise HTTPException(422, "Invalid account status.")
    target = db.get(User, user_id)
    if not target:
        raise HTTPException(404, "User not found.")
    if target.id == admin.id and payload.account_status != "active":
        raise HTTPException(400, "Cannot suspend or deactivate your own Super Admin account.")

    target.account_status = payload.account_status
    target.is_active = payload.account_status == "active"
    if payload.account_status in ("suspended", "deactivated"):
        db.query(AuthenticationSession).filter(AuthenticationSession.user_id == target.id).update({"revoked_at": utcnow()})
        if target.workspace_id:
            db.query(Campaign).filter(
                Campaign.workspace_id == target.workspace_id, Campaign.status == "active"
            ).update({"status": "paused"})
    elif payload.account_status == "active" and target.workspace_id:
        db.add(
            Notification(
                workspace_id=target.workspace_id,
                user_id=target.id,
                title="Account Approved",
                message="Your HK Connect account is now active.",
                category="account",
            )
        )
    db.add(
        AdminAuditLog(
            admin_user_id=admin.id,
            target_user_id=target.id,
            action="update_status",
            details=f"Changed status to {payload.account_status}",
        )
    )
    db.commit()
    return {"ok": True, "account_status": target.account_status}


@router.patch("/users/{user_id}/limits")
def update_user_limits(
    user_id: int,
    payload: LimitsUpdateRequest,
    admin: User = Depends(require_super_admin),
    db: Session = Depends(get_db),
):
    target = db.get(User, user_id)
    if not target:
        raise HTTPException(404, "User not found.")
    lim = db.query(AccountLimit).filter(AccountLimit.user_id == user_id).first()
    if not lim:
        lim = AccountLimit(user_id=user_id)
        db.add(lim)
    lim.max_daily_limit = payload.max_daily_limit
    lim.can_export = payload.can_export
    lim.can_auto_send = payload.can_auto_send
    lim.can_use_demo = payload.can_use_demo
    db.add(
        AdminAuditLog(
            admin_user_id=admin.id,
            target_user_id=user_id,
            action="update_limits",
            details=f"Updated max_daily_limit={payload.max_daily_limit}",
        )
    )
    db.commit()
    return {"ok": True}


@router.post("/users/{user_id}/revoke-sessions")
def revoke_user_sessions(
    user_id: int,
    admin: User = Depends(require_super_admin),
    db: Session = Depends(get_db),
):
    db.query(AuthenticationSession).filter(AuthenticationSession.user_id == user_id).update({"revoked_at": utcnow()})
    db.add(AdminAuditLog(admin_user_id=admin.id, target_user_id=user_id, action="revoke_sessions", details="Revoked all sessions"))
    db.commit()
    return {"ok": True}


@router.delete("/users/{user_id}")
def delete_user(user_id: int, admin: User = Depends(require_super_admin), db: Session = Depends(get_db)):
    target = db.get(User, user_id)
    if not target:
        raise HTTPException(404, "User not found.")
    if target.role == "super_admin":
        super_admins = db.query(User).filter(User.role == "super_admin", User.account_status != "deleted").count()
        if super_admins <= 1:
            raise HTTPException(400, "Cannot delete the last remaining Super Admin account.")
    target.account_status = "deleted"
    target.is_active = False
    db.query(AuthenticationSession).filter(AuthenticationSession.user_id == target.id).update({"revoked_at": utcnow()})
    db.add(AdminAuditLog(admin_user_id=admin.id, target_user_id=target.id, action="delete_user", details="Soft-deleted user"))
    db.commit()
    return {"ok": True}
