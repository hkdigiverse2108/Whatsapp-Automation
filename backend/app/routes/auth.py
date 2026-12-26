"""Authentication routes for HK Connect."""

from __future__ import annotations

import secrets
from datetime import timedelta

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import BaseModel, EmailStr, Field
from sqlalchemy.orm import Session

from app.database import get_db
from app.models.models import (
    AuthenticationSession,
    LoginAttempt,
    Notification,
    PasswordResetToken,
    User,
    Workspace,
)
from app.services.auth_service import (
    SESSION_COOKIE_NAME,
    check_rate_limit,
    create_session,
    create_user_with_workspace,
    get_optional_user,
    hash_password,
    hash_token,
    require_current_user,
    utcnow,
    verify_password,
)
from app.services.settings_service import get_setting

router = APIRouter(prefix="/auth", tags=["auth"])


class RegisterRequest(BaseModel):
    full_name: str = Field(min_length=2, max_length=120)
    company_name: str = Field(default="", max_length=160)
    email: EmailStr
    mobile_number: str = Field(default="", max_length=30)
    password: str = Field(min_length=8, max_length=128)
    confirm_password: str = Field(min_length=8, max_length=128)
    accept_terms: bool = True


class LoginRequest(BaseModel):
    email: EmailStr
    password: str = Field(min_length=1, max_length=128)
    remember_me: bool = False


class ForgotPasswordRequest(BaseModel):
    email: EmailStr


class ResetPasswordRequest(BaseModel):
    token: str
    new_password: str = Field(min_length=8, max_length=128)
    confirm_password: str = Field(min_length=8, max_length=128)


class ChangePasswordRequest(BaseModel):
    current_password: str
    new_password: str = Field(min_length=8, max_length=128)
    confirm_password: str = Field(min_length=8, max_length=128)


def _serialize_user(db: Session, user: User) -> dict:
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
        "must_change_password": user.must_change_password,
        "last_login_at": user.last_login_at.isoformat() if user.last_login_at else None,
    }


@router.post("/register", status_code=201)
def register(payload: RegisterRequest, db: Session = Depends(get_db)):
    if not payload.accept_terms:
        raise HTTPException(422, "You must accept the Terms and Privacy Policy.")
    if payload.password != payload.confirm_password:
        raise HTTPException(422, "Passwords do not match.")

    reg_enabled = bool(get_setting(db, "registration_enabled", True))
    if not reg_enabled:
        raise HTTPException(403, "New registrations are currently disabled by the administrator.")

    email_norm = payload.email.lower().strip()
    if db.query(User).filter(User.email == email_norm).first():
        raise HTTPException(409, "An account with this email already exists.")

    approval_required = bool(get_setting(db, "require_admin_approval", False))
    status = "pending_approval" if approval_required else "active"

    # First user in a fresh system becomes super_admin automatically; all others are standard_user
    is_first_user = db.query(User).count() == 0
    role = "super_admin" if is_first_user else "standard_user"
    if is_first_user:
        status = "active"

    user = create_user_with_workspace(
        db,
        full_name=payload.full_name,
        company_name=payload.company_name,
        email=email_norm,
        mobile_number=payload.mobile_number,
        password=payload.password,
        role=role,
        account_status=status,
    )
    db.commit()
    return {
        "message": "Account created. Pending administrator approval." if status == "pending_approval" else "Account created successfully.",
        "user": _serialize_user(db, user),
    }


@router.post("/login")
def login(payload: LoginRequest, request: Request, response: Response, db: Session = Depends(get_db)):
    email_norm = payload.email.lower().strip()
    ip_addr = request.client.host if request.client else ""
    check_rate_limit(db, email_norm, ip_addr)

    user = db.query(User).filter(User.email == email_norm).first()
    if not user or not verify_password(payload.password, user.password_hash):
        db.add(LoginAttempt(email=email_norm, ip_address=ip_addr, succeeded=False))
        db.commit()
        raise HTTPException(401, "Invalid email or password.")

    if user.account_status == "pending_approval":
        raise HTTPException(403, "Your account is pending administrator approval.")
    if user.account_status in ("suspended", "deactivated", "deleted"):
        raise HTTPException(403, f"Your account is {user.account_status}. Please contact support.")

    db.add(LoginAttempt(email=email_norm, ip_address=ip_addr, succeeded=True))
    token = create_session(
        db,
        user,
        user_agent=request.headers.get("User-Agent", ""),
        ip_address=ip_addr,
        remember_me=payload.remember_me,
    )
    db.commit()

    response.set_cookie(
        key=SESSION_COOKIE_NAME,
        value=token,
        httponly=True,
        samesite="lax",
        max_age=30 * 86400 if payload.remember_me else 86400,
    )
    return {"user": _serialize_user(db, user), "token": token}


@router.post("/logout")
def logout(request: Request, response: Response, db: Session = Depends(get_db)):
    raw_token = request.cookies.get(SESSION_COOKIE_NAME)
    if raw_token:
        sess = db.query(AuthenticationSession).filter(AuthenticationSession.token_hash == hash_token(raw_token)).first()
        if sess:
            sess.revoked_at = utcnow()
            db.commit()
    response.delete_cookie(SESSION_COOKIE_NAME)
    return {"ok": True}


@router.get("/me")
def me(request: Request, db: Session = Depends(get_db)):
    user = get_optional_user(request, db)
    if not user:
        raise HTTPException(401, "Not authenticated.")
    return {"user": _serialize_user(db, user)}


@router.post("/forgot-password")
def forgot_password(payload: ForgotPasswordRequest, db: Session = Depends(get_db)):
    user = db.query(User).filter(User.email == payload.email.lower().strip()).first()
    if user:
        raw_token = secrets.token_urlsafe(32)
        db.add(
            PasswordResetToken(
                user_id=user.id,
                token_hash=hash_token(raw_token),
                expires_at=utcnow() + timedelta(hours=1),
            )
        )
        db.commit()
    return {
        "message": "If an account with that email exists, a password reset request has been recorded. Contact your administrator if SMTP is not configured."
    }


@router.post("/reset-password")
def reset_password(payload: ResetPasswordRequest, db: Session = Depends(get_db)):
    if payload.new_password != payload.confirm_password:
        raise HTTPException(422, "Passwords do not match.")
    rec = (
        db.query(PasswordResetToken)
        .filter(
            PasswordResetToken.token_hash == hash_token(payload.token),
            PasswordResetToken.used_at.is_(None),
        )
        .first()
    )
    if not rec:
        raise HTTPException(400, "Invalid or expired reset token.")
    expires_at = rec.expires_at
    if expires_at.tzinfo is None:
        from datetime import timezone
        expires_at = expires_at.replace(tzinfo=timezone.utc)
    if expires_at < utcnow():
        raise HTTPException(400, "Reset token has expired.")

    user = db.get(User, rec.user_id)
    if not user:
        raise HTTPException(404, "User not found.")
    user.password_hash = hash_password(payload.new_password)
    user.must_change_password = False
    rec.used_at = utcnow()
    db.query(AuthenticationSession).filter(AuthenticationSession.user_id == user.id).update({"revoked_at": utcnow()})
    db.commit()
    return {"message": "Password reset successfully."}


@router.post("/change-password")
def change_password(
    payload: ChangePasswordRequest,
    request: Request,
    user: User = Depends(require_current_user),
    db: Session = Depends(get_db),
):
    if payload.new_password != payload.confirm_password:
        raise HTTPException(422, "New passwords do not match.")
    if not verify_password(payload.current_password, user.password_hash):
        raise HTTPException(400, "Current password is incorrect.")

    user.password_hash = hash_password(payload.new_password)
    user.must_change_password = False
    current_tok = request.cookies.get(SESSION_COOKIE_NAME)
    current_hash = hash_token(current_tok) if current_tok else None
    q = db.query(AuthenticationSession).filter(
        AuthenticationSession.user_id == user.id,
        AuthenticationSession.revoked_at.is_(None),
    )
    if current_hash:
        q = q.filter(AuthenticationSession.token_hash != current_hash)
    q.update({"revoked_at": utcnow()})
    if user.workspace_id:
        db.add(
            Notification(
                workspace_id=user.workspace_id,
                user_id=user.id,
                title="Password Changed",
                message="Your password was updated and other active sessions were signed out.",
                category="security",
            )
        )
    db.commit()
    return {"message": "Password changed successfully."}
