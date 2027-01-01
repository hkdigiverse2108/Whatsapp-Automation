from datetime import timedelta
from email.message import EmailMessage
import html, hmac, hashlib, re, secrets, smtplib, ssl
from functools import lru_cache
from fastapi import APIRouter, HTTPException, Request, Response
from pydantic import BaseModel, EmailStr, Field
from pymongo import ReturnDocument
import bcrypt
from app.config import settings
from app.services.access import invalidate
from app.database import Workspace, col, check, now, stamp

router = APIRouter(prefix="/auth")
COOKIE = "hk_session"


def digest(s):
    return hashlib.sha256(s.encode()).hexdigest()


def strong(p):
    check(
        12 <= len(p) <= 72
        and all(re.search(x, p) for x in ["[a-z]", "[A-Z]", "[0-9]", r"[^a-zA-Z0-9]"])
        and re.fullmatch("[!-~]+", p),
        "Use 12–72 visible ASCII characters with uppercase, lowercase, a number and a symbol.",
    )
    return bcrypt.hashpw(p.encode(), bcrypt.gensalt(rounds=12)).decode()


@lru_cache
def timing_hash():
    return strong("X5!" + secrets.token_hex(18) + "z")


def public(u):
    return {
        k: v
        for k, v in u.items()
        if k not in ("_id", "password_hash", "prefs", "writes")
    }


def token(req):
    return digest(req.cookies.get(COOKIE, ""))


def current(req):
    s = col("sessions").find_one({"_id": token(req), "expires": {"$gt": now()}})
    u = s and col("users").find_one(
        {"id": s["user_id"], "version": s["version"], "account_status": "active"}
    )
    check(u, "Please sign in again.", 401)
    workspace = req.headers.get("x-hk-workspace")
    check(
        not workspace or workspace == u["workspace_uuid"],
        "Account changed. Sign in again.",
        401,
    )
    req.state.expires = s["expires"]
    req.state.user = u
    return u


def require_current_user(request: Request):
    user = current(request)
    db = Workspace(user)
    parts = request.url.path.split("/")[2:]
    key = parts[0]
    feature = {
        "activity-logs": "logs",
        "groups": "contacts",
        "imports": "contacts",
        "backups": "settings",
    }.get(key, key)
    if key == "whatsapp" and parts[1] not in ("connect", "disconnect", "status"):
        feature = "inbox"
    if key == "whatsapp" and parts[1] == "status" and db.allowed("inbox"):
        return
    if key == "settings" and request.method == "GET":
        return
    if key == "bot" and (db.allowed("inbox") or db.allowed("campaigns")):
        return
    if key == "theme":
        return
    check(db.allowed(feature), "This feature is disabled by your super admin.", 403)


def require_super_admin(request: Request):
    check(current(request)["role"] == "super_admin", "Super admin only.", 403)


def throttle(key, seconds, limit):
    n = now()
    r = col("rates").find_one_and_update(
        {"_id": digest(key + ":" + str(int(n.timestamp()) // seconds))},
        {
            "$inc": {"n": 1},
            "$setOnInsert": {"expires": n + timedelta(seconds=seconds * 2)},
        },
        upsert=True,
        return_document=ReturnDocument.AFTER,
    )
    check(r["n"] <= limit, "Too many attempts. Please wait and try again.", 429)


def mail(u, code):
    m = EmailMessage()
    m["From"] = settings.smtp_from
    m["To"] = u["email"]
    m["Subject"] = "Your HK Connect sign-in code"
    m.set_content(
        f"Your HK Connect code is {code}. It expires in 5 minutes. Never share your code."
    )
    m.add_alternative(
        f"""<div style="background:#eef5f4;padding:28px 12px;font:15px Arial;color:#163232">
    <div style="max-width:460px;margin:auto;background:white;border-radius:18px;overflow:hidden">
    <div style="background:#075e54;color:white;font-size:20px;font-weight:bold;padding:22px 30px">HK Connect</div>
    <div style="padding:26px 30px"><h2 style="margin:0 0 18px">Verify your sign-in</h2>
    <p>Hello {html.escape(u["full_name"])},</p><p>Enter this code to open your workspace.</p>
    <div style="background:#e2f7f0;color:#036854;border-radius:12px;font:bold 32px monospace;letter-spacing:6px;padding:18px;text-align:center">{code}</div>
    <p>Expires in <b>5 minutes</b>. Use it once and keep it private.</p>
    <hr style="border:0;border-top:1px solid #dde6e5;margin:22px 0">
    <small style="color:#546664">Didn't request this? Change your password and contact your administrator. Our team will never ask for a code.</small></div></div></div>""",
        subtype="html",
    )
    ctx = ssl.create_default_context()
    smtp = smtplib.SMTP_SSL if settings.smtp_ssl else smtplib.SMTP
    with smtp(
        settings.smtp_host,
        settings.smtp_port,
        timeout=15,
        **({"context": ctx} if settings.smtp_ssl else {}),
    ) as s:
        if not settings.smtp_ssl:
            s.starttls(context=ctx)
        if settings.smtp_username:
            s.login(settings.smtp_username, settings.smtp_password)
        s.send_message(m)


def otp_hash(challenge, code):
    return hmac.digest(
        settings.otp_secret.encode(), (challenge + code).encode(), "sha256"
    ).hex()


class Login(BaseModel):
    email: EmailStr
    password: str = Field(min_length=1, max_length=72)


class Verify(BaseModel):
    challenge: str = Field(pattern=r"^[\w-]{43}$")
    code: str = Field(pattern=r"^[0-9]{6}$")


@router.post("/login")
def login(data: Login, request: Request):
    email = data.email.lower()
    throttle("account:" + email, 600, 10)
    throttle("ip:" + request.client.host, 60, 80)
    u = col("users").find_one({"email": email})
    valid = bcrypt.checkpw(
        data.password.encode()[:72],
        (u["password_hash"] if u else timing_hash()).encode(),
    )
    check(
        valid
        and len(data.password.encode()) <= 72
        and u
        and u["account_status"] == "active",
        "Invalid credentials or account disabled.",
        401,
    )
    throttle("mail:" + email, 60, 2)
    challenge = secrets.token_urlsafe(32)
    code = f"{secrets.randbelow(1000000):06d}"
    record = dict(
        _id=u["id"],
        challenge=challenge,
        user_id=u["id"],
        version=u["version"],
        expires=now() + timedelta(minutes=5),
        attempts=0,
        proof=otp_hash(challenge, code),
    )
    col("otp").replace_one({"_id": u["id"]}, record, upsert=True)
    try:
        mail(u, code)
    except (OSError, ValueError, smtplib.SMTPException):
        col("otp").delete_one({"challenge": challenge})
        raise HTTPException(
            503, "Could not deliver a code. Check the email configuration."
        )
    return {"challenge": challenge, "expires_in": 300}


@router.post("/verify")
def verify(data: Verify, response: Response, request: Request):
    throttle("verify:" + request.client.host, 60, 100)
    query = {
        "challenge": data.challenge,
        "expires": {"$gt": now()},
        "attempts": {"$lt": 5},
    }
    r = col("otp").find_one_and_update(query, {"$inc": {"attempts": 1}})
    msg = "Code invalid or expired. Request another code after five attempts."
    check(
        r and hmac.compare_digest(r["proof"], otp_hash(data.challenge, data.code)),
        msg,
        401,
    )
    check(
        col("otp")
        .delete_one(
            {"_id": r["_id"], "challenge": data.challenge, "expires": {"$gt": now()}}
        )
        .deleted_count,
        msg,
        401,
    )
    u = col("users").find_one_and_update(
        {"id": r["user_id"], "version": r["version"], "account_status": "active"},
        {"$set": {"last_login_at": stamp()}},
        return_document=ReturnDocument.AFTER,
    )
    check(u, msg, 401)
    # Absolute lifetime from OTP verification, never extended by activity.
    seconds = 5 * 3600 if u["role"] == "super_admin" else 12 * 3600
    issued = now()
    raw = secrets.token_urlsafe(32)
    col("sessions").delete_one({"_id": token(request)})
    col("sessions").insert_one(
        dict(
            _id=digest(raw),
            user_id=u["id"],
            version=u["version"],
            issued=issued,
            expires=issued + timedelta(seconds=seconds),
        )
    )
    Workspace(u).log("system", "login", "Signed in with email verification")
    response.set_cookie(
        COOKIE,
        raw,
        httponly=True,
        secure=settings.cookie_secure,
        samesite="lax",
        max_age=seconds,
    )
    return {"user": public(u)}


@router.get("/me")
def me(request: Request):
    u = current(request)
    return {
        "user": public(u),
        "remaining_ms": max(
            0, int((request.state.expires - now()).total_seconds() * 1000)
        ),
    }


@router.get("/access")
def access(request: Request):
    u = current(request)
    return {"revision": u["revision"], "id": u["id"]}


@router.post("/logout")
def logout(request: Request, response: Response):
    session = col("sessions").find_one_and_delete({"_id": token(request)})
    if session:
        invalidate(session["user_id"])
    response.delete_cookie(COOKIE)
    return {"ok": True}


def revoke(u, **changes):
    result = col("users").update_one(
        {"id": u["id"], "version": u["version"]},
        {"$set": changes, "$inc": {"version": 1, "revision": 1}},
    )
    check(result.matched_count, "Account changed. Refresh.", 409)
    invalidate(u["id"])
    col("otp").delete_many({"user_id": u["id"], "version": u["version"]})
    col("sessions").delete_many({"user_id": u["id"], "version": u["version"]})


class ChangeRequest(BaseModel):
    current_password: str = Field(min_length=1, max_length=72)
    new_password: str
    confirm_password: str


class Change(ChangeRequest):
    challenge: str = Field(pattern=r"^[\w-]{43}$")
    code: str = Field(pattern=r"^[0-9]{6}$")


def validate_change_passwords(u, d: ChangeRequest):
    check(
        len(d.current_password.encode()) <= 72
        and bcrypt.checkpw(d.current_password.encode(), u["password_hash"].encode()),
        "Incorrect current password.",
    )
    check(
        d.new_password == d.confirm_password and d.new_password != d.current_password,
        "Confirm a different new password.",
    )
    return strong(d.new_password)


@router.post("/change-password/request")
def request_change_password(d: ChangeRequest, request: Request):
    u = current(request)
    check(u["role"] == "super_admin", "Contact admin to change password.", 403)
    throttle("change:" + u["email"], 600, 6)
    validate_change_passwords(u, d)
    throttle("mail:" + u["email"], 60, 2)
    challenge = secrets.token_urlsafe(32)
    code = f"{secrets.randbelow(1000000):06d}"
    otp_id = f"pwd:{u['id']}"
    record = dict(
        _id=otp_id,
        challenge=challenge,
        user_id=u["id"],
        version=u["version"],
        expires=now() + timedelta(minutes=5),
        attempts=0,
        proof=otp_hash(challenge, code),
    )
    col("otp").replace_one({"_id": otp_id}, record, upsert=True)
    try:
        mail(u, code)
    except (OSError, ValueError, smtplib.SMTPException):
        col("otp").delete_one({"challenge": challenge})
        raise HTTPException(
            503, "Could not deliver a code. Check the email configuration."
        )
    return {"challenge": challenge, "expires_in": 300, "email": u["email"]}


@router.post("/change-password")
def change(d: Change, request: Request):
    u = current(request)
    check(u["role"] == "super_admin", "Contact admin to change password.", 403)
    throttle("change:" + u["email"], 600, 6)
    new_hash = validate_change_passwords(u, d)
    otp_id = f"pwd:{u['id']}"
    query = {
        "_id": otp_id,
        "challenge": d.challenge,
        "expires": {"$gt": now()},
        "attempts": {"$lt": 5},
    }
    r = col("otp").find_one_and_update(query, {"$inc": {"attempts": 1}})
    msg = "Code invalid or expired. Request another code."
    check(
        r and hmac.compare_digest(r["proof"], otp_hash(d.challenge, d.code)),
        msg,
        401,
    )
    check(
        col("otp")
        .delete_one(
            {"_id": otp_id, "challenge": d.challenge, "expires": {"$gt": now()}}
        )
        .deleted_count,
        msg,
        401,
    )
    revoke(u, password_hash=new_hash)
    Workspace(u).log(
        "system", "password", "Password changed with email OTP verification. Sessions revoked."
    )
    return {"ok": True}


@router.get("/events")
def access_events(request: Request):
    from fastapi.responses import StreamingResponse
    from app.services.access import events

    return StreamingResponse(
        events(current(request), request.state.expires),
        media_type="text/event-stream",
        headers={"X-Accel-Buffering": "no"},
    )
