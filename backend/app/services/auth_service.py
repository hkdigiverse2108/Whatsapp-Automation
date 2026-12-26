"""Authentication, session management, and RBAC dependencies for HK Connect."""

from __future__ import annotations

import hashlib
import secrets
import uuid
from datetime import datetime, timedelta, timezone

import bcrypt
from fastapi import Depends, HTTPException, Request
from sqlalchemy.orm import Session

from app.database import get_db
from app.models.models import (
    AccountLimit,
    AuthenticationSession,
    LoginAttempt,
    Notification,
    User,
    Workspace,
)

SESSION_COOKIE_NAME = "hk_session"
MAX_FAILED_ATTEMPTS = 10
LOCKOUT_MINUTES = 15


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


def hash_password(password: str) -> str:
    return bcrypt.hashpw(password.encode("utf-8"), bcrypt.gensalt()).decode("utf-8")


def verify_password(password: str, password_hash: str) -> bool:
    if not password_hash:
        return False
    try:
        return bcrypt.checkpw(password.encode("utf-8"), password_hash.encode("utf-8"))
    except Exception:
        return False


def hash_token(raw_token: str) -> str:
    return hashlib.sha256(raw_token.encode("utf-8")).hexdigest()


def create_user_with_workspace(
    db: Session,
    *,
    full_name: str,
    company_name: str,
    email: str,
    mobile_number: str,
    password: str,
    role: str = "standard_user",
    account_status: str = "active",
    max_daily_limit: int = 100,
) -> User:
    ws = Workspace(
        uuid=f"ws_{uuid.uuid4().hex[:16]}",
        name=company_name or f"{full_name}'s Workspace",
        is_active=True,
    )
    db.add(ws)
    db.flush()

    user = User(
        workspace_id=ws.id,
        username=email.lower().strip(),
        display_name=full_name.strip(),
        full_name=full_name.strip(),
        company_name=company_name.strip(),
        email=email.lower().strip(),
        mobile_number=mobile_number.strip(),
        password_hash=hash_password(password),
        role=role,
        account_status=account_status,
        is_active=(account_status == "active"),
    )
    db.add(user)
    db.flush()

    ws.owner_user_id = user.id
    db.add(AccountLimit(user_id=user.id, max_daily_limit=max_daily_limit))
    db.add(
        Notification(
            workspace_id=ws.id,
            user_id=user.id,
            title="Account Created",
            message=f"Welcome to HK Connect, {user.full_name}!",
            category="account",
        )
    )
    db.flush()
    return user


def create_session(
    db: Session,
    user: User,
    *,
    user_agent: str = "",
    ip_address: str = "",
    remember_me: bool = False,
) -> str:
    raw_token = secrets.token_urlsafe(48)
    ttl = timedelta(days=30 if remember_me else 1)
    sess = AuthenticationSession(
        user_id=user.id,
        workspace_id=user.workspace_id,
        token_hash=hash_token(raw_token),
        user_agent=user_agent[:255],
        ip_address=ip_address[:64],
        expires_at=utcnow() + ttl,
    )
    db.add(sess)
    user.last_login_at = utcnow()
    db.flush()
    return raw_token


def check_rate_limit(db: Session, email: str, ip_address: str) -> None:
    cutoff = utcnow() - timedelta(minutes=LOCKOUT_MINUTES)
    recent_failures = (
        db.query(LoginAttempt)
        .filter(
            LoginAttempt.email == email.lower().strip(),
            LoginAttempt.succeeded.is_(False),
            LoginAttempt.created_at >= cutoff,
        )
        .count()
    )
    if recent_failures >= MAX_FAILED_ATTEMPTS:
        raise HTTPException(429, "Too many failed login attempts. Please try again later.")


def _extract_token(request: Request) -> str | None:
    cookie_tok = request.cookies.get(SESSION_COOKIE_NAME)
    if cookie_tok:
        return cookie_tok
    auth_header = request.headers.get("Authorization", "")
    if auth_header.lower().startswith("bearer "):
        return auth_header[7:].strip()
    return None


def get_optional_user(request: Request, db: Session = Depends(get_db)) -> User | None:
    raw_token = _extract_token(request)
    if not raw_token:
        return None
    sess = (
        db.query(AuthenticationSession)
        .filter(
            AuthenticationSession.token_hash == hash_token(raw_token),
            AuthenticationSession.revoked_at.is_(None),
        )
        .first()
    )
    if not sess:
        return None
    expires_at = sess.expires_at
    if expires_at.tzinfo is None:
        expires_at = expires_at.replace(tzinfo=timezone.utc)
    if expires_at < utcnow():
        return None
    user = db.get(User, sess.user_id)
    if not user or user.account_status in ("suspended", "deactivated", "deleted"):
        return None
    return user


def require_current_user(request: Request, db: Session = Depends(get_db)) -> User:
    user = get_optional_user(request, db)
    if not user:
        raise HTTPException(401, "Authentication required.")
    if user.account_status == "pending_approval":
        raise HTTPException(403, "Account is pending administrator approval.")
    if user.account_status != "active":
        raise HTTPException(403, f"Account is {user.account_status}.")
    return user


def require_super_admin(user: User = Depends(require_current_user)) -> User:
    if user.role != "super_admin":
        raise HTTPException(403, "Super Admin access required.")
    return user
