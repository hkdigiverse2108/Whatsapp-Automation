import base64, io
from zoneinfo import available_timezones
from typing import Literal
from PIL import Image, ImageOps
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from bson import BSON
from app.database import DATA, Workspace, uid, check, col, get_db, stamp
from app.services.cache import cache_del, cache_del_pattern, cache_get, cache_set

router = APIRouter(prefix="/api")
DB = Depends(get_db)


class Prefs(BaseModel):
    app_name: str = Field(min_length=1, max_length=60)
    app_logo: str = Field(default="", max_length=2900000)
    company_name: str = Field(max_length=120)
    default_country_code: str = Field(pattern=r"^\+[1-9]\d{0,2}$")
    default_daily_limit: int = Field(ge=1, le=5000)
    overall_daily_limit: int = Field(ge=1, le=50000)
    overall_weekly_limit: int = Field(default=3000, ge=1, le=200000)
    overall_monthly_limit: int = Field(default=10000, ge=1, le=1000000)
    max_media_mb: int = Field(default=20, ge=1, le=100)
    timezone: str
    theme: Literal["light", "dark"]
    auto_local_backup: bool = False


class Theme(BaseModel):
    theme: Literal["light", "dark"]


def write(db, **changes):
    update = {"$set": {"prefs." + k: v for k, v in changes.items()}}
    col("users").update_one({"id": db.user["id"]}, update, session=db.session)
    return {**db.prefs, **changes}


def clean_logo(value: str) -> str:
    if not value:
        return ""
    if value.startswith("data:image/png;base64,") and len(value) <= 200000:
        pass
    try:
        raw = base64.b64decode(value.split(",", 1)[1], validate=True)
        with Image.open(io.BytesIO(raw), formats=["PNG", "JPEG", "WEBP"]) as im:
            if im.width * im.height > 16000000:
                raise ValueError()
            img = ImageOps.exif_transpose(im).convert("RGBA")
            img.thumbnail((192, 192), Image.LANCZOS)
            canvas = Image.new("RGBA", (192, 192), (0, 0, 0, 0))
            canvas.paste(
                img, ((192 - img.width) // 2, (192 - img.height) // 2), img
            )
            out = io.BytesIO()
            canvas.save(out, "PNG", optimize=True)
            return "data:image/png;base64," + base64.b64encode(out.getvalue()).decode()
    except Exception:
        raise HTTPException(422, "Choose a PNG, JPEG or WebP logo up to 2 MB.")


def get_max_media_mb(db: Workspace) -> int:
    val = db.prefs.get("max_media_mb")
    if db.user.get("role") != "super_admin":
        sa = col("users").find_one({"role": "super_admin"}, {"prefs.max_media_mb": 1})
        if sa and sa.get("prefs", {}).get("max_media_mb") is not None:
            val = sa["prefs"]["max_media_mb"]
    try:
        return max(1, min(100, int(val if val is not None else 20)))
    except (TypeError, ValueError):
        return 20


@router.get("/settings")
def read(db: Workspace = DB):
    cached = cache_get(db.ws, "settings")
    if cached is not None:
        return cached
    prefs = dict(db.prefs)
    prefs.setdefault("max_media_mb", 20)
    if db.user.get("role") != "super_admin":
        sa = col("users").find_one({"role": "super_admin"})
        if sa and sa.get("prefs"):
            if sa["prefs"].get("app_name"):
                prefs["app_name"] = sa["prefs"]["app_name"]
            if sa["prefs"].get("app_logo"):
                prefs["app_logo"] = sa["prefs"]["app_logo"]
            if sa["prefs"].get("max_media_mb") is not None:
                prefs["max_media_mb"] = sa["prefs"]["max_media_mb"]
    cache_set(db.ws, "settings", prefs, ttl=120)
    return prefs


@router.put("/settings")
def save(d: Prefs, db: Workspace = DB):
    check(
        d.timezone in available_timezones() and d.app_name.strip(),
        "Enter a name and valid timezone.",
    )
    check(
        d.default_daily_limit <= d.overall_daily_limit,
        "Default batch size exceeds overall limit.",
    )
    check(
        d.overall_daily_limit <= d.overall_weekly_limit <= d.overall_monthly_limit,
        "Workload limits must satisfy Daily ≤ Weekly ≤ Monthly.",
    )
    payload = d.model_dump()
    if db.user.get("role") == "super_admin":
        payload["app_logo"] = clean_logo(d.app_logo)
    else:
        payload.pop("app_logo", None)
        payload.pop("max_media_mb", None)
    with db.atomic():
        db.log("settings", "update", "Workspace preferences updated")
        result = write(db, **payload)
    if db.user.get("role") == "super_admin":
        cache_del_pattern(":settings")
    else:
        cache_del(db.ws, "settings")
    from app.services.access import publish

    publish(db.ws, "preferences")
    return result


@router.put("/theme")
def theme(d: Theme, db: Workspace = DB):
    from app.services.access import publish

    result = write(db, theme=d.theme)
    cache_del(db.ws, "settings")
    publish(db.ws, "preferences")
    return result


def snapshot(db, kind):
    key = uid()
    n = 0
    for name in DATA:
        docs = []
        for r in db.find(name):
            n += len(BSON.encode(r))
            docs.append(dict(backup=key, kind=name, data=r))
            if len(docs) == 500:
                db.many("snapshot", docs)
                docs = []
        db.many("snapshot", docs)
    return db.insert(
        "backups",
        dict(
            id=key,
            filename=f"HK-{stamp()[:10]}-{key}",
            backup_type=kind,
            file_size_bytes=n,
        ),
    )


@router.get("/backups")
def backups(db: Workspace = DB):
    return list(db.find("backups").sort("created_at", -1))


@router.post("/backups")
def backup(db: Workspace = DB):
    with db.atomic():
        db.log("system", "backup", "Workspace snapshot created")
        return snapshot(db, "manual")


def clear(db):
    # Keep audit history and delivery ledger so a restore never replays sends.
    for name in DATA:
        if name == "campaigns":
            db.change(name, {}, status="deleted")
        elif name in ("rows", "batches"):
            db.change(name, {}, removed=True)
        else:
            db.delete(name, {})


@router.post("/settings/reset")
def reset(db: Workspace = DB):
    with db.atomic():
        snapshot(db, "safety")
        clear(db)
        db.log("system", "reset", "Cleared current workspace view")
    return {"ok": True}


@router.post("/backups/{key}/restore")
def restore(key: int, db: Workspace = DB):
    with db.atomic():
        db.one("backups", key)
        snapshot(db, "safety")
        clear(db)
        for name in DATA:
            q = dict(backup=key, kind=name)
            if name in ("campaigns", "batches", "rows"):
                ids = [
                    x["data"]["id"]
                    for x in db.find("snapshot", q)
                    if not x["data"].get("removed")
                    and x["data"].get("status") != "deleted"
                ]
                db.change(
                    name,
                    {"id": {"$in": ids}},
                    **(
                        {"status": "paused"}
                        if name == "campaigns"
                        else {"removed": False}
                    ),
                )
            else:
                db.many(name, [x["data"] for x in db.find("snapshot", q)])
        blocked = [x["phone"] for x in db.find("blocked")]
        db.change(
            "contacts",
            {"phone": {"$in": blocked}},
            eligible=False,
            consent_verified=False,
            consent_status="opted_out",
        )
        db.log("system", "restore", "Snapshot restored. Restored campaigns paused.")
    return {"ok": True}
