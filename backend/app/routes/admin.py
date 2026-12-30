import base64, io, secrets
from typing import Literal
from PIL import Image, ImageOps
from fastapi import APIRouter, Depends, Request
from pydantic import BaseModel, Field, EmailStr
from app.config import settings
from app.database import Workspace, FEATURES, col, check, uid, stamp, search
from app.routes.auth import strong, public, revoke, require_super_admin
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


@router.post("/users", status_code=201)
def create(d: Account, request: Request):
    return audit(request, add(d, "sub_admin"), "Account created")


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
def activity(key: int, query: str = "", page: int = 1):
    db = Workspace(target(key))
    check(page >= 1)
    q = search(query, "name client_name campaign_type")
    return dict(
        campaigns=list(
            db.find("campaigns", q)
            .sort("created_at", -1)
            .skip((page - 1) * 20)
            .limit(20)
        ),
        total=db.count("campaigns", q),
        events=list(db.find("logs").sort("created_at", -1).limit(100)),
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
