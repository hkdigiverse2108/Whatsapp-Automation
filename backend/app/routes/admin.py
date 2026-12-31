import base64, html, io, secrets, smtplib, ssl
from email.message import EmailMessage
from typing import Literal
from PIL import Image, ImageOps
from fastapi import APIRouter, Depends, Request
from pydantic import BaseModel, Field, EmailStr
from app.config import settings
from app.database import Workspace, FEATURES, col, check, uid, stamp, search
from app.routes.auth import strong, public, revoke, require_super_admin
from app.routes.templates import seed_default_templates
from app.utils.phone import normalize_phone

router = APIRouter(prefix="/admin", dependencies=[Depends(require_super_admin)])


class Password(BaseModel):
    password: str = Field(max_length=72)


class Account(Password):
    name: str = Field(min_length=1, max_length=80)
    profile: str = Field(default="", max_length=2900000)
    full_name: str = Field(min_length=1, max_length=120)
    email: EmailStr
    mobile_number: str = Field(max_length=35)


class Status(BaseModel):
    account_status: Literal["active", "suspended"]


class Access(BaseModel):
    features: list[str]
    revision: int


def avatar(value):
    if not value:
        return ""
    try:
        raw = base64.b64decode(value.split(",", 1)[1], validate=True)
        with Image.open(io.BytesIO(raw), formats=["PNG", "JPEG", "WEBP"]) as im:
            if im.width * im.height > 16000000:
                raise ValueError()
            icon = ImageOps.fit(ImageOps.exif_transpose(im).convert("RGB"), (144, 144))
            out = io.BytesIO()
            icon.save(out, "JPEG", quality=87)
            return "data:image/jpeg;base64," + base64.b64encode(out.getvalue()).decode()
    except Exception:
        check(False, "Choose a PNG, JPEG or WebP image up to 2 MB and 16 megapixels.")


def add(d, role):
    phone, _, err = normalize_phone(d.mobile_number)
    if role != "super_admin":
        check(phone, err)
    check(d.name.strip() and d.full_name.strip(), "Enter both names.")
    u = dict(
        id=uid(),
        name=d.name.strip(),
        profile=avatar(d.profile),
        full_name=d.full_name.strip(),
        mobile_number=phone or "",
        email=d.email.lower(),
        password_hash=strong(d.password),
        workspace_uuid="ws_" + secrets.token_hex(8),
        role=role,
        account_status="active",
        last_login_at=None,
        created_at=stamp(),
        features=FEATURES,
        revision=0,
        version=1,
    )
    col("users").insert_one(u)
    seed_default_templates(u["workspace_uuid"])
    return public(u)


def bootstrap_admin():
    if not col("users").find_one({"role": "super_admin"}):
        if not settings.admin_email or not settings.admin_password:
            raise RuntimeError("Set ADMIN_EMAIL and ADMIN_PASSWORD for first startup.")
        add(
            Account(
                name=settings.admin_name,
                full_name=settings.admin_name,
                email=settings.admin_email,
                password=settings.admin_password,
                mobile_number="",
            ),
            "super_admin",
        )


def target(key):
    u = col("users").find_one({"id": key})
    check(u, "Account not found.", 404)
    return u


def sub(key):
    u = target(key)
    check(u["role"] == "sub_admin", "The super admin cannot be modified here.", 403)
    return u


def audit(request, u, action, **details):
    Workspace(request.state.user).log(
        "admin", action, action + " · " + u["full_name"], target_id=u["id"], **details
    )
    Workspace(u).log(
        "admin",
        action,
        action + " by " + request.state.user["full_name"],
        admin_id=request.state.user["id"],
        **details,
    )
    return public(target(u["id"]))


@router.get("/users")
def users():
    return [public(u) for u in col("users").find().sort("created_at", 1)]


def send_welcome_email(u, raw_password: str, creator_name: str):
    m = EmailMessage()
    m["From"] = settings.smtp_from
    m["To"] = u["email"]
    m["Subject"] = "Your HK Connect sub-admin account credentials"
    m.set_content(
        f"Hello {u['full_name']},\n\n"
        f"Your HK Connect sub-admin account has been created by {creator_name}.\n\n"
        f"Login Email: {u['email']}\n"
        f"Password: {raw_password}\n"
        f"Role: Sub-admin ({u['name']})\n\n"
        "When signing in, you will also enter the 6-digit verification code sent to this email.\n"
        "Keep your credentials private."
    )
    m.add_alternative(
        f"""<div style="background:#eef5f4;padding:28px 12px;font:15px Arial,sans-serif;color:#163232">
  <div style="max-width:500px;margin:auto;background:#ffffff;border-radius:18px;overflow:hidden;border:1px solid #dde6e5">
    <div style="background:#075e54;color:#ffffff;font-size:20px;font-weight:bold;padding:22px 30px">HK Connect</div>
    <div style="padding:26px 30px">
      <h2 style="margin:0 0 12px;font-size:20px;color:#0f2928">Welcome, {html.escape(u['full_name'])}</h2>
      <p style="margin:0 0 18px;line-height:1.5;color:#3d5351">
        Your sub-admin account has been created by <b>{html.escape(creator_name)}</b>. Use the credentials below to sign in to your workspace:
      </p>
      <div style="background:#f3f9f7;border:1px solid #cfe7df;border-radius:12px;padding:16px 18px;margin-bottom:18px">
        <div style="margin-bottom:10px">
          <div style="font-size:11px;text-transform:uppercase;letter-spacing:0.6px;color:#546664;font-weight:bold">Login Email</div>
          <div style="font-size:15px;font-weight:bold;color:#0f2928;margin-top:2px">{html.escape(u['email'])}</div>
        </div>
        <div style="margin-bottom:10px">
          <div style="font-size:11px;text-transform:uppercase;letter-spacing:0.6px;color:#546664;font-weight:bold">Password</div>
          <div style="font-family:monospace;font-size:15px;font-weight:bold;color:#036854;background:#e2f7f0;display:inline-block;padding:4px 10px;border-radius:6px;margin-top:3px">{html.escape(raw_password)}</div>
        </div>
        <div>
          <div style="font-size:11px;text-transform:uppercase;letter-spacing:0.6px;color:#546664;font-weight:bold">Role</div>
          <div style="font-size:14px;color:#0f2928;margin-top:2px">Sub-admin · {html.escape(u['name'])}</div>
        </div>
      </div>
      <p style="margin:0 0 14px;font-size:13px;line-height:1.5;color:#546664">
        Every sign-in requires a 6-digit verification code sent to this email address. Please keep your password private and update it in Settings after signing in.
      </p>
      <hr style="border:0;border-top:1px solid #dde6e5;margin:20px 0">
      <small style="color:#6c7f7d">This is an automated message from HK Connect.</small>
    </div>
  </div>
</div>""",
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


@router.post("/users", status_code=201)
def create(d: Account, request: Request):
    u = add(d, "sub_admin")
    res = audit(request, u, "Account created")
    email_sent = False
    try:
        send_welcome_email(u, d.password, request.state.user["full_name"])
        email_sent = True
    except (OSError, ValueError, smtplib.SMTPException):
        email_sent = False
    return {**res, "email_sent": email_sent}


@router.delete("/users/{key}")
def delete_user(key: int, request: Request):
    u = sub(key)
    col("sessions").delete_many({"user_id": key})
    from app.services.access import invalidate

    invalidate(key)
    col("users").delete_one({"id": key})
    Workspace(request.state.user).log(
        "admin",
        "Account deleted",
        "Account deleted · " + u["full_name"],
        target_id=key,
    )
    return {"ok": True}


@router.put("/users/{key}/password")
def reset(key: int, d: Password, request: Request):
    u = sub(key)
    revoke(u, password_hash=strong(d.password))
    return audit(request, u, "Password reset")


@router.put("/users/{key}/status")
def status(key: int, d: Status, request: Request):
    u = sub(key)
    revoke(u, account_status=d.account_status)
    return audit(request, u, "Account " + d.account_status)


@router.put("/users/{key}/features")
def access(key: int, d: Access, request: Request):
    u = sub(key)
    check(set(d.features) <= set(FEATURES), "Unknown feature.")
    changes = sorted(set(d.features))
    r = col("users").update_one(
        {"id": key, "revision": d.revision},
        {"$set": {"features": changes}, "$inc": {"revision": 1}},
    )
    check(r.matched_count, "Access changed. Refresh and retry.", 409)
    from app.services.access import invalidate

    invalidate(key)
    return audit(request, u, "Access changed", features=changes)


@router.get("/users/{key}/activity")
def activity(key: int, query: str = "", page: int = 1, status: str = ""):
    db = Workspace(target(key))
    check(page >= 1)
    q = search(query, "name client_name campaign_type")
    if status:
        q["status"] = status
    return dict(
        campaigns=list(
            db.find("campaigns", q)
            .sort("created_at", -1)
            .skip((page - 1) * 20)
            .limit(20)
        ),
        total=db.count("campaigns", q),
        events=list(db.find("logs").sort("created_at", -1).limit(200)),
    )


@router.get("/users/{key}/campaigns/{cid}")
def details(
    key: int,
    cid: int,
    query: str = "",
    page: int = 1,
    batch: int | None = None,
):
    db = Workspace(target(key))
    check(page >= 1)
    c = db.one("campaigns", cid)
    q = {"campaign_id": cid, **search(query, "name phone status company")}
    if batch:
        q["batch_id"] = batch
    return dict(
        campaign=c,
        batches=list(db.find("batches", {"campaign_id": cid}).sort("day_number", 1)),
        items=list(
            db.find("rows", q).sort("sequence_order", 1).skip((page - 1) * 50).limit(50)
        ),
        total=db.count("rows", q),
    )
